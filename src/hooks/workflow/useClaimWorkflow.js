import { useCallback, useEffect, useRef, useState } from "react";
import { api, markHandled } from "../../api";
import { useSend } from "../util/useSend";
import { useCaseDocuments } from "../case/useCaseDocuments";
import { useWorkflowStatus } from "../case/useWorkflowStatus";
import { useStageRefresh } from "../case/useStageRefresh";
import { liveAsks, needsReason } from "../../components/case/asks/askStatus";
import { verdictFor } from "../../components/case/step/verdict";
import { buildClaimChecklist } from "../../components/case/claim/claimChecklist";

const POLL_INTERVAL_MS = 7000;
const HIS_BLOCKERS = new Set(["diagnoses", "items", "preauth_ref"]);
const PREAUTH_BLOCKS = {
  submitting: "Wait for the payer's answer on the pre-auth.",
  queried: "The payer has a question on the pre-auth. Answer it first.",
  cancelling: "Wait for the payer's answer on the cancellation.",
  cancelled: "The pre-auth was cancelled, so no claim can be sent on it.",
  rejected: "The payer rejected the pre-auth, so no claim can be sent on it.",
};
const CLAIM_TERMINAL = new Set(["complete", "not_found", "failed"]);

const answerBody = (answer) =>
  answer ? { questionnaire_response: { status: "completed", item: [{ linkId: "query-1", answer: [{ valueString: answer }] }] } } : {};

const draftParams = (caseId, claimId) => (caseId ? { cashless_case_id: caseId } : claimId ? { claim_id: claimId } : null);

