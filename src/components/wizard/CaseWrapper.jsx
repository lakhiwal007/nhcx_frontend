import { useState, useEffect, useCallback, useRef } from "react";
import { Routes, Route, useNavigate, useParams, useLocation, Navigate } from "react-router-dom";
import { m, AnimatePresence } from "framer-motion";
import { api, markHandled } from "../../api";
import { useReadOnly } from "../../lib/readOnly";
import { Button, EmptyState, LoadingBlock } from "../ui/Common";
import { saveWorkflow, loadWorkflow } from "../../lib/workflowStorage";
import CaseFileHeader from "../case/frame/CaseFileHeader";
import BackButton from "../ui/BackButton";
import CaseStepper from "../case/frame/CaseStepper";
import CaseNotesDrawer from "../case/frame/CaseNotes";
import CaseMessagesDrawer from "../case/frame/CaseMessages";
import AnswerPayerQuery from "../case/asks/AnswerPayerQuery";
import CloseCaseModal from "../case/frame/CloseCaseModal";
import TechnicalDetails from "../case/step/TechnicalDetails";
import { useCaseNotes } from "../../hooks/case/useCaseNotes";
import CommunicationDetailDrawer from "../communications/CommunicationDetail";
import { awaitsAnswer } from "../../domain/communications";
import { buildConversation } from "../../domain/conversation";
import { payerLabel } from "../../lib/payerNames";
import { buildStages, landingStage, stageAmounts, stageInfo, standingDecision, standingPreauthRef } from "../case/frame/caseStages";
import { History } from "lucide-react";
import { useCaseRecord } from "../../hooks/case/useCaseRecord";
import { usePoll } from "../../hooks/util/usePoll";
import { useCasePulse, useOnChange } from "../../lib/pulse";

import PayerPolicy from "./PayerPolicy";
import EligibilityPrep from "./EligibilityPrep";
import PreauthDraft from "./PreauthDraft";
import PreauthStatus from "./PreauthStatus";
import PreauthEnhancement from "./PreauthEnhancement";
import ClaimsScreen from "./ClaimsScreen";
import ReprocessScreen from "./ReprocessScreen";
import PaymentReconciliation from "./PaymentReconciliation";
import CaseTimeline from "./CaseTimeline";
import ErrorBoundary from "../ui/ErrorBoundary";
import { formatCaseRef, formatDate, formatDuration, formatTime } from "../../lib/format.js";
import { buildClaimPack } from "../../lib/claimPack.js";
import ConfirmModal from "../ui/ConfirmModal";
import { toast } from "../../lib/toast";
import { clearReturn, rememberCase, touchReturn } from "../../shell/returnToCase";

const COMMS_POLL_MS = 60_000;
const ISSUE_LABELS = { timeline: "the money summary", comms: "payer messages", case: "the case status" };

function DiscoverRedirect() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set("discover", "1");
  return <Navigate to={{ pathname: "../payer", search: `?${params.toString()}` }} replace />;
}

export default function CaseWrapper() {
  const { id } = useParams();
  const location = useLocation();
  const caseParam = new URLSearchParams(location.search).get("case");
  const knownCase = useRef(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (caseParam && knownCase.current && String(caseParam) !== String(knownCase.current)) {
      knownCase.current = null;
      setNonce((n) => n + 1);
    }
  }, [caseParam]);

  const reportCase = useCallback((cid) => {
    knownCase.current = cid;
  }, []);

  return <CaseWorkspace key={`${id}:${nonce}`} reportCase={reportCase} />;
}

