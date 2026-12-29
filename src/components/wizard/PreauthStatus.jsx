import { everyLine } from "../eligibility/packageChoice";
import { useEffect, useState } from "react";
import { WithHisRecord } from "../eligibility/HisRecord";
import { useNavigate, useLocation } from "react-router-dom";
import { ArrowRight, RefreshCw, PlusCircle, X, Wifi, Send, MessageSquare } from "lucide-react";
import { NextStep, Tip } from "../ui/Common";
import { formatCaseRef, formatDate, formatDateTime, formatDuration, formatMoney, humanize, plainName } from "../../lib/format.js";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { preauthReopened } from "../case/frame/caseStages";
import { usePreauthDecision } from "../../hooks/workflow/usePreauthDecision";
import { useCasePane } from "../case/step/useCasePane";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import AdjudicationTable from "../case/step/AdjudicationTable";
import PayerWords from "../case/step/PayerWords";
import TechnicalDetails from "../case/step/TechnicalDetails";
import { LapsedScan } from "../case/policy/BiometricCard";
import AnswerPayerQuery from "../case/asks/AnswerPayerQuery";
import { queriedLines } from "../../domain/queryResponse";
import { earlierQueriesText, payerQueries } from "../../domain/conversation";
import { lastCancelRefusal } from "../../domain/cancelRefusal";
import ResubmitPreauthDrawer from "../case/preauth/ResubmitPreauthDrawer";
import CancelPreauthModal from "../case/preauth/CancelPreauthModal";
import GiveUpPreauth from "../case/preauth/GiveUpPreauth";
import ApprovalDetails from "../case/preauth/ApprovalDetails";
import SentFiles from "../case/asks/SentFiles";
import PayrErrorList from "../ui/PayrErrorList";
import { extractPayrCode } from "../../api/payrErrors";
import SendMessageDrawer, { OUTBOUND_COMMUNICATIONS_ENABLED } from "../communications/SendMessageDrawer";
import { questionWhileWaiting } from "../case/step/payerQuestion";
import { wholeTotals } from "../case/step/verdict";
import { buildApprovalChecklist, firstApprovalItem } from "../case/preauth/approvalChecklist";

const SOFT_WARNING_MS = 120_000;
const GATEWAY_RECOVERY_MS = 300_000;
const READ_ONLY_NOTICE = "Claim sent. The pre-auth is read only now.";

const minutes = (ms) => Math.max(1, Math.round((ms || 0) / 60000));

const netAmountOf = (claimItem, adj) => {
  if (claimItem?.net_amount != null) return claimItem.net_amount;
  const unit = claimItem?.unit_price ?? claimItem?.amount;
  if (unit != null) return (claimItem?.quantity ?? 1) * unit;
  return adj?.submitted?.value ?? null;
};