export function useClaimWorkflow(ctx, { navState = {}, biometric = null, locked = false, onDischargeSent, onFinalSent } = {}) {
  const { caseState, updateCaseState, cashlessCase, caseRecord, moneyLedger, timelineEvents, refreshTimeline, reloadCase, setDraftFiles } = ctx;
  const claimId = caseState.claim_id || navState.claim_id || null;
  const caseId = caseState.cashless_case_id || navState.cashless_case_id || null;
  const anchor = caseId || claimId || null;
  const filesKey = anchor ? `${anchor}:claim` : null;
  const dischargeId = caseState.dischargeCorrelationId || null;
  const finalId = caseState.claimCorrelationId || null;
  const releaseId = caseState.releaseCorrelationId || caseRecord?.release?.correlation_id || null;

  const [state, setState] = useState({ key: null, draft: null, missingFields: [], error: null, attempt: 0 });
  const [askForms, setAskForms] = useState([]);
  const [asksReload, setAsksReload] = useState(0);
  const [asksError, setAsksError] = useState(null);
  const [ackOverCeiling, setAckOverCeiling] = useState(false);

  const loadKey = `${anchor || ""}|${state.attempt}`;
  const loading = !!anchor && state.key !== loadKey;

  useEffect(() => {
    const params = draftParams(caseId, claimId);
    if (!params) return undefined;
    let cancelled = false;
    api
      .prepareClaimDraft(params)
      .then((res) => {
        if (!cancelled) setState((prev) => ({ ...prev, key: loadKey, draft: res, missingFields: res.missing_fields ?? [], error: null }));
      })
      .catch((err) => {
        if (cancelled) return;
        markHandled(err);
        setState((prev) => ({ ...prev, key: loadKey, draft: null, missingFields: [], error: err?.message || "The claim draft could not be built." }));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, claimId, loadKey]);

  const draft = state.key === loadKey ? state.draft : null;
  const loadedMissing = state.key === loadKey ? state.missingFields : [];
  const reload = () => setState((prev) => ({ ...prev, attempt: prev.attempt + 1 }));
  const setMissingFields = (next) => setState((prev) => ({ ...prev, missingFields: next }));

  const draftClaimId = draft?.claim_id ?? null;
  const draftCaseId = draft?.cashless_case_id ?? null;
  const storedClaimId = caseState.claim_id;
  const storedCaseId = caseState.cashless_case_id;
  useEffect(() => {
    const updates = {};
    if (draftClaimId && !storedClaimId) updates.claim_id = draftClaimId;
    if (draftCaseId && !storedCaseId) updates.cashless_case_id = draftCaseId;
    if (Object.keys(updates).length) updateCaseState(updates);
  }, [draftClaimId, draftCaseId, storedClaimId, storedCaseId, updateCaseState]);

  const refreshAsks = () => {
    const params = draftParams(caseId, claimId);
    if (!params) return;
    setAsksReload((n) => n + 1);
    setAsksError(null);
    api
      .prepareClaimDraft(params)
      .then((res) => setState((prev) => (prev.draft ? { ...prev, draft: { ...prev.draft, payer_asks: res.payer_asks, items: res.items, total_amount: res.total_amount } } : prev)))
      .catch((err) => {
        markHandled(err);
        setAsksError(err?.message || "The payer's list did not load. Try again.");
      });
  };

  const recordClaim = caseRecord?.claim?.correlation_id || null;
  const recordFinal = caseRecord?.claim?.final_correlation_id;
  const recordDischarge = caseRecord?.claim?.discharge_correlation_id;
  const recordLeg = caseRecord?.legs?.claim;
  const seenRecord = useRef({});
  useEffect(() => {
    if (recordFinal !== undefined) {
      const seen = seenRecord.current;
      const newFinal = recordFinal && recordFinal !== seen.final;
      const newDischarge = recordDischarge && recordDischarge !== seen.discharge;
      seenRecord.current = { final: recordFinal, discharge: recordDischarge };
      if (recordFinal && recordLeg !== "draft" && (!finalId || (newFinal && recordFinal !== finalId))) updateCaseState({ claimCorrelationId: recordFinal });
      if (recordDischarge && (!dischargeId || (newDischarge && recordDischarge !== dischargeId))) updateCaseState({ dischargeCorrelationId: recordDischarge });
      return;
    }
    if (!recordClaim || finalId) return;
    if ((recordLeg ?? "sent") === "draft") {
      if (!dischargeId) updateCaseState({ dischargeCorrelationId: recordClaim });
    } else {
      updateCaseState({ claimCorrelationId: recordClaim });
    }
  }, [recordClaim, recordFinal, recordDischarge, recordLeg, finalId, dischargeId, updateCaseState]);

  const discharge = useWorkflowStatus((signal) => api.getClaimStatus(dischargeId, signal), {
    key: dischargeId,
    intervalMs: POLL_INTERVAL_MS,
    isTerminal: (res) => CLAIM_TERMINAL.has(res?.status) || res?.decision === "REJECTED" || res?.decision === "QUERIED",
    onTerminal: () => refreshTimeline?.(),
  });
  const final = useWorkflowStatus((signal) => api.getClaimStatus(finalId, signal), {
    key: finalId,
    intervalMs: POLL_INTERVAL_MS,
    isTerminal: (res) => CLAIM_TERMINAL.has(res?.status),
    onTerminal: () => {
      refreshTimeline?.();
      reloadCase?.();
    },
  });
  const release = useWorkflowStatus((signal) => api.getReprocessStatus(releaseId, signal), {
    key: releaseId,
    intervalMs: POLL_INTERVAL_MS,
    isTerminal: (res) => res?.status === "complete" || res?.status === "failed",
    onTerminal: () => refreshTimeline?.(),
  });

  useStageRefresh(ctx, () => {
    refreshAsks();
    return Promise.all([discharge.refresh(), final.refresh(), release.refresh()]);
  });

  const fetchRecord = useCallback((recordId) => api.fetchHealthRecord("claim", draftParams(caseId, claimId), recordId), [caseId, claimId]);
  const documents = useCaseDocuments(ctx, { key: filesKey, seed: draft?.supporting_documents, records: draft?.health_records, fetchRecord, persist: caseId ? { caseId, stage: "claim" } : null });
  const docs = documents.documents;
  const asks = liveAsks(draft?.payer_asks, docs, askForms);
  const askCodes = asks.filter((a) => a.kind === "document").map((a) => String(a.code));
  const otherDocs = documents.partition(askCodes).otherDocs.filter((d) => !d.session);
  const blockingAsks = asks.filter((a) => a.blocking);
  const warnAsks = asks.filter(needsReason);
  const hasMissingDocs = otherDocs.some((d) => !d.optional && !d.url && !d.attachment);
  const attached = docs.filter((d) => d.url || d.attachment);

  const proofAttached = docs.some((doc) => String(doc.category || "").toUpperCase() === "DOB" && (doc.url || doc.attachment));
  const missingFields = proofAttached ? loadedMissing.filter((f) => f !== "newborn.proof_of_birth") : loadedMissing;
  const newbornMissing = missingFields.filter((f) => f.startsWith("newborn."));
  const patientContextMissing = missingFields.filter((f) => !HIS_BLOCKERS.has(f.toLowerCase()) && !f.startsWith("discharge.") && !f.startsWith("newborn."));
  const dischargeMissing = missingFields.filter((f) => f.startsWith("discharge."));
  const hisBlockers = missingFields.filter((f) => HIS_BLOCKERS.has(f.toLowerCase()) && f.toLowerCase() !== "preauth_ref");
  const dischargeRules = draft?.discharge_rules;
  const hasPreauthRef = !!draft?.preauth_ref;

  const authorizedCeiling = moneyLedger?.authorized_ceiling?.value;
  const billedTotal = draft?.total_amount;
  const overCeiling = authorizedCeiling != null && billedTotal != null && billedTotal > authorizedCeiling;
  const ceilingExcess = overCeiling ? billedTotal - authorizedCeiling : 0;

  const dischargeView = verdictFor(discharge.data);
  const dischargeRejected = dischargeView.decision === "REJECTED";
  const dischargeQueried = dischargeView.decision === "QUERIED";
  const dischargeFailed = dischargeView.phase === "failed";
  const dischargeWaiting = !!dischargeId && discharge.phase === "waiting";
  const dischargeIntimation = cashlessCase?.discharge_intimation !== false;

  const legs = cashlessCase?.legs;
  const dischargeAsked = dischargeQueried || (dischargeFailed && legs?.discharge === "queried");
  const dischargeToCorrect = dischargeRejected || (dischargeFailed && legs?.discharge === "rejected");
  const preauthBlock = PREAUTH_BLOCKS[legs?.preauth] || null;

  const claimView = verdictFor(final.data);
  const decisionEvent = [...(timelineEvents || [])].reverse().find((e) => e.workflow === "claim" && e.decision && !e.detail?.refused && !String(e.detail?.workflow_type || "").startsWith("discharge"));
  const provenance = decisionEvent ? { ...decisionEvent.decision, nhcx_workflow_id: decisionEvent.nhcx_workflow_id } : null;
  const finalFailed = claimView.phase === "failed";
  const finalSent = !!finalId && !finalFailed;
  const finalWaiting = !!finalId && final.phase === "waiting";
  const claimDecided = claimView.phase === "decided" && !!claimView.decision && claimView.decision !== "UNKNOWN";
  const claimUnclear = claimView.phase === "decided" && !claimDecided;
  const ambiguous = claimDecided && !!(provenance?.ambiguous ?? claimView.ambiguous);
  const claimTotals = final.data?.totals || {};
  const claimApproved = final.data?.approved_amount ?? claimTotals.benefit?.value ?? claimTotals.approved?.value ?? null;
  const claimRequested = claimTotals.submitted?.value ?? draft?.total_amount ?? null;
  const isApproved = claimView.decision === "APPROVED";
  const isPartial = claimView.decision === "PARTIALLY_APPROVED";
  const isQueried = claimView.decision === "QUERIED";
  const isRejected = claimView.decision === "REJECTED";
  const settledGross = moneyLedger?.settlement?.gross;
  const claimAsked = isQueried || (finalFailed && legs?.claim === "queried");
  const appealUsed = !!cashlessCase?.release_once && !!caseRecord?.reprocess && caseRecord.reprocess.status !== "error";
  const releaseOwed = cashlessCase?.release_cap ?? (settledGross != null && claimRequested != null ? Math.max(0, claimRequested - settledGross) : 0);
  const canRelease = (isApproved || isPartial) && !cashlessCase?.release_blocked && releaseOwed > 0;

  const justification = [
    ["Chief complaints", draft?.chief_complaints],
    ["Clinical findings", draft?.clinical_findings],
    ["Investigations", draft?.investigations],
    ["Medications", draft?.medications],
    ["Vitals", draft?.vitals],
  ].filter(([, codes]) => codes?.length > 0);

  const docsLocked = locked || finalSent;
  const detailsLocked = docsLocked || (["submitting", "unclear", "approved", "partial"].includes(legs?.discharge) && dischargeMissing.length === 0);
  const groups = buildClaimChecklist({
    biometric,
    patientMissing: patientContextMissing.length,
    newbornMissing,
    dischargeRequired: !!dischargeRules?.required,
    dischargeMissing: dischargeMissing.length,
    dischargeType: draft?.discharge?.type,
    dischargedAt: draft?.discharge?.discharged_at,
    hasPreauthRef,
    preauthRef: draft?.preauth_ref,
    dischargeDate: draft?.discharge_date || draft?.discharge?.discharged_at,
    justified: justification.reduce((sum, [, codes]) => sum + codes.length, 0),
    hisBlocked: hisBlockers.length > 0,
    ceilingExcess,
    ackOverCeiling,
    authorised: authorizedCeiling,
    total: draft?.total_amount,
    asks,
    hasMissingDocs,
    attachedFiles: otherDocs.filter((d) => d.url || d.attachment).length,
    dischargeIntimation,
    dischargeRejected,
    dischargeFailed,
    dischargePolling: dischargeWaiting,
    dischargeSent: !!dischargeId,
    dischargeDecision: dischargeView.decision,
    dischargeNoAnswer: dischargeView.phase === "not_found",
    finalFailed,
    finalSent,
    decision: claimView.phase === "decided" ? claimView.decision || "UNKNOWN" : null,
    notFound: claimView.phase === "not_found",
    locked: docsLocked,
  });
  const blockers = groups.flatMap((g) => g.rows).filter((r) => r.blocks);
  const dischargeBlockers = blockers.filter((r) => r.id !== "bill" || hisBlockers.length > 0);
  const dischargeNext = dischargeIntimation && !finalId && (!dischargeId || dischargeFailed);
  const finalAllowed = !dischargeAsked && !dischargeToCorrect && !dischargeWaiting;
  const canSend = missingFields.length === 0 && hasPreauthRef && !hasMissingDocs;

  const sendDischarge = useSend(
    async () => {
      const res = await api.submitDischargeClaim({ claim_id: draft.claim_id, ...(attached.length > 0 && { supporting_documents: attached }) });
      updateCaseState({ dischargeCorrelationId: res.correlation_id });
      return res;
    },
    { success: "Discharge claim sent to the payer", onDone: onDischargeSent },
  );

  const sendFinal = useSend(
    async () => {
      const res = await api.submitFinalClaim({ claim_id: draft.claim_id, ...(attached.length > 0 && { supporting_documents: attached }) });
      updateCaseState({ claimCorrelationId: res.correlation_id });
      if (filesKey) setDraftFiles(filesKey, []);
      return res;
    },
    { success: "Final claim sent to the payer", onDone: onFinalSent },
  );

  const answerQuery = async ({ answer, docs: files, lines }) => {
    const res = await api.respondClaimQuery({ claim_id: draft?.claim_id || claimId, ...(files?.length > 0 && { supporting_documents: files }), ...(lines?.length > 0 && { query_answers: lines }), ...answerBody(answer) });
    updateCaseState({ claimCorrelationId: res.correlation_id });
    return res;
  };

  const requestRelease = useSend(
    async ({ amount, note, documents }) => {
      const res = await api.requestClaimRelease({ claim_id: claimId, amount: Number(amount), ...(note?.trim() ? { note: note.trim() } : {}), ...(documents?.length ? { supporting_documents: documents } : {}) });
      updateCaseState({ releaseCorrelationId: res.correlation_id || null, releaseRequestedAt: new Date().toISOString() });
      return res;
    },
    { success: "Balance request sent to the payer" },
  );

  const resubmitDischarge = useSend(
    async ({ items, answer }) => {
      const res = await api.resubmitDischargeClaim({
        ...(claimId ? { claim_id: claimId } : {}),
        ...(items?.length > 0 ? { items } : {}),
        ...(attached.length > 0 ? { supporting_documents: attached } : {}),
        ...(dischargeAsked && answer?.trim() ? answerBody(answer.trim()) : {}),
      });
      updateCaseState({ dischargeCorrelationId: res.correlation_id });
      return res;
    },
    { success: dischargeAsked ? "Answer sent to the payer" : "Discharge claim sent again", onDone: onDischargeSent },
  );

  const askGateway = useSend(
    async () => {
      const res = await api.requestGatewayStatus({ correlation_id: finalId, claim_id: claimId, use_case: "claim" });
      if (!res?.enquiry_correlation_id) throw new Error(res?.message || res?.error?.message || "The status enquiry could not be sent.");
      return res;
    },
    { success: "Status asked. See History." },
  );

  return {
    claimId,
    caseId,
    draft,
    loading,
    error: state.key === loadKey ? state.error : null,
    reload,
    missingFields,
    setMissingFields,
    patientContextMissing,
    newbornMissing,
    dischargeMissing,
    hisBlockers,
    dischargeRules,
    hasPreauthRef,
    documents,
    docs,
    otherDocs,
    attached,
    asks,
    setAskForms,
    asksReload,
    asksError,
    refreshAsks,
    blockingAsks,
    warnAsks,
    authorizedCeiling,
    overCeiling,
    ceilingExcess,
    ackOverCeiling,
    setAckOverCeiling,
    justification,
    dischargeId,
    discharge,
    dischargeView,
    dischargeRejected,
    dischargeQueried,
    dischargeFailed,
    dischargeWaiting,
    dischargeIntimation,
    finalId,
    final,
    claimView,
    provenance,
    ambiguous,
    finalFailed,
    finalSent,
    finalWaiting,
    claimDecided,
    claimUnclear,
    claimTotals,
    claimApproved,
    claimRequested,
    isApproved,
    isPartial,
    isQueried,
    isRejected,
    releaseOwed,
    releaseId,
    release,
    canRelease,
    claimAsked,
    appealUsed,
    dischargeAsked,
    dischargeToCorrect,
    preauthBlock,
    docsLocked,
    detailsLocked,
    groups,
    blockers,
    dischargeBlockers,
    dischargeNext,
    finalAllowed,
    canSend,
    sendDischarge,
    sendFinal,
    answerQuery,
    requestRelease,
    resubmitDischarge,
    askGateway,
  };
}
