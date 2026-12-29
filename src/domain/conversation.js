import { awaitsAnswer, commHeadline, commTime, hospitalParts, payerParts } from "./communications";

const stamp = (v) => Date.parse(v || "") || 0;
const REFUSED_PACKAGE = /Added package refused: .*$/;

const outcomeOf = (event) => {
  const word = String(event.decision?.derived_decision || "").toUpperCase();
  if (event.status === "failed" || !word) return null;
  if (word === "QUERIED") return "again";
  if (word === "CANCELLED") return "cancelled";
  if (/CANCEL/.test(word)) return null;
  if (REFUSED_PACKAGE.test(event.summary || "") || event.detail?.refused || /REJECT|DENIED/.test(word)) return "rejected";
  if (/^PARTIAL/.test(word)) return "partial";
  return /APPROVED/.test(word) ? "approved" : null;
};

const groupOf = (event) => (event.workflow === "preauth" ? "preauth" : ["claim", "reprocess"].includes(event.workflow) ? "claim" : null);
const isQuery = (event) => event.direction === "inbound" && /QUERIED$/i.test(event.decision?.derived_decision || "") && !!groupOf(event);
const isSend = (event) => event.direction === "outbound" && /\.submitted$/.test(event.type || "") && !!groupOf(event);
const isDecision = (event) => event.direction === "inbound" && /\.decision$/.test(event.type || "") && !!groupOf(event) && !!outcomeOf(event);

const REPEATED = /^([\s\S]{6,}?)(?:[\s,;|]*\1)+[\s,;|]*$/;
export const onceOnly = (text) => {
  const words = String(text || "").trim();
  return words.length > 4000 ? words : words.match(REPEATED)?.[1].trim() || words;
};

const stepOf = (event, workflowType) => {
  if (event.workflow === "reprocess") return "Appeal";
  if (event.workflow === "preauth") return /enhancement/.test(workflowType || "") ? "Enhancement" : "Pre-auth";
  return /discharge/.test(workflowType || "") ? "Discharge claim" : "Final claim";
};

const queryWords = (event) => {
  const said = [...new Set((event.detail?.process_notes || []).map(onceOnly).filter(Boolean))];
  if (said.length) return said;
  const summary = onceOnly(String(event.summary || "").replace(/^\w+\.\s*/, ""));
  return summary ? [summary] : [];
};

const answerTo = (group, step) => {
  if (group === "preauth") return { route: "status", openAction: "respond_preauth_query" };
  return { route: "claim", openAction: step === "Discharge claim" ? "resubmit_discharge_claim" : "respond_claim_query" };
};

const stillQueried = (legs, group) => {
  if (!legs) return true;
  return group === "preauth" ? legs.preauth === "queried" : legs.claim === "queried" || legs.discharge === "queried";
};

const answerOf = (event) => {
  const { remark, items = [], files = [] } = event.detail.answer;
  const known = new Set(items.map((item) => item.code));
  const codes = [...new Set([...items.map((item) => item.code), ...files.map((file) => file.for_code)].filter(Boolean))];
  return {
    id: event.id,
    at: event.ts,
    failed: event.status === "failed",
    words: remark ? [remark] : [],
    packages: codes.map((code) => {
      const item = known.has(code) ? items.find((row) => row.code === code) : null;
      return { code, name: item?.name || null, remark: item?.remark || null, files: files.filter((file) => file.for_code === code) };
    }),
    files: files.filter((file) => !file.for_code),
    correlationId: event.correlation_id,
    stage: groupOf(event),
  };
};

const outcomeWords = (event, kind) => {
  if (kind !== "rejected") return [];
  const refused = String(event.summary || "").match(REFUSED_PACKAGE)?.[0];
  return refused ? [refused] : queryWords(event);
};

const sameQuery = (a, b) => !!a.correlation_id && a.correlation_id === b.correlation_id && queryWords(a).join() === queryWords(b).join();

