import { formatMoney } from "../../../lib/format.js";
import { asRecord } from "../step/useCasePane";
import { SUBJECTS } from "../step/checklistShared";
import { verifyRow } from "./preauthChecklist";

const GROUPS = SUBJECTS;

const countRow = (id, name, kept, total) =>
  total > 0 && { id, group: "treatment", name, tone: kept === total ? "ok" : "idle", fact: kept === total ? `${total} kept` : `${kept} of ${total} kept` };

const consentRow = (f) => {
  const row = verifyRow(f.biometric);
  if (!row || !f.consent) return row;
  if (f.biometric?.cyclic) return f.consent === "signed" ? { ...row, tone: "warn", fact: "Signed form only, a scan is needed", act: "Verify", blocks: false } : { ...row, tone: "bad", fact: "A cyclic package needs a scan", act: "Verify", blocks: true };
  return f.consent === "signed" ? { ...row, tone: "ok", fact: "Signed consent form", act: "View", blocks: false } : { ...row, tone: "bad", fact: "Scan or sign the consent form", act: "Verify", blocks: true };
};

export function buildEnhancementChecklist(f) {
  const rows = [
    consentRow(f),
    f.patientMissing > 0 && { id: "details", group: "patient", name: "Patient details", tone: "bad", fact: `${f.patientMissing} missing`, act: "Fill in", blocks: true },
    f.hisMissing > 0 && { id: "lines", group: "treatment", name: "Hospital records", tone: "bad", fact: `${f.hisMissing} missing`, blocks: true, his: true },
    !f.packages && countRow("procedures", "New procedures", f.proceduresKept, f.procedures),
    f.packages && {
      id: "procedures",
      group: "treatment",
      name: "Package to add",
      ...(f.packageAsk
        ? { tone: "bad", fact: "Needs a choice", act: "Choose", blocks: true }
        : f.picked > 0
          ? { tone: "warn", fact: `${f.picked} chosen, not saved`, act: "Save", blocks: true }
          : f.delta > 0
            ? { tone: "ok", fact: "Added" }
            : { tone: "bad", fact: "None added yet", act: "Choose", blocks: true }),
      ...(f.packageFlag ? { flag: f.packageFlag } : {}),
    },
    !f.hisMissing && countRow("lines", "New lines", f.linesKept, f.lines),
    {
      id: "revised",
      group: "treatment",
      name: "Revised amount",
      ...(f.delta > 0 ? { tone: "ok", fact: `+ ${formatMoney(f.delta)}` } : { tone: "bad", fact: "Nothing new", blocks: true }),
    },
    f.reasonRequired && {
      id: "reason",
      group: "treatment",
      name: "Reason",
      ...(f.reasonGiven ? { tone: "ok", fact: "Written" } : { tone: "bad", fact: "Not written yet", act: "Write", blocks: true }),
    },
    f.authorised > 0 && { id: "authorised", group: "treatment", name: "Already authorised", tone: "idle", ref: true, fact: `${f.authorised} ${f.authorised === 1 ? "line" : "lines"}` },
    {
      id: "documents",
      group: "documents",
      name: "Documents",
      ...(f.missingDocs ? { tone: "bad", fact: `${f.missingDocs} missing`, act: "Attach", blocks: true } : f.waivedDocs ? { tone: "warn", fact: "Estimate not attached", act: "Attach" } : { tone: "ok", fact: `${f.attachedDocs} attached`, none: !f.attachedDocs }),
    },
  ].filter(Boolean);
  const shown = f.locked ? rows.map((r) => ({ ...asRecord(r), blocks: false })) : rows;
  return GROUPS.map(([id, title]) => ({ id, title, rows: shown.filter((r) => r.group === id) })).filter((g) => g.rows.length > 0);
}

export function firstEnhancementItem(groups) {
  const rows = groups.flatMap((g) => g.rows);
  return (rows.find((r) => r.blocks) || rows.find((r) => r.id === "lines") || rows[0])?.id;
}