function CaseWorkspace({ reportCase }) {
  const readOnly = useReadOnly();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(tick);
  }, []);
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const currentStepPath = location.pathname.split("/").pop();
  const caseParam = new URLSearchParams(location.search).get("case");

  const [patient, setPatient] = useState(null);
  const [packBusy, setPackBusy] = useState(false);
  const [packAsk, setPackAsk] = useState(null);
  const [loading, setLoading] = useState(true);

  const childSaved = loadWorkflow(id);
  const resumeCaseId = location.state?.cashless_case_id ?? caseParam ?? (location.state?.newCase ? null : childSaved?.cashless_case_id) ?? null;
  const childSavedForCase = childSaved && (!childSaved.cashless_case_id || String(childSaved.cashless_case_id) === String(resumeCaseId)) ? childSaved : null;
  const saved = location.state?.newCase ? null : resumeCaseId ? loadWorkflow(resumeCaseId) || childSavedForCase : childSaved;

  const isNewCase = !!location.state?.newCase || (!!saved && !saved.cashless_case_id);
  const navAdmissionId = location.state?.admission_id ?? saved?.admission_id ?? null;
  const navAppointmentId = location.state?.appointment_id ?? saved?.appointment_id ?? null;

  const [caseState, setCaseState] = useState({
    payer: null,
    policy: null,
    admission_id: location.state?.admission_id || null,
    appointment_id: location.state?.appointment_id || null,
    visit_type: location.state?.visit_type || (location.state?.appointment_id ? "opd" : "ipd"),
    estimatedBillAmount: location.state?.estimatedBillAmount || null,
    cashless_case_id: resumeCaseId || null,
    claim_id: location.state?.claim_id || null,
    eligibility_correlation_id: null,
    preauthCorrelationId: null,
    preauthRef: null,
    preauthDecision: null,
    approvedAmount: null,
    claimCorrelationId: null,
    dischargeCorrelationId: null,
    draftData: null,
    ...saved,
    ...(location.state?.preauthCorrelationId ? { preauthCorrelationId: location.state.preauthCorrelationId } : {}),
  });

  const [seed, setSeed] = useState(null);
  const [timeline, setTimeline] = useState(null);
  const [loadIssues, setLoadIssues] = useState({});
  const [patientError, setPatientError] = useState(null);
  const flagIssue = useCallback((key, message) => {
    setLoadIssues((prev) => {
      if (message ? prev[key] === message : !(key in prev)) return prev;
      const next = { ...prev };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });
  }, []);

  const [draftFiles, setDraftFilesState] = useState({});
  const setDraftFiles = useCallback((key, files) => {
    setDraftFilesState((prev) => ({ ...prev, [key]: typeof files === "function" ? files(prev[key]) : files }));
  }, []);

  const updateCaseState = useCallback(
    (updates) => {
      setCaseState((prev) => {
        const next = { ...prev, ...updates };
        const storageKey = next.cashless_case_id ?? id;
        saveWorkflow(storageKey, next);
        if (next.cashless_case_id && String(storageKey) !== String(id)) {
          saveWorkflow(id, { cashless_case_id: next.cashless_case_id });
        }
        return next;
      });
    },
    [id],
  );

  const typedMobile = caseState.patientMobile;
  const mobileSaved = caseState.patientMobileSaved;
  useEffect(() => {
    const caseId = caseState.cashless_case_id;
    if (!caseId || !typedMobile || mobileSaved === `${caseId}:${typedMobile}`) return;
    api
      .patchCashlessPatientContext(caseId, { patient_context: { mobile: typedMobile } })
      .then(() => updateCaseState({ patientMobileSaved: `${caseId}:${typedMobile}` }))
      .catch(markHandled);
  }, [caseState.cashless_case_id, typedMobile, mobileSaved, updateCaseState]);

  const ledgerCaseId = caseState.cashless_case_id;
  const refreshTimeline = useCallback(async () => {
    if (!ledgerCaseId) return;
    try {
      const res = await api.getCaseTimeline(ledgerCaseId, {});
      setTimeline(res || null);
      flagIssue("timeline", null);
    } catch (err) {
      flagIssue("timeline", err?.message || "The audit trail could not be read.");
    }
  }, [ledgerCaseId, flagIssue]);
  useEffect(() => {
    const timer = setTimeout(refreshTimeline, 0);
    return () => clearTimeout(timer);
  }, [refreshTimeline, caseState.preauthDecision, caseState.approvedAmount, caseState.claimCorrelationId, caseState.dischargeCorrelationId]);

  const { notes, loaded: notesLoaded, error: notesError, refresh: refreshNotes } = useCaseNotes(ledgerCaseId);
  const [notesOpen, setNotesOpen] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reopen, setReopen] = useState({ busy: false, error: null });

  const [communications, setCommunications] = useState([]);
  const [openCommId, setOpenCommId] = useState(null);
  const openQuestions = communications.filter(awaitsAnswer);
  const [replyTo, setReplyTo] = useState(null);

  const refreshComms = useCallback(async () => {
    if (!ledgerCaseId) return;
    try {
      const res = await api.listCommunications({ cashless_case_id: ledgerCaseId, limit: 50 });
      setCommunications(res?.communications || []);
      flagIssue("comms", null);
    } catch (err) {
      flagIssue("comms", err?.message || "The payer messages could not be read.");
    }
  }, [ledgerCaseId, flagIssue]);

  const caseRecord = useCaseRecord(ledgerCaseId, {
    seed,
    onLoaded: (full) => {
      const claimId = location.state?.claim_id ?? full.claim?.claim_id ?? null;
      const sameCase = String(full.cashless_case_id) === String(caseState.cashless_case_id);
      const sameClaim = claimId == null || claimId === caseState.claim_id;
      if (full.cashless_case_id && (!sameCase || !sameClaim)) {
        updateCaseState({ cashless_case_id: full.cashless_case_id, claim_id: claimId ?? caseState.claim_id ?? null });
      }
    },
  });
  const cashlessCase = caseRecord.record;
  const overrideCase = caseRecord.override;
  const recordPreauthId = caseRecord.full?.preauth?.correlation_id || null;
  const recordPreauthDecision = caseRecord.full?.preauth?.decision || null;
  const seenPreauth = useRef(null);
  useEffect(() => {
    if (!recordPreauthId) return;
    const fresh = recordPreauthId !== seenPreauth.current;
    seenPreauth.current = recordPreauthId;
    if (fresh && caseState.preauthCorrelationId && recordPreauthId !== caseState.preauthCorrelationId) {
      updateCaseState({ preauthCorrelationId: recordPreauthId, preauthDecision: recordPreauthDecision });
    }
  }, [recordPreauthId, recordPreauthDecision, caseState.preauthCorrelationId, updateCaseState]);
  const resetCase = useCallback(() => {
    setSeed(null);
    overrideCase(() => null);
  }, [overrideCase]);

  useEffect(() => {
    const first = setTimeout(refreshComms, 0);
    return () => clearTimeout(first);
  }, [refreshComms]);

  const casePulse = useCasePulse(ledgerCaseId);
  usePoll(refreshComms, { active: ledgerCaseId && !casePulse.follows ? ledgerCaseId : null, intervalMs: COMMS_POLL_MS, immediate: false });

  const reloadCaseRecord = caseRecord.reload;
  useOnChange(casePulse.stamp, () => {
    reloadCaseRecord();
    refreshTimeline();
    refreshComms();
    refreshNotes();
  });

  const refreshers = useRef(new Set());
  const onRefresh = useCallback((fn) => {
    refreshers.current.add(fn);
    return () => refreshers.current.delete(fn);
  }, []);
  const [refreshState, setRefreshState] = useState({ busy: false, at: null });
  const refreshAll = async () => {
    setRefreshState((prev) => ({ ...prev, busy: true }));
    await Promise.allSettled([reloadCaseRecord(), refreshTimeline(), refreshComms(), refreshNotes(), ...[...refreshers.current].map((fn) => fn())]);
    setRefreshState({ busy: false, at: Date.now() });
  };

  const markCommRead = useCallback((correlationId) => {
    setCommunications((prev) => prev.map((c) => (c.correlation_id === correlationId ? { ...c, provider_read: true } : c)));
  }, []);

  useEffect(() => {
    const scroller = document.querySelector(".content");
    if (scroller) scroller.scrollTo({ top: 0 });
    else window.scrollTo({ top: 0 });
  }, [currentStepPath]);

  const loadPatient = async () => {
    setLoading(true);
    setPatientError(null);
    let found = false;
    try {
      const response = await api.searchChildren({ child_id: id });
      const children = response?.children || [];
      const child = children.find((c) => c.child_id.toString() === id) || children[0];
      if (child) {
        found = true;
        setPatient(child);
        const prior = child.latest_claim;
        const priorMatchesTarget =
          !!prior && !isNewCase && (resumeCaseId ? String(prior.cashless_case_id) === String(resumeCaseId) : navAppointmentId ? String(prior.appointment_id ?? "") === String(navAppointmentId) : !navAdmissionId || String(prior.admission_id ?? "") === String(navAdmissionId));
        if (priorMatchesTarget) {
          setSeed(prior);
          updateCaseState({
            cashless_case_id: resumeCaseId ?? prior.cashless_case_id ?? caseState.cashless_case_id,
            claim_id: location.state?.claim_id ?? prior.claim_id ?? null,
          });
        }
      }
    } catch (err) {
      const message = err?.message || "The case could not be loaded.";
      if (found) flagIssue("case", message);
      else setPatientError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadPatient, 0);
    return () => clearTimeout(timer);
  }, [id]);

  useEffect(() => {
    const cid = caseState.cashless_case_id;
    if (!cid || loading) return;
    reportCase(cid);
    const params = new URLSearchParams(location.search);
    if (params.get("case") !== String(cid)) {
      params.set("case", String(cid));
      navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true, state: location.state });
    }
  }, [caseState.cashless_case_id, loading, location.pathname, location.search, location.state, navigate, reportCase]);

  const patientName = patient?.name || null;
  const stepLabel = stageInfo(currentStepPath)?.label || null;
  useEffect(() => {
    if (!patientName) return;
    rememberCase({ path: location.pathname, search: location.search, state: location.state ?? null, patientName, stageLabel: stepLabel });
    return touchReturn;
  }, [location.pathname, location.search, location.state, patientName, stepLabel]);

  if (loading) {
    return <LoadingBlock text="Loading the case…" />;
  }

  if (!patient && patientError) {
    return (
      <EmptyState title="The case could not be loaded" description={patientError}>
        <Button onClick={loadPatient} className="mt-4">
          Retry
        </Button>
        <BackButton onClick={() => navigate("/registry")} className="mt-4">
          Patient Registry
        </BackButton>
      </EmptyState>
    );
  }

  if (!patient) {
    return (
      <EmptyState title="Patient not found" description="The patient record you are looking for does not exist.">
        <BackButton onClick={() => navigate("/registry")} className="mt-4">
          Patient Registry
        </BackButton>
      </EmptyState>
    );
  }

  const issues = caseRecord.error ? { ...loadIssues, case: caseRecord.error } : loadIssues;
  const issueKeys = Object.keys(issues);
  const retryIssues = () => {
    refreshTimeline();
    refreshComms();
    caseRecord.reload();
  };

  const effectiveCase = cashlessCase || {};
  const ledgerAmounts = stageAmounts({ moneyLedger: timeline?.money_ledger || null, effectiveCase });
  const approvedAmount = ledgerAmounts.claim || ledgerAmounts.status;
  const payable = timeline?.money_ledger?.reconciliation?.to_collect_from_patient ?? timeline?.money_ledger?.patient_payable?.value;
  const headerMoney = {
    requested: ledgerAmounts.review && { label: ledgerAmounts.review.word === "billed" ? "Billed" : "Requested", value: ledgerAmounts.review.value },
    approved: approvedAmount && { label: approvedAmount.word === "approved" ? "Approved" : "Authorised", value: approvedAmount.value },
    payable,
    estimate: payable != null && timeline?.money_ledger?.patient_payable?.confidence === "estimated",
    hisBill: caseRecord.full?.package_money?.bill ?? null,
    notCovered: caseRecord.full?.package_money?.not_covered ?? null,
  };
  const preauthRef = caseState.preauthRef || effectiveCase.preauth_ref || standingPreauthRef(timeline?.events);
  const preauthDecision = standingDecision(effectiveCase.legs, caseState.preauthDecision || effectiveCase.preauth_status);

  const stages = buildStages({
    caseState,
    effectiveCase,
    preauthRef,
    preauthDecision,
    currentPath: currentStepPath,
    reachedPath: cashlessCase ? landingStage(effectiveCase, { full: caseRecord.full, tasks: [] }) : null,
    moneyLedger: timeline?.money_ledger || null,
    paymentSummary: effectiveCase.payment || null,
  });
  const activeStage = stages.find((s) => s.state === "active") || stageInfo(currentStepPath);
  const caseSettled = stages.some((s) => s.id === "payment" && s.done);
  const caseShut = effectiveCase.status === "closed";
  const caseReplaced = effectiveCase.status === "superseded";
  const caseClosed = caseSettled || caseShut || caseReplaced;
  const closure = caseShut ? effectiveCase.closure || {} : null;

  const reopenCase = async () => {
    setReopen({ busy: true, error: null });
    try {
      await api.reopenCase(ledgerCaseId);
      setReopen({ busy: false, error: null });
      caseRecord.reload();
      refreshTimeline();
    } catch (err) {
      markHandled(err);
      setReopen({ busy: false, error: err?.message || "The case could not be reopened." });
    }
  };

  const downloadPack = async (includeFhir) => {
    if (packBusy) return;
    setPackAsk(null);
    setPackBusy(true);
    try {
      const res = await buildClaimPack({ caseId: ledgerCaseId, record: { ...effectiveCase, preauth: caseRecord.full?.preauth ?? effectiveCase?.preauth, claim: caseRecord.full?.claim ?? effectiveCase?.claim }, patient, facilityName: effectiveCase?.facility_name, includeFhir });
      toast.success(res.skipped ? `Claim pack downloaded. ${res.skipped} file${res.skipped === 1 ? "" : "s"} skipped.` : "Claim pack downloaded");
    } catch (err) {
      markHandled(err);
      toast.error(err?.message || "The claim pack could not be built.");
    } finally {
      setPackBusy(false);
    }
  };

  const stageTools = [];
  if (ledgerCaseId && cashlessCase) stageTools.push({ label: packBusy ? "Building claim pack…" : "Download claim pack", onClick: () => !packBusy && setPackAsk({ fhir: false }) });
  if (ledgerCaseId && cashlessCase && !readOnly && !caseClosed) stageTools.push({ label: "Close case", danger: true, write: true, onClick: () => setCloseOpen(true) });
  const onTimeline = currentStepPath === "timeline";
  const openHistory = () => navigate(`/case/${id}/timeline${location.search}`, { state: location.state });
  const stageBack = onTimeline ? { label: "Back to case", onClick: () => navigate(`/case/${id}/${location.search}`, { state: location.state }) } : null;

  const from = location.state?.from;
  const goBack = () => {
    clearReturn();
    if (from) navigate(from);
    else if (location.key !== "default") navigate(-1);
    else navigate("/work-queue");
  };
  const BACK_LABELS = { "/work-queue": "Work queue", "/dashboard": "Cases", "/communications": "Communications" };
  const backLabel = BACK_LABELS[from] || (from?.startsWith("/registry") ? "Registry" : "Back");

  const conversation = buildConversation({ events: timeline?.events, communications, legs: effectiveCase.legs });
  const waitingForUs = conversation.filter((entry) => entry.open).length;

  const contextValue = {
    patient,
    cashlessCase,
    overrideCase,
    resetCase,
    caseState,
    updateCaseState,
    moneyLedger: timeline?.money_ledger || null,
    timelineEvents: timeline?.events || [],
    timelineTotal: timeline?.total_count ?? null,
    refreshTimeline,
    caseClosed,
    caseShut,
    caseReplaced,
    draftFiles,
    setDraftFiles,
    stageBar: { title: activeStage?.label || "Case", tools: stageTools, back: stageBack, refresh: ledgerCaseId ? { onClick: refreshAll, busy: refreshState.busy, at: refreshState.at } : null },
    onRefresh,
    casePulse,
    communications,
    openQuestions,
    openMessage: setOpenCommId,
    conversation,
    openMessages: () => setMessagesOpen(true),
    refreshComms,
    caseRecord: caseRecord.full,
    reloadCase: caseRecord.reload,
    applyCase: caseRecord.apply,
    caseLoading: caseRecord.loading,
    caseError: caseRecord.error,
  };

  const replyQuestion = replyTo ? { notes: [], description: [replyTo.subject, ...(replyTo.payload || []).map((p) => p?.content_string).filter(Boolean)].filter(Boolean).join("\n"), requestedDocuments: replyTo.task_inputs ? Object.values(replyTo.task_inputs).filter((v) => typeof v === "string") : [] } : {};
  const sendReply = async ({ answer, docs }) =>
    api.respondToCommunication(replyTo.correlation_id, {
      message: answer || undefined,
      documents: (docs || []).map((d) => ({ title: d.attachment?.title || d.name, content_type: d.content_type || d.attachment?.contentType, data: d.attachment?.data })),
    });

  const readmission = effectiveCase?.readmission || null;
  const clock = !caseClosed ? effectiveCase?.turnaround || null : null;
  const expiry = effectiveCase?.policy_expiry || null;
  const clockLate = !!clock?.overdue || (!!clock?.due_at && now > new Date(clock.due_at).getTime());
  const stageWord = clock ? { preauth: "Pre-auth", discharge: "Discharge", claim: "Claim" }[clock.stage] || "Answer" : null;
  const EXPIRY_WORDS = { expired_before_admission: effectiveCase?.visit_type === "opd" ? "Policy ended before the visit" : "Policy ended before admission", ends_during_stay: "Policy ends during the stay", ends_soon: "Policy ends soon" };

  return (
    <div className="cv-root">
      <div className="cv-top">
        <CaseFileHeader
          patient={patient}
          onBack={goBack}
          backLabel={backLabel}
          caseState={caseState}
          effectiveCase={effectiveCase}
          preauthRef={preauthRef}
          money={headerMoney}
          notesCount={notes.length}
          onOpenNotes={ledgerCaseId ? () => setNotesOpen(true) : null}
          messagesCount={conversation.length}
          questionsCount={waitingForUs}
          onOpenMessages={ledgerCaseId ? () => setMessagesOpen(true) : null}
          statusPill={
            <>
              {caseShut ? <span className="cv-chip is-todo">Closed · read-only</span> : caseReplaced ? <span className="cv-chip is-todo">Replaced · read-only</span> : caseSettled ? <span className="cv-chip is-todo">Settled · read-only</span> : readOnly ? <span className="cv-chip is-todo">View only</span> : null}
              {clock && (
                <span className={`cv-chip ${clockLate ? "is-bad" : "is-info"}`} title={`Sent ${formatDate(clock.sent_at)} ${formatTime(clock.sent_at)}. The payer's time limit is ${clock.limit_minutes >= 60 ? `${clock.limit_minutes / 60} h` : `${clock.limit_minutes} min`}.`}>
                  {clockLate ? `${stageWord} answer late by ${formatDuration((now - new Date(clock.due_at)) / 60000)}` : `${stageWord} answer due by ${formatTime(clock.due_at)}`}
                </span>
              )}
              {effectiveCase?.newborn && (
                <span className="cv-chip is-info" title="Sent on the parent's card. The parent is the patient and the baby is linked to them.">
                  Newborn · on parent's card
                </span>
              )}
              {expiry && (
                <span className={`cv-chip ${expiry.state === "expired_before_admission" ? "is-bad" : "is-warn"}`} title={`The policy ends on ${formatDate(expiry.ends_on)}.`}>
                  {EXPIRY_WORDS[expiry.state] || "Policy ending"} · {formatDate(expiry.ends_on)}
                </span>
              )}
              {readmission && (
                <span className="cv-chip is-info" title={`Discharged on ${formatDate(readmission.discharged_on)} under ${formatCaseRef(readmission.previous_case_id)}${readmission.previous_admission_no ? ` (${readmission.previous_admission_no})` : ""}${readmission.previous_claim ? `, claim ${readmission.previous_claim}` : ""}. Shown for the desk only; nothing about it goes to the payer.`}>
                  Readmission · {readmission.days_since_discharge === 0 ? "same day as" : `${readmission.days_since_discharge} ${readmission.days_since_discharge === 1 ? "day" : "days"} after`} {formatCaseRef(readmission.previous_case_id)}
                </span>
              )}
            </>
          }
        />
        <CaseStepper stages={stages} onNavigate={(path) => navigate(`/case/${id}/${path}`)} trailing={
            !onTimeline ? (
              <button type="button" className="cv-btn cv-chain-history" onClick={openHistory}>
                <History size={14} aria-hidden="true" /> History
              </button>
            ) : null
          }
        />
      </div>

      <div className="cv-page">
        {issueKeys.length > 0 && (
          <div className="cv-notice is-warn">
            <div className="cv-notice-body">
              Couldn't refresh {issueKeys.map((k) => ISSUE_LABELS[k] || k).join(", ")}.
              <TechnicalDetails summary="What went wrong" ids={issueKeys.map((k) => ({ label: ISSUE_LABELS[k] || k, value: issues[k] }))} />
            </div>
            <div className="cv-notice-actions">
              <button type="button" className="cv-btn" onClick={retryIssues}>
                Retry
              </button>
            </div>
          </div>
        )}

        {caseReplaced && (
          <div className="cv-notice is-info">
            <div className="cv-notice-body">
              Replaced by {effectiveCase.superseded_by ? formatCaseRef(effectiveCase.superseded_by) : "a newer case"}. Only its pre-auth can be withdrawn here.
            </div>
            {effectiveCase.superseded_by && (
              <div className="cv-notice-actions">
                <button type="button" className="cv-btn" onClick={() => navigate(`/case/${id}/?case=${effectiveCase.superseded_by}`)}>
                  Open {formatCaseRef(effectiveCase.superseded_by)}
                </button>
              </div>
            )}
          </div>
        )}

        {caseShut && (
          <div className="cv-notice is-info">
            <div className="cv-notice-body">
              This case was closed{closure.closed_at ? ` on ${formatDate(closure.closed_at)}` : ""}
              {closure.closed_by_name ? ` by ${closure.closed_by_name}` : ""}
              {closure.reason_label ? `: ${closure.reason_label}` : ""}
              {closure.note ? ` · ${closure.note}` : ""}
              {reopen.error && <div className="cv-notice-sub">{reopen.error}</div>}
            </div>
            {!readOnly && (
              <div className="cv-notice-actions">
                <button type="button" className="cv-btn" disabled={reopen.busy} onClick={reopenCase}>
                  {reopen.busy ? "Reopening…" : "Reopen case"}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="cv-desk">
        <div className="cv-stage-body">
          <AnimatePresence mode="wait">
            <m.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
              <ErrorBoundary key={currentStepPath}>
                <Routes location={location}>
                  <Route path="/" element={caseRecord.loading ? <LoadingBlock compact text="Opening the case…" /> : <Navigate to={landingStage(effectiveCase, { full: caseRecord.full })} replace state={location.state} />} />
                  <Route path="payer" element={<PayerPolicy ctx={contextValue} />} />
                  <Route path="discover" element={<DiscoverRedirect />} />
                  <Route path="prep" element={<EligibilityPrep ctx={contextValue} />} />
                  <Route path="review" element={<PreauthDraft ctx={contextValue} />} />
                  <Route path="status" element={<PreauthStatus ctx={contextValue} />} />
                  <Route path="enhancement" element={<PreauthEnhancement ctx={contextValue} />} />
                  <Route path="claim" element={<ClaimsScreen ctx={contextValue} />} />
                  <Route path="reprocess" element={<ReprocessScreen ctx={contextValue} />} />
                  <Route path="payment" element={<PaymentReconciliation ctx={contextValue} />} />
                  <Route path="timeline" element={<CaseTimeline ctx={contextValue} />} />
                </Routes>
              </ErrorBoundary>
            </m.div>
          </AnimatePresence>
        </div>
        </div>
      </div>

      <ConfirmModal
        open={!!packAsk}
        title="Download claim pack"
        subtitle="Save a PDF: summary, timeline, values sent, payer answers, files."
        confirmLabel="Download"
        onCancel={() => setPackAsk(null)}
        onConfirm={() => downloadPack(!!packAsk?.fhir)}
      >
        <label className="pack-fhir">
          <input type="checkbox" checked={!!packAsk?.fhir} onChange={(e) => setPackAsk({ fhir: e.target.checked })} />
          Include the FHIR bundles
        </label>
        <p className="pack-note">Adds raw requests and payer answers. PDF gets much longer.</p>
      </ConfirmModal>

      <CloseCaseModal
        open={closeOpen}
        caseId={ledgerCaseId}
        blocker={effectiveCase.close_blocker || null}
        onClose={() => setCloseOpen(false)}
        onClosed={() => {
          setCloseOpen(false);
          caseRecord.reload();
          refreshTimeline();
        }}
      />

      <CaseMessagesDrawer
        open={messagesOpen}
        onClose={() => setMessagesOpen(false)}
        conversation={conversation}
        caseId={ledgerCaseId}
        payerName={payerLabel(effectiveCase.payer_id, effectiveCase.payer_name)}
        locked={caseClosed}
        loadErrors={[issues.timeline, issues.comms]}
        onAnswer={({ route, openAction }) => {
          setMessagesOpen(false);
          navigate(`/case/${id}/${route}${location.search}`, { state: { ...location.state, openAction } });
        }}
        onOpenMessage={(id) => {
          setMessagesOpen(false);
          setOpenCommId(id);
        }}
      />

      <CaseNotesDrawer
        open={notesOpen}
        onClose={() => setNotesOpen(false)}
        cashlessCaseId={ledgerCaseId}
        notes={notes}
        loaded={notesLoaded}
        loadError={notesError}
        onChanged={async () => {
          await refreshNotes();
          refreshTimeline();
        }}
      />

      <CommunicationDetailDrawer
        correlationId={openCommId}
        open={!!openCommId}
        onClose={() => {
          setOpenCommId(null);
          refreshComms();
        }}
        onRead={markCommRead}
        showOpenCase={false}
      />

      <AnswerPayerQuery
        open={!!replyTo}
        onClose={() => setReplyTo(null)}
        title="Reply to the payer"
        question={replyQuestion}
        send={sendReply}
        onSent={refreshComms}
        successMessage="Reply sent to the payer"
        answerLabel="Your reply"
        sendLabel="Send reply"
      />
    </div>
  );
}
