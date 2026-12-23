const INJURY_DETAIL = /incident/i;
const MEDICO_LEGAL = /medico\s*-?\s*legal/i;

const same = (a, b) => String(a || "").trim().toUpperCase() === String(b || "").trim().toUpperCase();

export const needsReason = (ask) => !ask.blocking && ask.status !== "attached" && ask.status !== "answered" && !(ask.kind === "form" && !ask.required);

export function liveAsks(asks, documents, forms) {
  const attached = (documents || []).filter((d) => d.url || d.attachment);
  return (asks || []).map((row) => {
    if (row.kind === "document") {
      const file = attached.find((d) => same(d.code, row.code) && (!row.category || !d.category || same(d.category, row.category)));
      const ok = !!file;
      return { ...row, status: ok ? "attached" : "missing", file_name: file ? file.attachment?.title || file.name || row.file_name : null, file: file || null, blocking: (row.source === "ruling" || !!row.required) && !ok };
    }
    const form = (forms || []).find((f) => f.url === row.form_url);
    if (!form) return row;
    const questions = (form.items || []).filter((q) => !["group", "display"].includes(q.type));
    const has = (q) => q.answer != null && q.answer !== "" || !!q.file;
    const medicoLegal = questions.find((q) => MEDICO_LEGAL.test(q.text || ""));
    const injuryCase = !medicoLegal || String(medicoLegal.answer ?? "").trim().toLowerCase() === "yes";
    const required = questions.filter((q) => q.required && (injuryCase || !INJURY_DETAIL.test(q.text || "")));
    const answered = questions.filter(has).length;
    const answeredRequired = required.filter(has).length;
    const status = answered === 0 ? "unanswered" : answeredRequired < required.length ? "partial" : "answered";
    const filesMissing = required.filter((q) => q.type === "attachment" && !has(q)).length;
    const blocking =
      row.source === "consent" ? filesMissing > 0 : status === "partial" || (status === "unanswered" && (row.source === "ruling" || !!row.must_fill) && required.length > 0);
    return { ...row, answered, answered_required: answeredRequired, required: required.length, status, blocking };
  });
}
