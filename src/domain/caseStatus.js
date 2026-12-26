export const STEP_LABELS = {
  insurance_and_eligibility: "Eligibility Check",
  preauth_ready: "Ready for Pre-auth",
  preauth_submitted: "Pre-auth Submitted",
  preauth_decided: "Pre-auth Decided",
  claim_submitted: "Claim Submitted",
  claim_decided: "Claim Decided",
  payment_pending: "Payment Pending",
  settled: "Settled",
};

const PAYMENT_CONFIG = {
  INITIATED: { label: "Payment Initiated", badgeClass: "badge-warning" },
  PROCESSED: { label: "Payment Processed", badgeClass: "badge-info" },
  SETTLED: { label: "Payment Settled", badgeClass: "badge-success" },
};

const MONEY_STEPS = {
  payment_pending: { label: "Payment Pending", badgeClass: "badge-warning" },
  settled: { label: "Settled", badgeClass: "badge-success" },
};

const CLAIM_DECISION_CONFIG = {
  APPROVED: { label: "Claim Approved", badgeClass: "badge-success" },
  PARTIALLY_APPROVED: { label: "Claim Partially Approved", badgeClass: "badge-warning" },
  QUERIED: { label: "Claim Query", badgeClass: "badge-error" },
  REJECTED: { label: "Claim Rejected", badgeClass: "badge-error" },
};

const DISCHARGE_DECISION_CONFIG = {
  APPROVED: { label: "Discharge Approved", badgeClass: "badge-success" },
  PARTIALLY_APPROVED: { label: "Discharge Partially Approved", badgeClass: "badge-warning" },
  QUERIED: { label: "Discharge Query", badgeClass: "badge-error" },
  REJECTED: { label: "Discharge Rejected", badgeClass: "badge-error" },
};

const FINAL_CLAIM_STEPS = ["claim_decided", "payment_pending", "settled"];

export const isDischargeDecision = (c) => {
  if (!c?.claim_decision) return false;
  if (c.legs?.claim) return c.legs.claim === "draft";
  return !!c.current_step && !FINAL_CLAIM_STEPS.includes(c.current_step);
};

const DECISION_CONFIG = {
  APPROVED: { label: "Pre-auth Approved", badgeClass: "badge-success" },
  PARTIALLY_APPROVED: { label: "Partially Approved", badgeClass: "badge-warning" },
  QUERIED: { label: "Payer Query", badgeClass: "badge-error" },
  REJECTED: { label: "Pre-auth Rejected", badgeClass: "badge-error" },
  CANCELLED: { label: "Pre-auth Cancelled", badgeClass: "badge-info" },
};

const OPEN_LEGS = {
  preauth: {
    submitting: { label: "Pre-auth Submitted", badgeClass: "badge-warning" },
    cancelling: { label: "Cancelling Pre-auth", badgeClass: "badge-warning" },
    unclear: { label: "Pre-auth Unclear", badgeClass: "badge-warning" },
    error: { label: "Pre-auth Not Delivered", badgeClass: "badge-error" },
  },
  discharge: {
    submitting: { label: "Discharge Submitted", badgeClass: "badge-warning" },
    unclear: { label: "Discharge Unclear", badgeClass: "badge-warning" },
    error: { label: "Discharge Not Delivered", badgeClass: "badge-error" },
  },
  claim: {
    submitting: { label: "Claim Submitted", badgeClass: "badge-warning" },
    unclear: { label: "Claim Unclear", badgeClass: "badge-warning" },
    error: { label: "Claim Not Delivered", badgeClass: "badge-error" },
  },
};

const LEG_DECISIONS = { approved: "APPROVED", partial: "PARTIALLY_APPROVED", queried: "QUERIED", rejected: "REJECTED", cancelled: "CANCELLED" };

export const activeLeg = (c) => {
  const legs = c?.legs;
  if (!legs) return null;
  if (legs.claim && legs.claim !== "draft") return { leg: "claim", state: legs.claim };
  if (legs.discharge && !["none", "done"].includes(legs.discharge)) return { leg: "discharge", state: legs.discharge };
  if (legs.preauth && legs.preauth !== "none") return { leg: "preauth", state: legs.preauth };
  return null;
};

const legStatus = (active) => {
  if (!active) return null;
  const decisions = { claim: CLAIM_DECISION_CONFIG, discharge: DISCHARGE_DECISION_CONFIG, preauth: DECISION_CONFIG }[active.leg];
  return OPEN_LEGS[active.leg][active.state] || decisions[LEG_DECISIONS[active.state]] || null;
};

export const eligibilityFailed = (c) => c?.current_step === "insurance_and_eligibility" && ((c.cashless_status ?? c.status) === "failed" || c.coverage_eligibility_status === "failed");

const CASHLESS_STATUS_CONFIG = {
  complete: { badgeClass: "badge-success" },
  pending: { badgeClass: "badge-warning" },
  partial: { badgeClass: "badge-info" },
  failed: { badgeClass: "badge-error" },
};

const CLAIM_STATUS_CONFIG = {
  draft: { label: "Claim Draft", badgeClass: "badge-info" },
  submitted: { label: "Claim Submitted", badgeClass: "badge-warning" },
  in_process: { label: "Claim In Process", badgeClass: "badge-warning" },
  settled: { label: "Claim Settled", badgeClass: "badge-success" },
  complete: { label: "Claim Complete", badgeClass: "badge-success" },
};

