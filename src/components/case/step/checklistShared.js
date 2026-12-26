import { formatMoney } from "../../../lib/format.js";
import { cutLines } from "./verdict";
import { asPayer } from "./progress";

export const SUBJECTS = [
  ["patient", "Patient"],
  ["treatment", "Treatment"],
  ["payer", "Payer"],
  ["documents", "Documents"],
];

export const groupRows = (groups, rows) =>
  groups
    .map(([id, title]) => ({ id, title, rows: rows.filter(Boolean).filter((r) => r.group === id) }))
    .filter((g) => g.rows.length > 0);

const isMet = (ask) => ask.status === "attached" || ask.status === "answered";

const missingWords = (asks) => {
  const files = asks.filter((a) => a.kind === "document").length;
  const forms = asks.length - files;
  return `${[files && `${files} ${files === 1 ? "file" : "files"}`, forms && `${forms} ${forms === 1 ? "form" : "forms"}`].filter(Boolean).join(" and ")} missing`;
};

const requirementAct = (asks) => {
  if (asks.every((a) => a.kind === "document")) return "Attach";
  return asks.every((a) => a.kind !== "document") ? "Fill in" : "Complete";
};

export function requirementsRow(asks, locked) {
  const row = { id: "asks", group: "documents", name: "Payer requirements" };
  const open = asks.filter((a) => !isMet(a));
  const must = asks.filter((a) => a.blocking);
  if (must.length) return { ...row, tone: "bad", fact: locked ? `${open.length} still open` : missingWords(must), act: requirementAct(must), blocks: true };
  if (open.length) return { ...row, tone: "warn", fact: `${open.length} still open`, act: requirementAct(open) };
  return { ...row, tone: "ok", fact: asks.length ? "All in" : "Nothing extra", none: !asks.length };
}

export function firstItem(groups, prefer = []) {
  const rows = groups.flatMap((g) => g.rows);
  const has = (id) => rows.some((r) => r.id === id);
  const wanted = prefer.find((id) => id && has(id));
  if (wanted) return wanted;
  return rows.find((r) => r.blocks)?.id ?? rows.find((r) => r.tone === "bad")?.id ?? rows.find((r) => r.tone === "warn")?.id ?? rows[0]?.id ?? null;
}

export const decisionRows = (f, group = "decision") => answerRows(f, group).map(asPayer);

function answerRows(f, group) {
  if (f.failed) return [{ id: "delivery", group, name: "Delivery", tone: "refused", fact: f.failedFact || "Not delivered" }];
  if (f.notFound) return [{ id: "record", group, name: "Payer's record", tone: "warn", fact: "No record" }];
  if (!f.complete) return [{ id: "waiting", group, name: "Payer's answer", tone: "wait", fact: "Waiting" }];
  const lines = f.lines || [];
  const cut = cutLines(lines).length;
  return [
    { id: "amounts", group, name: "Amounts", ...(f.approved != null ? { tone: "ok", fact: formatMoney(f.approved) } : { tone: "idle", ref: true, fact: "None given" }) },
    lines.length > 0 && { id: "lines", group, name: "Line by line", ...(cut ? { tone: "warn", fact: `${cut} cut` } : { tone: "ok", fact: `${lines.length} ${lines.length === 1 ? "line" : "lines"}` }) },
    f.notes > 0 && { id: "notes", group, name: "Payer's notes", ...(f.readNotes ? { tone: "warn" } : { tone: "idle", ref: true }), fact: String(f.notes) },
  ];
}
