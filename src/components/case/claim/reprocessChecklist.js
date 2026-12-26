import { formatMoney } from "../../../lib/format.js";
import { cutLines } from "../step/verdict";
import { groupRows, SUBJECTS } from "../step/checklistShared";
import { asRecord } from "../step/useCasePane";
import { asPayer } from "../step/progress";

const GROUPS = SUBJECTS;
const ANSWER_ROWS = ["decision", "amounts", "lines", "notes"];

const formRows = (f) => [
  { id: "reason", group: "payer", name: "Reason", tone: "ok", fact: f.reasonShort },
  { id: "explanation", group: "payer", name: "Explanation", ...(f.explained ? { tone: "ok", fact: "Written" } : { tone: "bad", fact: "Not written yet", act: "Write", blocks: true }) },
  { id: "documents", group: "documents", name: "Documents", ...(f.attached ? { tone: "ok", fact: `${f.attached} attached` } : { tone: "warn", fact: "None attached", act: "Attach" }) },
];

function decisionRows(f) {
  const group = "payer";
  if (f.failed) return [{ id: "decision", group, name: "Delivery", tone: "refused", fact: f.refused ? "Refused by the payer" : "Not delivered" }];
  if (f.notFound) return [{ id: "decision", group, name: "Payer's record", tone: "warn", fact: "No record" }];
  if (!f.complete) return [{ id: "decision", group, name: "Payer's answer", tone: "wait", fact: "Waiting" }];
  const cut = cutLines(f.lines).length;
  const word = f.decision === "APPROVED" ? "Accepted" : f.decision === "PARTIALLY_APPROVED" ? "Partly" : f.decision === "QUERIED" ? "Queried" : f.decision === "REJECTED" ? "Rejected" : "Unclear";
  const tone = f.decision === "APPROVED" ? "ok" : f.decision === "REJECTED" ? "refused" : "warn";
  return [
    { id: "decision", group, name: "Payer's answer", tone, fact: word },
    f.approved != null && { id: "amounts", group, name: "Amounts", tone: cut ? "warn" : "ok", fact: formatMoney(f.approved) },
    f.lines.length > 0 && { id: "lines", group, name: "Line by line", ...(cut ? { tone: "warn", fact: `${cut} cut` } : { tone: "ok", fact: `${f.lines.length} ${f.lines.length === 1 ? "line" : "lines"}` }) },
    f.notes > 0 && { id: "notes", group, name: "Payer's notes", ...(f.readNotes ? { tone: "warn" } : { tone: "idle", ref: true }), fact: String(f.notes) },
  ];
}

export function buildReprocessChecklist(f) {
  const rows = f.sent
    ? [...decisionRows(f).map(asPayer), { id: "details", group: "payer", name: "What was sent", tone: "idle", ref: true, fact: f.failed && !f.refused ? "Not sent" : "Sent" }]
    : f.locked
      ? formRows(f).map((r) => ({ ...asRecord(r), blocks: false }))
      : formRows(f);
  return groupRows(GROUPS, rows);
}

export function firstReprocessItem(groups, picked) {
  const rows = groups.flatMap((g) => g.rows);
  if (rows.some((r) => r.id === picked)) return picked;
  return (rows.find((r) => r.blocks) || rows.find((r) => ANSWER_ROWS.includes(r.id)) || rows.find((r) => r.tone === "warn") || rows[0])?.id;
}
