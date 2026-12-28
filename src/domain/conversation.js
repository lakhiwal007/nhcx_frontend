import { awaitsAnswer, commHeadline, commTime, hospitalParts, payerParts } from "./communications";

const stamp = (v) => Date.parse(v || "") || 0;
const groupOf = (event) => (event.workflow === "preauth" ? "preauth" : ["claim", "reprocess"].includes(event.workflow) ? "claim" : null);
const isQuery = (event) => event.direction === "inbound" && /QUERIED$/i.test(event.decision?.derived_decision || "") && !!groupOf(event);
const isSend = (event) => event.direction === "outbound" && /\.submitted$/.test(event.type || "") && !!groupOf(event);
const isDecision = (event) => event.direction === "inbound" && /\.decision$/.test(event.type || "") && !!groupOf(event);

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

function queryEntries(events, legs) {
  const list = [...(events || [])].sort((a, b) => stamp(a.ts) - stamp(b.ts));
  const types = new Map(list.filter(isSend).map((event) => [event.correlation_id, event.detail?.workflow_type]));
  return list.flatMap((event, index) => {
    if (isQuery(event)) {
      const group = groupOf(event);
      const step = stepOf(event, event.detail?.workflow_type || types.get(event.correlation_id));
      const later = list.slice(index + 1).filter((next) => groupOf(next) === group && ((isSend(next) && next.status !== "failed") || isDecision(next)));
      const answer = later.find((next) => isSend(next) && next.detail?.answer);
      const open = !later.length && stillQueried(legs, group);
      return [{ id: event.id, at: event.ts, from: "payer", kind: "query", step, words: queryWords(event), open, answeredAt: answer?.ts || null, action: open ? answerTo(group, step) : null }];
    }
    const answer = isSend(event) ? event.detail?.answer : null;
    if (!answer) return [];
    return [{ id: event.id, at: event.ts, from: "us", kind: "answer", step: stepOf(event, event.detail?.workflow_type), words: answer.remark ? [answer.remark] : [], items: answer.items || [], files: answer.files || [], correlationId: event.correlation_id, stage: groupOf(event), failed: event.status === "failed" }];
  });
}

const partWords = (parts) => parts.map((part) => part.content_string).filter(Boolean);
const partFiles = (parts) => parts.filter((part) => part.content_title || part.content_attachment || part.content_data).map((part) => ({ name: part.content_title || "Attached file", held: { title: part.content_title, content_type: part.content_type, data: part.content_data, url: part.content_attachment } }));

function messageEntries(communications) {
  return (communications || []).flatMap((comm) => {
    const ours = hospitalParts(comm);
    if (comm.direction === "outbound") {
      const parts = comm.payload || [];
      return [{ id: comm.correlation_id, at: commTime(comm), from: "us", kind: "message", step: "Message", words: partWords(parts).length ? partWords(parts) : [comm.message || comm.subject].filter(Boolean), files: partFiles(parts), messageId: comm.correlation_id }];
    }
    const theirs = payerParts(comm);
    const headline = commHeadline(comm);
    const words = [...new Set([headline, ...partWords(theirs).map(onceOnly)].filter(Boolean))];
    const open = awaitsAnswer(comm);
    const rows = [{ id: comm.correlation_id, at: commTime(comm), from: "payer", kind: "message", step: "Message", words, files: partFiles(theirs), open, unread: !comm.provider_read, messageId: comm.correlation_id }];
    if (ours.length) {
      rows.push({ id: `${comm.correlation_id}-reply`, at: ours.map((part) => part.at).filter(Boolean).sort().at(-1) || commTime(comm), from: "us", kind: "reply", step: "Message", words: partWords(ours), files: partFiles(ours) });
    }
    return rows;
  });
}

export function buildConversation({ events, communications, legs } = {}) {
  return [...queryEntries(events, legs), ...messageEntries(communications)].sort((a, b) => stamp(b.at) - stamp(a.at));
}

export const payerQueries = (conversation, group) =>
  conversation.filter((entry) => entry.kind === "query" && (group === "preauth" ? ["Pre-auth", "Enhancement"] : ["Discharge claim", "Final claim", "Appeal"]).includes(entry.step));

export const earlierQueriesText = (queries) => {
  const past = queries.filter((entry) => !entry.open).length;
  return past ? `${past} earlier payer ${past === 1 ? "query" : "queries"}.` : null;
};
