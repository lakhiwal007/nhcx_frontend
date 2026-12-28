import { missingRequired } from "./planProfile";
import { CHECK_NAMES } from "./checks";
import { asRecord } from "../case/step/useCasePane";
import { SUBJECTS } from "../case/step/checklistShared";

const GROUPS = SUBJECTS;

const ATTENTION = new Set(["warn", "bad"]);

function verifyRow(biometric) {
  if (biometric?.waived) return { id: "verify", group: "patient", name: "Verify the patient", tone: "ok", fact: "Not needed for a newborn", act: "View" };
  if (!biometric?.required) return null;
  const row = { id: "verify", group: "patient", name: "Verify the patient", act: "Verify" };
  if (biometric.current) return { ...row, tone: "ok", fact: "Verified", act: "View" };
  return { ...row, tone: "warn", fact: biometric.latest?.status === "verified" ? "Lapsed" : "Not verified" };
}

function whoRow(members, chosenId, newborn) {
  const row = { id: "who", group: "patient", name: "Who is admitted", act: "Choose" };
  if (members.length === 0) return { ...row, tone: "idle", fact: "Not listed yet" };
  const chosen = members.find((m) => m.member_id === chosenId);
  if (!chosen) return { ...row, tone: "warn", fact: "Choose one", blocks: members.length > 1 };
  return { ...row, tone: "ok", fact: newborn ? "Newborn" : chosen.name || "Chosen" };
}

function treatmentRow(procedures, checks, packages, planReady, choice) {
  const row = { id: "treatment", group: "treatment", name: "Treatment", act: "Choose" };
  if (choice?.active) {
    const n = choice.chosen.length;
    return n ? { ...row, tone: "ok", fact: `${n} chosen` } : { ...row, tone: "warn", fact: "Choose a package" };
  }
  if (procedures.length === 0) return { ...row, tone: "warn", fact: "None recorded" };
  const code = (p) => String(p.code);
  const excluded = procedures.filter((p) => checks?.benefits.items.some((it) => it.excluded && String(it.product_or_service?.code) === code(p))).length;
  if (excluded) return { ...row, tone: "bad", fact: `${excluded} excluded`, act: "Change" };
  const notInPlan = planReady ? procedures.filter((p) => packages[code(p)] === null).length : 0;
  if (notInPlan) return { ...row, tone: "warn", fact: `${notInPlan} not in plan`, act: "Change" };
  return { ...row, tone: "ok", fact: `${procedures.length} planned` };
}

function checkStateRow(check, row, waitingOn) {
  if (waitingOn && (!check || check.state === "pending")) return { ...row, tone: "idle", fact: "Not sent yet" };
  if (!check || check.state === "pending") return { ...row, tone: "wait", fact: "Waiting" };
  if (check.state === "error") return { ...row, tone: "bad", fact: "Failed", failed: true };
  if (check.state === "unavailable") return { ...row, tone: "warn", fact: "No answer" };
  return null;
}

function validationRow(checks) {
  const row = { id: "validation", group: "payer", name: CHECK_NAMES.validation };
  const open = checkStateRow(checks?.validation, row, checks?.waitingOn);
  if (open) return open;
  if (checks.inforce === false) return { ...row, tone: "refused", fact: "Policy not active", blocks: true };
  return checks.inforce ? { ...row, tone: "ok", fact: "Policy active" } : { ...row, tone: "idle", fact: "Answered" };
}

function benefitsRow(checks) {
  const row = { id: "benefits", group: "payer", name: CHECK_NAMES.benefits };
  const count = checks?.benefits.items.length || 0;
  return checkStateRow(checks?.benefits, row, checks?.waitingOn) || { ...row, tone: "ok", fact: count ? `${count} ${count === 1 ? "item" : "items"}` : "No limits given" };
}

function authRow(checks, requirements) {
  const row = { id: "auth", group: "payer", name: CHECK_NAMES.auth };
  const open = checkStateRow(checks?.auth, row, checks?.waitingOn);
  if (open) return open;
  if (requirements.length) return { ...row, tone: "warn", fact: `${requirements.length} ${requirements.length === 1 ? "item" : "items"}` };
  return { ...row, tone: "ok", fact: checks.auth.required === false ? "Pre-auth not needed" : "Nothing needed" };
}

function planRow(plan, state) {
  const row = { id: "plan", group: "payer", name: "Insurance plan" };
  switch (state.key) {
    case "ready": {
      const packages = plan?.benefit_count;
      const fact = packages != null ? `${Number(packages).toLocaleString("en-IN")} packages` : "Ready";
      const shortened = plan?.subsetted || (plan?.missing_forms || []).length > 0 || missingRequired(plan).length > 0;
      return { ...row, tone: shortened ? "warn" : "ok", fact };
    }
    case "already":
    case "asking":
      return { ...row, tone: "wait", fact: "Asking the payer" };
    case "late":
      return { ...row, tone: "warn", fact: "Taking long" };
    case "not_requested":
      return { ...row, tone: "warn", fact: "Not requested" };
    case "no_plan":
      return { ...row, tone: "warn", fact: "No plan" };
    case "no_packages":
      return { ...row, tone: "warn", fact: "No packages" };
    default:
      return { ...row, tone: "bad", fact: "Failed" };
  }
}

export function buildChecklist({ biometric, members, chosenId, newborn, procedures, packages, checks, requirements, plan, state, locked, choice, packageFlag }) {
  const yours = [verifyRow(biometric), whoRow(members, chosenId, newborn), { ...treatmentRow(procedures, checks, packages, state.key === "ready", choice), ...(packageFlag ? { flag: packageFlag } : {}) }];
  const planFirst = { ...planRow(plan, state), unsettled: state.key !== "ready" };
  const rows = [...(locked ? yours.map((r) => r && { ...asRecord(r), blocks: false }) : yours), planFirst, validationRow(checks), benefitsRow(checks), locked ? asRecord(authRow(checks, requirements)) : authRow(checks, requirements)].filter(Boolean);
  return GROUPS.map(([id, title]) => ({ id, title, rows: rows.filter((r) => r.group === id) })).filter((g) => g.rows.length > 0);
}

export function firstOpen(groups) {
  const rows = groups.flatMap((g) => g.rows);
  const blocker = rows.find((r) => (r.tone === "bad" || r.tone === "refused") && r.id !== "plan");
  const yours = rows.find((r) => (r.group === "patient" || r.group === "treatment") && ATTENTION.has(r.tone));
  return (blocker || yours || rows.find((r) => r.tone === "bad") || rows.find((r) => r.unsettled) || { id: "validation" }).id;
}
