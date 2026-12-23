import { formatDate, formatMoney } from "../../../lib/format.js";
import { asRecord } from "../step/useCasePane";
import { SUBJECTS } from "../step/checklistShared";

const GROUPS = SUBJECTS;

export function verifyRow(biometric) {
  if (biometric?.waived) return { id: "verify", group: "patient", name: "Verify the patient", tone: "ok", fact: "Not needed for a newborn", act: "View" };
  if (!biometric?.required) return null;
  const row = { id: "verify", group: "patient", name: biometric.scan_parent ? "Verify the parent" : "Verify the patient", act: "Verify" };
  if (biometric.current) return { ...row, tone: "ok", fact: "Verified", act: "View" };
  return { ...row, tone: "warn", fact: biometric.latest?.status === "verified" ? "The check has run out" : "Not verified yet" };
}

function clinicalRows(f) {
  const diagnosisFact = f.principal?.code || f.principal?.name || "Principal set";
  const diagnosis = !f.diagnosisCount
    ? { tone: "bad", fact: "Missing", blocks: true }
    : f.uncodedDiagnoses
      ? { tone: "bad", fact: f.uncodedDiagnoses === 1 ? "1 without a code" : `${f.uncodedDiagnoses} without a code`, blocks: true }
    : f.hasPrincipal
      ? { tone: "ok", fact: f.diagnosisCount > 1 ? `${diagnosisFact} +${f.diagnosisCount - 1}` : diagnosisFact }
      : { tone: "bad", fact: "Choose the main diagnosis", blocks: true };
  const team = !f.teamCount
    ? { tone: "warn", fact: "No doctor listed", his: true }
    : f.teamMissingReg
      ? { tone: "warn", fact: `${f.teamMissingReg} without a registration number` }
      : { tone: "ok", fact: `${f.teamCount} ${f.teamCount === 1 ? "doctor" : "doctors"}` };
  const coded = f.justification.reduce((sum, [, codes]) => sum + codes.length, 0);
  return [
    { id: "admission", group: "treatment", name: f.outpatient ? "Visit date" : "Admission date", ...(f.admissionDate ? { tone: "ok", fact: formatDate(f.admissionDate) } : { tone: "warn", fact: "Date missing" }) },
    { id: "diagnosis", group: "treatment", name: "Diagnosis", act: "Choose", ...diagnosis },
    { id: "justification", group: "treatment", name: "Reason for treatment", act: "View", ...(coded ? { tone: "ok", fact: "Doctor's notes attached" } : { tone: "warn", fact: "Add more notes in the HIS", his: true }) },
    { id: "team", group: "treatment", name: "Treating team", ...team },
    f.hasDischargeSummary && { id: "discharge", group: "treatment", name: "Discharge summary", tone: "ok", fact: "On record" },
  ];
}

function linesRow(f) {
  const row = { id: "lines", group: "treatment", name: "Treatments" };
  if (!f.lines || f.total <= 0 || f.linesBlocked) return { ...row, tone: "bad", fact: f.lines ? "No amount yet" : "No treatments yet", blocks: true };
  if (f.unnamedLines) return { ...row, tone: "bad", fact: "Name the procedure", blocks: true };
  if (f.unbilled) return { ...row, tone: "warn", fact: `${f.unbilled} not billed yet` };
  return { ...row, tone: "ok", fact: formatMoney(f.total) };
}

const RULE_FACTS = {
  package_not_in_plan: (c) => `${c.code || "A package"} not in the plan`,
  package_excluded: (c) => `${c.code || "A package"} excluded`,
  package_amount: (c) => `${c.code || "A package"} over the plan rate`,
  package_public_only: (c) => `${c.code || "A package"} public hospitals only`,
  policy_expiry: () => "Policy ended",
  implant_missing: () => "Implant missing",
  package_claim_only: (c) => `${c.code || "A package"} is for the claim only`,
  tier_missing: (c) => `${c.code || "A package"} needs an option`,
  tiers_over_allowed: (c) => `${c.code || "A package"} takes one option`,
  implants_over_allowed: (c) => `Too many implants for ${c.code || "a package"}`,
  implant_not_applicable: (c) => `${c.code || "A package"} takes no implant`,
  medical_packages_multiple: () => "Too many medical packages",
  unspecified_over_balance: () => "Over the balance",
};