export const resolveCaseStatus = (claim) => {
  if (!claim) return { label: "Unknown", badgeClass: "badge-info" };
  if (isClosedCase(claim)) return { label: "Closed", badgeClass: "badge-info" };
  if (isReplacedCase(claim)) return { label: "Replaced", badgeClass: "badge-info" };

  const paid = claim.payment_status?.replace("PAYMENT_", "").toUpperCase();
  if (paid && PAYMENT_CONFIG[paid]) return PAYMENT_CONFIG[paid];

  if (MONEY_STEPS[claim.current_step]) return MONEY_STEPS[claim.current_step];

  const current = legStatus(activeLeg(claim));
  if (current) return current;

  const claimDecision = claim.claim_decision?.toUpperCase();
  const decisionConfig = isDischargeDecision(claim) ? DISCHARGE_DECISION_CONFIG : CLAIM_DECISION_CONFIG;
  if (claimDecision && decisionConfig[claimDecision]) return decisionConfig[claimDecision];

  const preauthDecision = claim.preauth_status?.toUpperCase();
  if (preauthDecision && DECISION_CONFIG[preauthDecision]) return DECISION_CONFIG[preauthDecision];

  if (STEP_LABELS[claim.current_step]) {
    const cashlessStatus = claim.cashless_status ?? claim.status;
    if (eligibilityFailed(claim)) return { label: "Eligibility Failed", badgeClass: "badge-error" };
    const tone = CASHLESS_STATUS_CONFIG[cashlessStatus] ?? CASHLESS_STATUS_CONFIG.pending;
    return { label: STEP_LABELS[claim.current_step], badgeClass: tone.badgeClass };
  }

  return CLAIM_STATUS_CONFIG[claim.status] ?? CLAIM_STATUS_CONFIG.draft;
};

const ceAnswers = (ce) => [ce?.validation, ce?.benefits, ce?.auth_requirements].filter(Boolean);

// Every member on the card, across the three checks, once per member id.
export const eligibilityBeneficiaries = (ce) => {
  const seen = new Map();
  ceAnswers(ce)
    .flatMap((sub) => sub.beneficiaries || [])
    .forEach((b) => {
      const key = b.member_id || `${b.name}|${b.dob}`;
      const prev = seen.get(key);
      seen.set(key, prev ? { ...prev, ...b, checked: prev.checked || b.checked } : b);
    });
  return [...seen.values()];
};

// The documents and forms the payer asks for, across the three checks.
export const eligibilityRequirements = (ce) => {
  const seen = new Map();
  ceAnswers(ce)
    .flatMap((sub) => sub.requirements || [])
    .forEach((r) => {
      const key = [r.kind, r.code, r.form_url, r.for_code].join("|");
      if (!seen.has(key)) seen.set(key, r);
    });
  return [...seen.values()];
};

// The four stages of the journey, and which `current_step` values belong to
// each. `current_step` is the authoritative journey position; a row's
// `status` only rolls up eligibility prep (its "complete" does not mean the
// preauth or claim is done), so nothing here reads `status`.
export const STAGES = [
  { key: "eligibility", label: "Eligibility", steps: ["insurance_and_eligibility"] },
  { key: "preauth",     label: "Pre-auth",    steps: ["preauth_ready", "preauth_submitted", "preauth_decided"] },
  { key: "claim",       label: "Claim",       steps: ["claim_submitted", "claim_decided"] },
  { key: "payment",     label: "Payment",     steps: ["payment_pending", "settled"] },
];

// `current_step` is nullable on the row; infer the closest step from the
// decision/payment fields rather than leave the case unplaced.
export function caseStep(claim) {
  if (claim.current_step) return claim.current_step;
  if (/SETTLED/i.test(claim.payment_status || "")) return "settled";
  if (claim.payment_status) return "payment_pending";
  if (claim.claim_decision) return claim.use_type === "claim" ? "claim_decided" : "preauth_decided";
  if (claim.preauth_status) return "preauth_decided";
  return "insurance_and_eligibility";
}

export function stageIndex(claim) {
  const step = caseStep(claim);
  const i = STAGES.findIndex((st) => st.steps.includes(step));
  return i < 0 ? 0 : i;
}

export const isSettled = (c) => caseStep(c) === "settled";

export const isPaymentPending = (c) => !!c && caseStep(c) === "payment_pending";

export const isClosedCase = (c) => c?.status === "closed";

export const isReplacedCase = (c) => c?.status === "superseded";

const ATTENTION_STATES = ["queried", "rejected", "error", "unclear"];

export const isRejectedCase = (c) => (c?.legs ? activeLeg(c)?.state === "rejected" : /REJECTED/i.test(`${c?.claim_decision || ""} ${c?.preauth_status || ""}`));

export function needsAttention(claim) {
  if (isClosedCase(claim)) return false;
  if (claim.pending_tasks?.length) return true;
  if (isReplacedCase(claim) || isSettled(claim)) return false;
  if (claim.legs) return eligibilityFailed(claim) || ATTENTION_STATES.includes(activeLeg(claim)?.state);
  const terminalQuery = /QUERIED|REJECTED/i;
  return (
    terminalQuery.test(String(claim.claim_decision || "")) ||
    terminalQuery.test(String(claim.preauth_status || ""))
  );
}
