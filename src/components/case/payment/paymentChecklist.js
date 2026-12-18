import { formatMoney } from "../../../lib/format.js";
import { groupRows, SUBJECTS } from "../step/checklistShared";
import { asPayer } from "../step/progress";

const GROUPS = SUBJECTS;

function amountRow(f) {
  const row = { id: "amounts", group: "payer", name: "Amounts" };
  if (!f.payments) return { ...row, tone: "wait", fact: "No payment yet" };
  if (f.shortBy) return { ...row, tone: "warn", fact: `${formatMoney(f.shortBy)} short` };
  if (f.allSettled) return { ...row, tone: "ok", fact: formatMoney(f.net) };
  return { ...row, tone: "wait", fact: f.net != null ? `${formatMoney(f.net)} so far` : "In progress" };
}

function utrRow(f) {
  const row = { id: "utr", group: "payer", name: "UTR" };
  if (f.missingUtr) return { ...row, tone: "warn", fact: "Missing" };
  return f.utr ? { ...row, tone: "ok", fact: f.utr } : null;
}

function adjustmentRow(f) {
  if (!f.adjustments) return null;
  return { id: "adjustments", group: "payer", name: "Adjustments", tone: "warn", fact: f.adjustments === 1 ? "1 to check" : `${f.adjustments} to check` };
}

function ackRow(f) {
  const row = { id: "acks", group: "payer", name: "Confirmations" };
  if (f.ackFailed) return { ...row, tone: "refused", fact: `${f.ackFailed} failed` };
  return f.ackPending ? { ...row, tone: "wait", fact: `${f.ackPending} in progress` } : { ...row, tone: "ok", fact: "All sent" };
}

export function buildPaymentChecklist(f) {
  return groupRows(GROUPS, [
    amountRow(f),
    utrRow(f),
    { id: "payments", group: "payer", name: "Payments", tone: "idle", ref: true, fact: f.payments === 1 ? "1 payment" : `${f.payments} payments` },
    adjustmentRow(f),
    ackRow(f),
  ].map(asPayer));
}

export function firstPaymentItem(groups, picked) {
  const rows = groups.flatMap((g) => g.rows);
  if (rows.some((r) => r.id === picked)) return picked;
  return (rows.find((r) => r.tone === "refused" || r.tone === "bad") || rows.find((r) => r.tone === "warn") || rows[0])?.id;
}