function queryThreads(events, legs) {
  const sorted = [...(events || [])].sort((a, b) => stamp(a.ts) - stamp(b.ts));
  const list = sorted.filter((event, index) => !isQuery(event) || !sorted.slice(0, index).some((earlier) => isQuery(earlier) && sameQuery(earlier, event)));
  const types = new Map(list.filter(isSend).map((event) => [event.correlation_id, event.detail?.workflow_type]));
  const threads = list.flatMap((event, index) => {
    if (!isQuery(event)) return [];
    const group = groupOf(event);
    const step = stepOf(event, event.detail?.workflow_type || types.get(event.correlation_id));
    const later = list.slice(index + 1).filter((next) => groupOf(next) === group);
    const ended = later.find(isDecision);
    const between = later.slice(0, ended ? later.indexOf(ended) : undefined).filter(isSend);
    const sent = between.filter((next) => next.status !== "failed");
    const answers = between.filter((next) => next.detail?.answer).map(answerOf);
    const open = !ended && !sent.length && stillQueried(legs, group);
    const kind = ended ? outcomeOf(ended) : null;
    return [{
      id: event.id,
      kind: "query",
      step,
      at: event.ts,
      words: queryWords(event),
      answers,
      sentAt: sent[0]?.ts || null,
      open,
      status: open ? "open" : kind || (sent.length ? "waiting" : null),
      outcome: ended ? { kind, at: ended.ts, words: outcomeWords(ended, kind) } : null,
      action: open ? answerTo(group, step) : null,
    }];
  });
  return threads.map((thread, index) => {
    const same = threads.filter((other) => other.step === thread.step);
    return { ...thread, title: `${thread.step} query${same.length > 1 ? ` ${threads.slice(0, index + 1).filter((other) => other.step === thread.step).length}` : ""}` };
  });
}

const partWords = (parts) => parts.map((part) => part.content_string).filter(Boolean);
const partFiles = (parts) => parts.filter((part) => part.content_title || part.content_attachment || part.content_data).map((part) => ({ name: part.content_title || "Attached file", held: { title: part.content_title, content_type: part.content_type, data: part.content_data, url: part.content_attachment } }));

function messageThreads(communications) {
  return (communications || []).map((comm) => {
    const base = { id: comm.correlation_id, kind: "message", title: "Message", at: commTime(comm), answers: [], open: false, messageId: comm.correlation_id };
    if (comm.direction === "outbound") {
      const parts = comm.payload || [];
      const said = partWords(parts);
      return { ...base, title: "Your message", ours: true, words: said.length ? said : [comm.message || comm.subject].filter(Boolean), files: partFiles(parts), status: null };
    }
    const theirs = payerParts(comm);
    const ours = hospitalParts(comm);
    const open = awaitsAnswer(comm);
    const reply = { id: `${comm.correlation_id}-reply`, at: ours.map((part) => part.at).filter(Boolean).sort().at(-1) || null, words: partWords(ours), packages: [], files: partFiles(ours) };
    return {
      ...base,
      words: [...new Set([commHeadline(comm), ...partWords(theirs).map(onceOnly)].filter(Boolean))],
      files: partFiles(theirs),
      answers: ours.length ? [reply] : [],
      open,
      status: open ? "open" : ours.length ? "answered" : comm.provider_read ? null : "new",
    };
  });
}

export function buildConversation({ events, communications, legs } = {}) {
  return [...queryThreads(events, legs), ...messageThreads(communications)].sort((a, b) => Number(b.open) - Number(a.open) || stamp(b.at) - stamp(a.at));
}

export const threadFileCount = (thread) =>
  (thread.files?.length || 0) + thread.answers.reduce((sum, answer) => sum + answer.files.length + answer.packages.reduce((held, row) => held + row.files.length, 0), 0);

export const payerQueries = (conversation, group) =>
  conversation.filter((entry) => entry.kind === "query" && (group === "preauth" ? ["Pre-auth", "Enhancement"] : ["Discharge claim", "Final claim", "Appeal"]).includes(entry.step));

export const earlierQueriesText = (queries) => {
  const past = queries.filter((entry) => !entry.open).length;
  return past ? `${past} earlier payer ${past === 1 ? "query" : "queries"}.` : null;
};
