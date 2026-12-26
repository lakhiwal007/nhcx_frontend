// A payer sends one PaymentNotice per stage of the same payment, so the events
// list carries several rows for one movement of money. Collapse them: group by
// payment reference, then split that group by UTR only when it genuinely holds
// more than one — an early notice often arrives before a UTR exists, while two
// distinct UTRs under one reference really are two payments (a payer that
// reuses the case id as its payment reference would otherwise merge them).

const STAGE_RANK = {
  PAYMENT_INITIATED: 1,
  PAYMENT_PROCESSED: 2,
  PAYMENT_SETTLED: 3,
};

export const stageRank = (stage) => STAGE_RANK[String(stage || "").toUpperCase()] ?? 0;

export const stageLabel = (stage) =>
  String(stage || "")
    .replace(/^PAYMENT[_-]/i, "")
    .toLowerCase();

const STAGE_WORDS = { PAYMENT_INITIATED: "Initiated", PAYMENT_PROCESSED: "Processed", PAYMENT_SETTLED: "Settled", PAYMENT_ADJUSTED: "Adjustment" };

export const isAdjustment = (event) => String(event?.payment_stage || "").toUpperCase() === "PAYMENT_ADJUSTED";

export const stageWord = (stage) => {
  const key = String(stage || "").toUpperCase();
  if (STAGE_WORDS[key]) return STAGE_WORDS[key];
  const word = stageLabel(stage);
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
};

const ACK_WORDS = { submitted: "Confirmed", failed: "Failed", done: "Confirmed", pending: "In progress", sent: "Sent" };

export const ackLabel = (value) => {
  const state = typeof value === "string" ? value : value?.history ? ackState(value) : value?.acknowledgement_status;
  return ACK_WORDS[state] || "In progress";
};

const referenceOf = (event) =>
  event.payment_reference || event.claim_reference || event.notice_identifier || "no-ref";

const eventTime = (event) =>
  Date.parse(event.received_at) || Date.parse(event.payment_date) || 0;

function collapse(history, key) {
  const ordered = [...history].sort((a, b) => eventTime(a) - eventTime(b));
  const latest = ordered.reduce((best, event) => {
    if (!best) return event;
    const byStage = stageRank(event.payment_stage) - stageRank(best.payment_stage);
    if (byStage !== 0) return byStage > 0 ? event : best;
    return eventTime(event) >= eventTime(best) ? event : best;
  }, null);

  return {
    ...latest,
    utr: latest?.utr || ordered.map((e) => e.utr).filter(Boolean).pop() || null,
    group_key: key,
    history: ordered,
    notice_count: ordered.length,
    settled: stageRank(latest?.payment_stage) === STAGE_RANK.PAYMENT_SETTLED,
    pending_ack: ordered.some((e) => e.acknowledgement_status !== "submitted"),
  };
}

// Where a payment's acknowledgement stands, across all its notices: an earlier
// notice can fail while the latest one goes through.
export function ackTarget(payment) {
  const notices = payment.history?.length ? payment.history : [payment];
  return notices.find((n) => n.acknowledgement_status === "failed") || notices.find((n) => n.acknowledgement_status !== "submitted") || payment;
}

export function ackState(payment) {
  const notices = payment.history?.length ? payment.history : [payment];
  if (notices.some((n) => n.acknowledgement_status === "failed")) return "failed";
  return notices.every((n) => n.acknowledgement_status === "submitted") ? "done" : "pending";
}

const noticeTotal = (event) => {
  const value = event.total_payment_amount ?? event.notice_amount;
  return value == null || value === "" ? null : Number(value);
};

function splitByUtr(list, ref) {
  const utrs = [...new Set(list.map((e) => e.utr).filter(Boolean))];
  if (utrs.length <= 1) return [collapse(list, `${ref}::${utrs[0] || "no-utr"}`)];

  const byUtr = new Map(utrs.map((utr) => [utr, list.filter((e) => e.utr === utr)]));
  list.filter((e) => !e.utr).forEach((event) => {
    const amount = noticeTotal(event);
    const same = amount == null ? [] : utrs.filter((utr) => byUtr.get(utr).some((e) => noticeTotal(e) === amount));
    byUtr.get(same.length === 1 ? same[0] : utrs[0]).push(event);
  });
  return utrs.map((utr) => collapse(byUtr.get(utr), `${ref}::${utr}`));
}

export function groupPaymentEvents(events = []) {
  const ordered = [...events].sort((a, b) => eventTime(a) - eventTime(b) || (Number(a.id) || 0) - (Number(b.id) || 0));
  const byReference = new Map();
  ordered.forEach((event) => {
    const ref = `${isAdjustment(event) ? "adjustment" : "payment"}::${event.claim_id ?? event.claim_reference ?? ""}::${referenceOf(event)}`;
    if (!byReference.has(ref)) byReference.set(ref, []);
    byReference.get(ref).push(event);
  });

  const grouped = [];
  byReference.forEach((list, ref) => grouped.push(...splitByUtr(list, ref)));
  return grouped;
}