const ROUTED_FACTS = {
  admission_back_dated: "Admitted a while ago",
  admission_ahead: "Date is ahead",
  diagnosis_uncoded: "Needs a code",
  unspecified_no_amount: "No amount yet",
  readmission: "Say why they came back",
};

const ROUTED_ACTS = { admission: "Check", justification: "Add reason" };

function planRow(f) {
  const row = { id: "plan", group: "payer", name: "Plan rules", act: "See the rules" };
  const rules = f.planRuleChecks || [];
  const blockers = rules.filter((c) => c.level === "block");
  if (blockers.length) {
    const first = RULE_FACTS[blockers[0].kind];
    return { ...row, tone: "bad", fact: blockers.length === 1 && first ? first(blockers[0]) : `${blockers.length} rules not met`, blocks: true };
  }
  if (!f.planChecked) return { ...row, tone: "warn", fact: "Not checked yet", his: true };
  return f.planNotes ? { ...row, tone: "warn", fact: `${f.planNotes} to check` } : { ...row, tone: "ok", fact: "No issues" };
}

function withRouted(row, checks) {
  if (!row || !checks?.length) return row;
  const block = checks.find((c) => c.level === "block");
  const warn = checks.find((c) => c.level === "warn");
  const hit = block || warn;
  if (!hit) return row;
  const act = row.act || ROUTED_ACTS[row.id];
  if (block) return { ...row, act, tone: "bad", blocks: true, his: false, fact: row.tone === "bad" ? row.fact : ROUTED_FACTS[block.kind] || row.fact };
  if (row.tone === "bad") return { ...row, act };
  return { ...row, act, tone: "warn", his: false, fact: ROUTED_FACTS[warn.kind] || row.fact };
}

function asksRow(f) {
  const row = { id: "asks", group: "documents", name: "What the payer needs", act: "Open the list" };
  if (f.blockingAsks) return { ...row, tone: "bad", fact: `${f.blockingAsks} needed before you can send`, blocks: true };
  const open = f.asks.filter((a) => a.status !== "attached" && a.status !== "answered").length;
  if (open) return { ...row, tone: "warn", fact: `${open} still open` };
  return { ...row, tone: "ok", fact: f.asks.length ? "All in" : "Nothing extra" };
}

function filesRow(f) {
  const row = { id: "files", group: "documents", name: "Other files", act: "Attach" };
  if (f.hasMissingDocs) return { ...row, tone: "bad", fact: "A file is missing", blocks: true };
  return { ...row, tone: "ok", fact: `${f.attachedFiles} attached` };
}

export function buildPreauthChecklist(f) {
  const details = f.patientMissing > 0 && { id: "details", group: "patient", name: "Patient details", act: "Fill in", tone: "bad", fact: `${f.patientMissing} missing`, blocks: true };
  const routed = f.routedChecks || {};
  const rows = [verifyRow(f.biometric), details, ...clinicalRows(f), linesRow(f), planRow(f), asksRow(f), filesRow(f)].filter(Boolean).map((r) => withRouted(r, routed[r.id]));
  const shown = f.locked ? rows.map((r) => ({ ...asRecord(r), blocks: false })) : rows;
  return GROUPS.map(([id, title]) => ({ id, title, rows: shown.filter((r) => r.group === id) })).filter((g) => g.rows.length > 0);
}

export function firstPreauthItem(groups) {
  const rows = groups.flatMap((g) => g.rows);
  return (rows.find((r) => r.blocks && r.tone === "bad") || rows.find((r) => r.tone === "warn" && !r.his) || rows.find((r) => r.tone === "warn") || { id: "lines" }).id;
}