export default function PreauthStatus({ ctx }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { caseState, cashlessCase, communications, caseClosed } = ctx;
  const { claim_id, cashless_case_id } = caseState;
  const lock = useCaseLock(ctx, "status");
  const p = usePreauthDecision(ctx);
  const pane = useCasePane();
  const [queryOpen, setQueryOpen] = useState(false);
  const [resubmitOpen, setResubmitOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [dismissedKey, setDismissedKey] = useState(null);
  const autoActionDismissed = dismissedKey === location.key;
  const setAutoActionDismissed = () => setDismissedKey(location.key);

  const data = p.data;
  const view = p.view;
  const decision = view.decision;
  const isFailed = view.phase === "failed";
  const isNotFound = view.phase === "not_found";
  const isComplete = view.phase === "decided";
  const isApproved = decision === "APPROVED";
  const isPartial = decision === "PARTIALLY_APPROVED";
  const isQueried = decision === "QUERIED";
  const isRejected = decision === "REJECTED";
  const isCancelled = decision === "CANCELLED";
  const reopened = isCancelled && !caseClosed && preauthReopened(cashlessCase);
  const isUnknown = isComplete && (!decision || decision === "UNKNOWN");
  const ambiguous = isComplete && !isUnknown && p.ambiguous;
  const purposeCancel = data?.purpose === "cancel";

  const noMore = ctx.caseRecord?.enhancement_blocked || null;
  const noMoreText = noMore ? `${noMore.codes.join(", ")} allows no enhancement. Claim within the approved amount.` : null;
  const dayCare = everyLine(ctx.caseRecord?.treatment, "day_care");
  const cyclic = everyLine(ctx.caseRecord?.treatment, "cyclic");
  const claimStep = cyclic ? "Scan the patient at every session. Send the claim after the last one." : dayCare ? "Day care. Send the claim after the same-day discharge." : null;
  const autoAction = location.state?.openAction;
  useEffect(() => {
    if (autoAction === "resubmit_enhancement" && !noMore && (isApproved || isPartial)) navigate("../enhancement", { replace: true });
  }, [autoAction, isApproved, isPartial, noMore, navigate]);
  const answerLost = isFailed && cashlessCase?.legs?.preauth === "queried" && p.canAnswer;
  const autoQuery = !autoActionDismissed && autoAction === "respond_preauth_query" && (isQueried || answerLost) && p.canAnswer;
  const autoResubmit = !autoActionDismissed && autoAction === "resubmit_preauth" && (isRejected || isQueried) && p.canAnswer;

  const totals = wholeTotals(data?.totals, data?.items, ctx.caseRecord?.package_money);
  const approvedValue = totals.benefit?.value ?? totals.eligible?.value ?? null;
  const requestedValue = totals.submitted?.value ?? null;
  const adjItems = data?.items || [];
  const deductibleTotal = adjItems.reduce((sum, it) => sum + (Number(it.adjudication?.deductible?.value) || 0), 0);
  const notEligible = requestedValue != null && totals.eligible?.value != null ? requestedValue - totals.eligible.value : null;
  const statement = [
    { label: "Requested", value: requestedValue },
    notEligible > 0 && { label: "Disallowed", value: -notEligible, note: adjItems.map((it) => it.adjudication?.eligible?.reason).filter(Boolean).join(", ") },
    totals.copay?.value > 0 && { label: "Co-payment", value: -totals.copay.value, note: totals.copay.reason },
    deductibleTotal > 0 && { label: "Deductible", value: -deductibleTotal },
    { label: "Approved", value: approvedValue, total: true },
  ].filter(Boolean);

  const named = data?.claim_items || [];
  const names = {};
  adjItems.forEach((item, i) => {
    const claimItem = named.find((c) => c.sequence === item.sequence) || named[i] || null;
    if (claimItem) names[item.sequence ?? i + 1] = claimItem.service_name || claimItem.name || claimItem.description;
  });
  const lines = adjItems.map((item, i) => {
    const claimItem = named.find((c) => c.sequence === item.sequence) || named[i] || null;
    const adj = item.adjudication || {};
    return {
      ...item,
      service_name: names[item.sequence ?? i + 1],
      service_code: claimItem?.service_code || claimItem?.code || null,
      quantity: claimItem?.quantity ?? item.quantity,
      adjudication: { ...adj, submitted: adj.submitted ?? (netAmountOf(claimItem, adj) != null ? { value: netAmountOf(claimItem, adj) } : undefined) },
    };
  });

  const pendingTasks = data?.pending_tasks ?? [];
  const queryTask = pendingTasks.find((t) => t.task_type === "respond_preauth_query") || null;
  const relatedComms = (communications || []).filter((c) => !c.provider_read || c.pending_tasks?.length);
  const failureErrors = data?.errors || [];
  const failureText = [view.message, ...failureErrors.map((e) => `${e.code || ""} ${e.message || ""}`)].join(" ");
  const givenUp = isFailed && failureErrors.some((e) => e.code === "NO_ANSWER");
  const refusedByPayer = isFailed && !givenUp && (extractPayrCode(failureText) || "").startsWith("PAYR");
  const failedLabel = givenUp ? "Given up" : refusedByPayer ? "Refused by the payer" : "Not delivered";

  const showSoftWarning = p.waiting && p.elapsedMs > SOFT_WARNING_MS;
  const showGatewayRecovery = p.waiting && p.elapsedMs > GATEWAY_RECOVERY_MS;

  const approvedBefore = (["APPROVED", "PARTIALLY_APPROVED"].includes(String(cashlessCase?.preauth_status || "").toUpperCase()) || ["approved", "partial"].includes(cashlessCase?.legs?.preauth)) && !caseClosed && !p.claimWithPayer;
  const enhancementLocked = approvedBefore && (!!noMore || /previous(ly)? approved package/i.test(failureText));
  const guide = isFailed
    ? givenUp
      ? { tone: "bad", title: "This pre-auth was given up", steps: ["The payer never answered it.", "The payer may still have it. Cancel it from More, or resend from the draft."] }
      : refusedByPayer
        ? { tone: "bad", title: "The payer refused this pre-auth", steps: ["Read the payer's reason in the Delivery pane.", enhancementLocked ? "The payer allows no enhancement on the approved packages. Do not resend. Continue to the claim." : approvedBefore ? "Change the packages in the enhancement and resend." : "Fix it in the draft and resend."] }
        : { tone: "bad", title: "The payer never received this pre-auth", steps: ["Read the reason in the Delivery pane.", "Fix it in the draft and resend."] }
    : isNotFound
      ? { tone: "warn", title: "The payer's system has no record of this request yet", text: "Refresh later. Still stuck? Call the payer." }
      : !isComplete
        ? { tone: "info", title: purposeCancel ? "The payer is processing the cancellation" : "The payer is deciding", text: "Private payers answer within 1 hour. It will show in the Work Queue." }
        : isUnknown
          ? { tone: "warn", title: "The payer's answer isn't clear", steps: ["Press Refresh.", "Still unclear? Call the payer."] }
          : isApproved
            ? { tone: "ok", title: "Approved: go ahead with treatment", steps: ["Treat within the approved amount.", "Costing more? Ask for an enhancement.", "When the patient is discharged, continue to Claim."] }
            : isPartial
              ? { tone: "warn", title: "Approved for less than you asked", steps: ["See Amounts for what the payer cut and why.", "Tell the patient they may have to pay the difference.", ...(noMore ? [] : ["Need more? Ask for an enhancement."])] }
              : isQueried
                ? { tone: "warn", title: "The payer has a question", steps: ["Read the payer's note to see what it needs.", "Answer the query with what it asks for.", "The decision waits until you answer, so reply quickly."] }
                : isRejected
                  ? { tone: "bad", title: "Rejected", steps: ["Read the payer's reason under Payer notes.", "Fixable? Correct it and resubmit.", "If not, the patient can pay cash."] }
                  : isCancelled
                    ? { tone: "info", title: "Cancelled", text: reopened ? "Withdrawn. Edit it and send it again, or close the case." : "Withdrawn. Start a new case on readmission." }
                    : { tone: "warn", title: "Cancellation refused", text: "Cancellation refused. The pre-auth stands." };

  const asked = p.waiting ? questionWhileWaiting({ communications, sentAt: data?.submitted_at, elapsedMs: p.elapsedMs, openMessage: ctx.openMessage }) : null;
  const chipTone = asked?.chip ? asked.chip[1] : isFailed ? "bad" : isNotFound ? "warn" : !isComplete ? "info" : isUnknown || ambiguous ? "warn" : view.tone === "wait" ? "info" : view.tone;
  const chipLabel = asked?.chip ? asked.chip[0] : isFailed ? failedLabel : isNotFound ? "No record" : !isComplete ? (purposeCancel ? "Awaiting cancellation" : "Waiting for the payer") : isUnknown ? "Unclear answer" : ambiguous ? `${view.word}, verify` : view.word;

  const primary = ctx.caseReplaced
    ? null
    : answerLost
    ? { label: "Answer the query again", icon: Send, onClick: () => setQueryOpen(true) }
    : isFailed
    ? enhancementLocked
      ? { label: "Continue to claim", icon: ArrowRight, write: false, onClick: () => navigate("../claim", { state: { claim_id: data?.claim_id || caseState.claim_id } }) }
      : approvedBefore
      ? { label: "Edit the enhancement", icon: PlusCircle, write: false, onClick: () => navigate("../enhancement") }
      : { label: "Back to pre-auth draft", write: false, onClick: () => navigate("../review") }
    : !isComplete
      ? null
      : isApproved || isPartial
        ? { label: "Continue to claim", icon: ArrowRight, write: false, onClick: () => navigate("../claim", { state: { claim_id: data?.claim_id || caseState.claim_id } }) }
        : isQueried && p.canAnswer
          ? { label: "Answer the query", icon: Send, onClick: () => setQueryOpen(true) }
          : isRejected && p.canAnswer
            ? { label: "Resubmit the pre-auth", icon: Send, onClick: () => setResubmitOpen(true) }
            : reopened
              ? { label: "Edit and send again", icon: ArrowRight, write: false, onClick: () => navigate("../review") }
              : null;
  const shownPrimary = primary || asked?.primary || null;

  const secondary = [
    (isNotFound || showGatewayRecovery || isUnknown) && p.canEnquire && !p.enquiryId && { label: p.askGateway.busy ? "Asking…" : "Ask NHCX where it stands", icon: Wifi, busy: p.askGateway.busy, onClick: p.askGateway.run },
    isComplete && (isApproved || isPartial) && !caseClosed && !p.claimWithPayer && !noMore && { label: "Ask for an enhancement", icon: PlusCircle, write: false, onClick: () => navigate("../enhancement") },
  ];
  const more = [
    isComplete && isQueried && p.canAnswer && { label: "Resubmit the pre-auth", onClick: () => setResubmitOpen(true) },
    isComplete && (isQueried || isRejected || isPartial) && OUTBOUND_COMMUNICATIONS_ENABLED && { label: "Message the payer", icon: MessageSquare, onClick: () => setMessageOpen(true) },
    p.resolvedCaseId && (isComplete || isFailed) && !caseClosed && { label: p.recheck.busy ? "Re-checking eligibility…" : "Re-check eligibility", icon: RefreshCw, busy: p.recheck.busy, onClick: p.recheck.run },
    p.canCancel && { label: "Cancel the pre-auth", icon: X, danger: true, onClick: () => setCancelOpen(true) },
  ];

  const pastQueries = earlierQueriesText(payerQueries(ctx.conversation || [], "preauth"));
  const refusal = lastCancelRefusal(ctx.timelineEvents);
  const cancelNote = (p.cancelRefused || ctx.caseRecord?.cancel_refused) && {
    tone: "bad",
    text: [
      `The payer refused the cancellation${refusal?.at ? ` on ${formatDateTime(refusal.at)}` : ""}.`,
      refusal?.reason && `Payer's reason: ${refusal.reason.replace(/\.$/, "")}${refusal.code ? ` (${refusal.code})` : ""}.`,
      p.waiting ? "The payer has not answered our last request yet. Cancel again after it answers." : !givenUp && "The pre-auth stands.",
    ].filter(Boolean).join(" "),
    action: refusal ? { label: "Open History", onClick: () => navigate({ pathname: "../timeline", search: location.search }) } : undefined,
  };
  const bill = cashlessCase?.running_bill || null;
  const billOver = bill?.over_approved_by > 0 && (isApproved || isPartial) && !caseClosed && !p.claimWithPayer;
  const notes = [
    billOver && {
      tone: "warn",
      text: `Bill ${formatMoney(bill.value)} is ${formatMoney(bill.over_approved_by)} over approval. ${noMoreText || "Ask for an enhancement."}`,
      action: lock.viewOnly || noMore ? undefined : { label: "Ask for an enhancement", onClick: () => navigate("../enhancement") },
    },
    pastQueries && { tone: "info", text: pastQueries, action: { label: "Open Messages", onClick: ctx.openMessages } },
    noMore && !billOver && (isApproved || isPartial) && !caseClosed && !p.claimWithPayer && { tone: "info", text: noMoreText },
    claimStep && isComplete && (isApproved || isPartial) && !caseClosed && !p.claimWithPayer && { tone: "info", text: claimStep },
    !billOver && bill?.approved > 0 && (isApproved || isPartial) && { tone: "info", text: `Bill so far ${formatMoney(bill.value)} of ${formatMoney(bill.approved)} approved.` },
    isFailed && { tone: givenUp ? "warn" : "bad", text: givenUp ? (p.canCancel ? "No answer from the payer. Resend it, or cancel it from More." : "No answer from the payer. Resend when ready.") : `${refusedByPayer ? "The payer refused the pre-auth." : "The pre-auth could not be delivered to the payer."} ${view.message || ""}`.trim() },
    cancelNote,
    p.claimWithPayer && { tone: "info", text: READ_ONLY_NOTICE },
    lock.viewOnly && { tone: "info", text: lock.reason },
    ambiguous && { tone: "warn", text: "Confirm this decision with the payer." },
    p.askGateway.error && { tone: "warn", text: p.askGateway.error },
    p.recheck.error && { tone: "warn", text: p.recheck.error },
    p.cancel.error && !cancelOpen && { tone: "bad", text: p.cancel.error },
    p.pollError && { tone: "warn", text: `Check failed, retrying: ${p.pollError}` },
    ...(isApproved || isPartial ? [] : location.state?.preauthWarnings || caseState.draftWarnings || []).map((w) => ({ tone: "warn", text: w })),
    !isFailed && (p.canAnswer || !(isQueried || isRejected)) && (guide.tone === "warn" || guide.tone === "bad") && { tone: guide.tone === "bad" ? "warn" : guide.tone, text: guide.steps?.join(" ") || [guide.title, guide.text].filter(Boolean).join(". ") },
  ];
  const guideTip = guide.tone === "ok" || guide.tone === "info" ? guide.steps?.join(" ") || guide.text : null;
  const waitingTips = !isComplete && !isFailed && !isNotFound && !!data
    ? ["This page updates itself.", "No answer in a day? Check Communications."]
    : [];
  const tips = [
    guideTip,
    ...waitingTips,
    (isApproved || isPartial) && !noMore && "Need more money later? Send an enhancement.",
    (isApproved || isPartial) && "At discharge, go to Claim.",
    isQueried && "Answer fast. The payer waits on you.",
    isRejected && "Often an off-plan package or missing document.",
    isFailed && "Refused before review. Read the code, fix, resend.",
  ].filter(Boolean);

  const clinicalCount = (data?.diagnoses?.length || 0) + (data?.procedures?.length || 0);
  const over = lock.settled || caseClosed || isCancelled || p.claimWithPayer;
  const hasApproval = isComplete && (isApproved || isPartial);
  const groups = buildApprovalChecklist({
    over,
    failed: isFailed,
    failedFact: failedLabel,
    notFound: isNotFound,
    complete: isComplete,
    approved: approvedValue,
    lines: adjItems,
    notes: data?.process_notes?.length || 0,
    readNotes: isQueried || isRejected,
    clinical: clinicalCount,
    details: hasApproval,
    enquiry: p.enquiryId ? (p.enquiry?.status === "failed" ? "failed" : p.enquiry?.status === "complete" ? "answered" : "waiting") : null,
    errors: givenUp ? 0 : data?.errors?.length || 0,
  });
  const open = pane.picked && groups.some((g) => g.rows.some((r) => r.id === pane.picked)) ? pane.picked : firstApprovalItem(groups, isQueried || isRejected);

  const summary = isComplete && (isApproved || isPartial) && approvedValue != null ? (
    <>
      <strong>{formatMoney(approvedValue)}</strong>
      {requestedValue != null ? ` of ${formatMoney(requestedValue)} requested` : " approved"}
    </>
  ) : p.waiting && data ? (
    asked?.summary || `Sent ${data.submitted_at ? formatDateTime(data.submitted_at) : "just now"} · waiting ${formatDuration(minutes(p.elapsedMs))}`
  ) : null;

  const unread = p.unread || (!p.correlationId && !!ctx.caseLoading && !ctx.caseRecord);

  if (!p.correlationId && !unread) {
    return (
      <CaseStep ctx={ctx} verdict={<Verdict ctx={ctx} chip="Not sent" chipTone="todo" summary="No pre-auth has been sent for this case." />} checklist={[]} open="none" onOpen={() => {}}>
        <Pane id="none">
          <NextStep
            tone="info"
            title="No pre-auth found for this case"
            actions={
              <>
                <button type="button" className="cv-btn is-primary" onClick={() => navigate("../review")}>
                  Open the pre-auth draft
                </button>
              </>
            }
          >
            No answer yet. Send one from the draft if needed.
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  return (
    <>
      <CaseStep
        ctx={ctx}
        verdict={unread ? <Verdict ctx={ctx} chip="Checking" chipTone="info" /> : (
          <Verdict ctx={ctx} chip={chipLabel} chipTone={chipTone} summary={summary} notes={notes} primary={shownPrimary} secondary={secondary} more={more}>
            {tips.map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
          </Verdict>
        )}
        checklist={groups}
        open={open}
        onOpen={pane.openItem} moves={pane.moves}
        checklistLabel="Approval checklist"
        openFirst={hasApproval}
        loading={unread}
        loadingText="Reading the payer's answer…"
        paneRef={pane.paneRef}
      >
        <Pane id="record">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">No answer on record</h2>
            </div>
            <div className="cv-card-intro">Not registered with the payer yet. Usually takes minutes.</div>
            <div className="cv-card-body">
              <TechnicalDetails ids={[{ label: "Request id", value: p.correlationId }]} />
            </div>
          </section>
        </Pane>
        <Pane id="delivery">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">{failedLabel}</h2>
            </div>
            <div className="cv-card-body">
              <div className="cv-kv"><span>Reason</span><span>{view.message || "No reason given"}</span></div>
              {!givenUp && data?.errors?.length > 0 && <div className="cv-sub-note-top"><PayrErrorList errors={data.errors} /></div>}
              <TechnicalDetails ids={[{ label: "Request id", value: p.correlationId }]} bundle={p.resolvedCaseId ? { cashlessCaseId: p.resolvedCaseId, transactionType: "preauth", correlationId: p.correlationId } : null} />
            </div>
          </section>
        </Pane>
        <Pane id="waiting">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">{p.cachedDecision ? "Loading the payer's answer" : "Waiting for the payer"}</h2>
            </div>
            <div className="cv-card-body">
              <div className="cv-kv"><span>Sent</span><span>{data?.submitted_at ? formatDateTime(data.submitted_at) : "—"}</span></div>
              <div className="cv-kv"><span>Waiting for</span><span>{formatDuration(minutes(p.elapsedMs))}</span></div>
              <div className="cv-kv"><span>Last checked</span><span>{p.lastCheckedAt ? formatDateTime(new Date(p.lastCheckedAt)) : "—"}</span></div>
              {showSoftWarning && (
                <div className="cv-notice is-info cv-sub-note-top">
                  <div className="cv-notice-body">Answers can take hours. It will show in the Work Queue.</div>
                </div>
              )}
              {!caseClosed && p.resolvedCaseId && cashlessCase?.next_actions?.includes("give_up_preauth") && (
                <GiveUpPreauth caseId={p.resolvedCaseId} onDone={async () => { await p.recover?.(); p.refresh?.(); }} />
              )}
              <TechnicalDetails ids={[{ label: "Request id", value: p.correlationId }]} bundle={p.resolvedCaseId ? { cashlessCaseId: p.resolvedCaseId, transactionType: "preauth", correlationId: p.correlationId } : null} />
            </div>
          </section>
        </Pane>
        <Pane id="details">
          {hasApproval && (
            <>
              <ApprovalDetails data={data} lines={lines} treatment={ctx.caseRecord?.treatment} stay={ctx.caseRecord?.stay} scheme={!!cashlessCase?.release_once} />
              <SentFiles caseId={p.resolvedCaseId} stage="preauth" sayNone />
            </>
          )}
        </Pane>
        <Pane id="amounts">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Amounts</h2>
              <span className="cv-card-meta">Asked, cut and approved.</span>
            </div>
            <div className="cv-card-body">
              {statement.map((r) => (
                <div key={r.label} className={`cv-kv${r.total ? " is-total" : ""}`}>
                  <span>
                    {r.label}
                    {r.note && <span className="cv-card-meta"> · {r.note}</span>}
                  </span>
                  <span className="money">{r.value == null ? "—" : r.value < 0 ? `− ${formatMoney(-r.value)}` : formatMoney(r.value)}</span>
                </div>
              ))}
            </div>
          </section>
        </Pane>
        <Pane id="lines">
          <WithHisRecord visit={ctx.caseRecord?.visit}>
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Line by line</h2>
              <span className="cv-card-meta">The payer's answer for each line of the request.</span>
            </div>
            <div className="cv-in-card cv-sub-note-top">
              <AdjudicationTable items={lines} totals={totals} names={names} />
            </div>
          </section>
          </WithHisRecord>
        </Pane>
        <Pane id="notes">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Payer's notes</h2>
              <span className="cv-card-meta">The payer's own words.</span>
            </div>
            <div className="cv-card-body">
              <PayerWords notes={data?.process_notes} />
            </div>
          </section>
        </Pane>
        <Pane id="clinical">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Clinical basis</h2>
            </div>
            <div className="cv-card-body">
              {(data?.diagnoses || []).map((d, i) => (
                <div key={`d-${i}`} className="cv-kv">
                  <span>{i === 0 ? "Diagnoses" : ""}</span>
                  <span>
                    {d.name}
                    {d.primary ? " (principal)" : ""} <span className="cv-mono cv-card-meta">{d.code}</span>
                  </span>
                </div>
              ))}
              {(data?.procedures || []).map((pr, i) => (
                <div key={`p-${i}`} className="cv-kv">
                  <span>{i === 0 ? "Procedures" : ""}</span>
                  <span>
                    {plainName(pr.name)}
                    {pr.date ? ` · ${formatDate(pr.date)}` : ""} <span className="cv-mono cv-card-meta">{pr.code}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </Pane>
        <Pane id="enquiry">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Status enquiry</h2>
            </div>
            <div className="cv-card-body">
              {p.enquiry?.status === "failed" && (
                <div className="cv-notice is-bad cv-drawer-note">
                  <div className="cv-notice-body">The payer refused the enquiry. {p.enquiry.error_message || p.enquiry.errors?.[0]?.message || ""}</div>
                </div>
              )}
              {p.enquiryError && (
                <div className="cv-notice is-warn cv-drawer-note">
                  <div className="cv-notice-body">The payer's answer to the enquiry could not be checked, and this page keeps trying: {p.enquiryError}</div>
                </div>
              )}
              <div className="cv-kv"><span>Asked</span><span>{caseState.statusEnquiry?.asked_at ? formatDateTime(caseState.statusEnquiry.asked_at) : "—"}</span></div>
              <div className="cv-kv"><span>Payer's answer</span><span>{p.enquiry?.answer ? humanize(p.enquiry.answer) : ENQUIRY_WAIT(p.enquiry)}</span></div>
              <div className="cv-kv"><span>Detail</span><span>{p.enquiry?.detail || "—"}</span></div>
              <div className="cv-kv"><span>Answered</span><span>{p.enquiry?.answered_at ? formatDateTime(p.enquiry.answered_at) : "—"}</span></div>
              <TechnicalDetails ids={[{ label: "Enquiry id", value: p.enquiryId }]} />
            </div>
          </section>
        </Pane>
        <Pane id="errors">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Errors from the payer</h2>
            </div>
            <div className="cv-card-body">
              <PayrErrorList errors={data?.errors || []} />
            </div>
          </section>
        </Pane>
        <Pane id="response">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Payer response</h2>
              <span className="cv-card-meta">Raw message, for IT.</span>
            </div>
            <div className="cv-card-body">
              <div className="cv-kv"><span>Decision</span><span>{decision ? humanize(decision) : "—"}</span></div>
              <div className="cv-kv"><span>Pre-auth reference</span><span className="cv-mono">{data?.preauth_ref || "—"}</span></div>
              <TechnicalDetails
                summary="Raw payer signal"
                ids={[
                  { label: "Raw outcome", value: p.provenance?.raw_outcome ?? data?.outcome },
                  { label: "Reason codes", value: p.provenance?.reason_codes?.join(", ") },
                  { label: "Classified by", value: p.provenance?.classified_by },
                  { label: "NHCX workflow", value: p.provenance?.nhcx_workflow_id != null ? String(p.provenance.nhcx_workflow_id) : null },
                  { label: "Request id", value: p.correlationId },
                ]}
                bundle={p.resolvedCaseId ? { cashlessCaseId: p.resolvedCaseId, transactionType: "preauth", correlationId: p.correlationId } : null}
              />
            </div>
          </section>
        </Pane>
      </CaseStep>

      <AnswerPayerQuery
        open={queryOpen || autoQuery}
        onClose={() => {
          setQueryOpen(false);
          setAutoActionDismissed();
        }}
        title="Answer the payer's query"
        question={{
          notes: data?.process_notes,
          description: queryTask?.description,
          requestedDocuments: queryTask?.required_documents,
          communications: relatedComms,
          lines: queriedLines(lines).map((line) => ({
            code: line.service_code,
            name: line.service_name,
            asked: line.adjudication?.reason?.text || line.adjudication?.reason?.raw,
            documents: (data?.asked_documents || []).filter((doc) => doc.for_code === line.service_code),
          })),
        }}
        send={p.answerQuery}
        successMessage="Answer sent to the payer"
      >
        {cashlessCase?.release_once && (queryOpen || autoQuery) && <LapsedScan caseId={cashless_case_id} stage="Preauth" />}
      </AnswerPayerQuery>

      <ResubmitPreauthDrawer
        open={resubmitOpen || autoResubmit}
        onClose={() => {
          setResubmitOpen(false);
          setAutoActionDismissed();
        }}
        ctx={ctx}
        preauthRef={data?.preauth_ref}
        notes={data?.process_notes}
        onSent={(res) => p.restart(res.correlation_id)}
      />

      <CancelPreauthModal open={cancelOpen} onClose={() => setCancelOpen(false)} preauthRef={p.knownRef} approvedAmount={approvedValue ?? (ctx.caseRecord?.package_money?.packages?.approved || null)} cancel={p.cancel} />

      <SendMessageDrawer open={messageOpen} onClose={() => setMessageOpen(false)} defaultPayerId={caseState.payer?.code || cashlessCase?.payer_id || ""} defaultClaimReference={data?.preauth_ref || ""} references={[data?.preauth_ref && { value: data.preauth_ref, label: "Pre-auth" }, cashless_case_id && { value: formatCaseRef(cashless_case_id), label: "Case" }].filter(Boolean)} claimId={claim_id} cashlessCaseId={cashless_case_id} />
    </>
  );
}

const ENQUIRY_WAIT = (enquiry) => (enquiry && ["complete", "failed", "not_found"].includes(enquiry.status) ? "—" : "Waiting for the payer");
