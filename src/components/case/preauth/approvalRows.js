import { approvedOf } from "../step/verdict";

const wordsOf = (value) => (typeof value === "string" ? value : value?.text || value?.display || "").trim();

export function payerRemarks(notes, lines) {
  const said = [...(notes || []), ...(lines || []).map((line) => line.adjudication?.reason)].map(wordsOf).filter(Boolean);
  return [...new Set(said)];
}

const isCut = (requested, approved) => requested != null && approved != null && Number(approved) < Number(requested);

export function packageRows({ treatment, lines, scheme }) {
  const answers = new Map((lines || []).map((line) => [Number(line.sequence), line.adjudication || {}]));
  const decided = (treatment || []).filter((line) => line.status === "approved" || line.status === "rejected");
  if (!decided.length) {
    return (lines || []).map((line, i) => {
      const adj = line.adjudication || {};
      const requested = adj.submitted?.value ?? null;
      const approved = approvedOf(adj);
      const cut = isCut(requested, approved);
      return { key: `line-${line.sequence ?? i}`, name: line.service_name || `Line ${line.sequence ?? i + 1}`, code: line.service_code, quantity: line.quantity ?? adj.quantity ?? null, requested, approved, cut, reason: cut ? wordsOf(adj.reason) : "" };
    });
  }
  return decided.map((line) => {
    const refused = line.status === "rejected";
    const cut = refused || isCut(line.amount, line.approved_amount);
    const ruled = scheme && line.kind !== "Implant" && line.rules;
    return {
      key: `package-${line.line_no}`,
      packaged: true,
      name: line.display,
      code: line.code,
      tier: line.modifier_display || null,
      quantity: line.quantity ?? null,
      requested: line.amount ?? null,
      approved: refused ? null : (line.approved_amount ?? null),
      refused,
      cut,
      reason: cut ? wordsOf(answers.get(Number(line.line_no))?.reason) : "",
      enhancement: ruled ? (line.rules.no_enhancement ? "Not allowed" : "Allowed") : null,
    };
  });
}
