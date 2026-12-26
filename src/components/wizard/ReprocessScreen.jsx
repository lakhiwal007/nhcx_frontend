import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { DocumentChecklist, NextStep, Tip } from "../ui/Common";
import { formatDateTime, formatDuration, formatMoney } from "../../lib/format.js";
import { questionWhileWaiting } from "../case/step/payerQuestion";
import Dropdown from "../ui/Dropdown";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { useReprocess, REASON_CODES, reasonName } from "../../hooks/workflow/useReprocess";
import { useCasePane } from "../case/step/useCasePane";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import AdjudicationTable from "../case/step/AdjudicationTable";
import PayerWords from "../case/step/PayerWords";
import TechnicalDetails from "../case/step/TechnicalDetails";
import ReviewSendModal from "../case/step/ReviewSendModal";
import DropToAttach from "../case/step/DropToAttach";
import { burst } from "../../lib/confetti";
import { extractPayrCode } from "../../api/payrErrors";
import { buildReprocessChecklist, firstReprocessItem } from "../case/claim/reprocessChecklist";

const SOFT_WARNING_MS = 300_000;
const minutes = (ms) => Math.max(1, Math.round((ms || 0) / 60000));
const money = (v) => (v == null ? "—" : formatMoney(v));

function Card({ title, meta, chip, children }) {
  return (
    <section className="cv-card" aria-label={title}>
      <div className="cv-card-head">
        <h2 className="cv-card-title">{title}</h2>
        {chip}
        {meta && <span className="cv-card-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

function RejectionCard({ rejection }) {
  const has = rejection.notes.length > 0 || rejection.errors.length > 0 || rejection.reasonCodes.length > 0;
  return (
    <Card title="Why the payer rejected the claim" meta="Answer these points in your explanation.">
      <div className="cv-card-body">
        {has ? (
          <>
            <PayerWords notes={rejection.notes} errors={rejection.errors} empty="" />
            {rejection.reasonCodes.length > 0 && (
              <div className="cv-kv">
                <span>Reason codes</span>
                <span className="cv-mono">{rejection.reasonCodes.join(", ")}</span>
              </div>
            )}
          </>
        ) : (
          <div className="cv-card-meta">No notes with the rejection. Check the Claim step.</div>
        )}
      </div>
    </Card>
  );
}

export default function ReprocessScreen({ ctx }) {
  const navigate = useNavigate();
  const lock = useCaseLock(ctx, "reprocess");
  const locked = lock.viewOnly || lock.settled;
  const r = useReprocess(ctx, { locked, onSent: burst });
  const pane = useCasePane();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const data = r.data;
  const view = r.view;
  const decision = view.decision;
  const isFailed = view.phase === "failed";
  const failureErrors = view.errors.length > 0 ? view.errors : r.payerErrors || [];
  const failureMessage = view.message || failureErrors[0]?.message || "";
  const isRefused = isFailed && (extractPayrCode([failureMessage, ...failureErrors.map((e) => `${e.code || ""} ${e.message || ""}`)].join(" ")) || "").startsWith("PAYR");
  const isNotFound = view.phase === "not_found";
  const isComplete = view.phase === "decided";
  const isAccepted = decision === "APPROVED";
  const isPartial = decision === "PARTIALLY_APPROVED";
  const isQueried = decision === "QUERIED";
  const isRejected = decision === "REJECTED";
  const isUnclear = isComplete && (!decision || decision === "UNKNOWN");
  const sent = !!r.correlationId;
  const toClaim = (openAction) => navigate("../claim", openAction ? { state: { openAction, claim_id: r.claimId, cashless_case_id: r.caseId } } : undefined);

  const groups = buildReprocessChecklist({
    sent,
    locked,
    reasonShort: REASON_CODES.find((c) => c.value === r.reasonCode)?.short,
    explained: !!r.explanation,
    attached: r.attached.length,
    failed: isFailed,
    refused: isRefused,
    notFound: isNotFound,
    complete: isComplete,
    decision,
    approved: r.approved,
    lines: r.lines,
    notes: view.notes.length + r.payerErrors.length,
    readNotes: isRejected || isQueried,
  });
  const blockers = groups.flatMap((g) => g.rows).filter((row) => row.blocks);
  const open = firstReprocessItem(groups, pane.picked);
  const canSend = !locked && !r.send.busy && !!r.explanation && !!r.claimId;

  const waitingForPayer = sent && !isComplete && !isFailed && !isNotFound;
  const asked = waitingForPayer ? questionWhileWaiting({ communications: ctx.communications, sentAt: data?.submitted_at, elapsedMs: r.status.elapsedMs, openMessage: ctx.openMessage }) : null;
  const chip = asked?.chip
    ? asked.chip
    : r.loadError && !sent
    ? ["Not loaded", "warn"]
    : !sent && r.unavailable
      ? ["Not available", "todo"]
      : !sent
        ? locked
          ? ["Not sent", "todo"]
          : blockers.length > 0
            ? [`${blockers.length} needed before you can send`, "warn"]
            : ["Ready to send", "ok"]
        : isFailed
          ? [isRefused ? "Refused by the payer" : "Not delivered", "bad"]
          : isNotFound
            ? ["No record", "warn"]
            : !isComplete
              ? ["Waiting for the payer", "info"]
              : isUnclear
                ? ["Unclear answer", "warn"]
                : isAccepted
                  ? ["Appeal accepted", "ok"]
                  : isPartial
                    ? ["Partly accepted", "warn"]
                    : isQueried
                      ? ["Query raised", "warn"]
                      : ["Appeal rejected", "bad"];

  let primary = null;
  if (!sent && !r.unavailable && !r.loadError) {
    primary = {
      label: "Send appeal",
      icon: Send,
      busy: r.send.busy,
      busyLabel: "Sending…",
      disabled: !canSend,
      toTodo: !!r.claimId && !lock.reason && blockers.length > 0,
      reason: !r.claimId ? "This case has no claim to appeal." : blockers.length ? `First: ${blockers.map((b) => b.name.toLowerCase()).join(", ")}.` : lock.reason,
      onClick: () => setConfirmOpen(true),
    };
  } else if (isFailed) {
    primary = { label: "Try again", icon: Send, onClick: r.startAnother };
  } else if (isAccepted || isPartial) {
    primary = { label: "Go to payment", icon: ArrowRight, write: false, onClick: () => navigate("../payment") };
  } else if (isQueried) {
    primary = { label: "Answer on the Claim step", icon: ArrowRight, write: false, onClick: () => toClaim("respond_claim_query") };
  } else if (isRejected && !r.unavailable) {
    primary = { label: "File another appeal", icon: Send, onClick: r.startAnother };
  }
  if (primary?.write !== false && locked) primary = null;
  if (!primary && asked?.primary) primary = asked.primary;

  const secondary = [
    { label: "Back to claim", icon: ArrowLeft, write: false, onClick: () => toClaim() },
  ];

  const notes = [
    r.send.error && { tone: "bad", text: `Not sent: ${r.send.error} Fix it and resend. Draft kept.` },
    lock.viewOnly && { tone: "info", text: lock.reason },
    r.loadError && { tone: "warn", text: `Couldn't load the case: ${r.loadError}`, action: { label: "Retry", onClick: r.reload } },
    isFailed && { tone: "bad", text: `${isRefused ? "The payer refused the appeal." : "The appeal did not reach the payer."} ${failureMessage}`.trim() },
    isNotFound && { tone: "warn", text: "Payer has no record yet. Refresh later." },
    isUnclear && { tone: "warn", text: "Unclear answer. Read its notes." },
    isQueried && { tone: "warn", text: "Payer has a question. Answer on the Claim step." },
    isRejected && { tone: "warn", text: "Decision kept. Appeal again with new evidence." },
    isPartial && { tone: "warn", text: "Partly accepted. The review decision is final." },
    r.status.error && { tone: "warn", text: `Check failed, retrying: ${r.status.error}` },
    sent && !isComplete && !isFailed && !isNotFound && r.status.elapsedMs > SOFT_WARNING_MS && { tone: "info", text: "Appeals can take days. It will show in the Work Queue." },
  ];
  const tips = !sent && !r.unavailable && !locked
    ? ["Answer each point and attach evidence.", "Refused? Often no new evidence attached."]
    : isAccepted
      ? ["Appeal accepted. Track it on Payment."]
      : sent && !isComplete && !isFailed && !isNotFound
        ? ["This page updates itself."]
        : isRefused
          ? ["Refused before review. Read the code, fix, resend."]
          : [];

  const summary = sent && isComplete && r.approved != null ? (
    <>
      <strong>{money(r.approved)}</strong>
      {r.totals.submitted?.value != null ? ` of ${formatMoney(r.totals.submitted.value)} claimed` : " approved"}
    </>
  ) : waitingForPayer && data ? (
    asked?.summary || `Sent ${data.submitted_at ? formatDateTime(data.submitted_at) : r.send.result ? "just now" : "earlier"} · waiting ${formatDuration(minutes(r.status.elapsedMs))}`
  ) : !sent && r.claimId ? (
    <>Appeal of claim <span className="cv-mono">{r.claimId}</span></>
  ) : null;

  const unread = r.status.unread && !data;
  const verdict = unread ? <Verdict ctx={ctx} chip="Checking" chipTone="info" /> : (
    <Verdict ctx={ctx} chip={chip[0]} chipTone={chip[1]} summary={summary} notes={notes} primary={primary} secondary={secondary}>
      {tips.map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
    </Verdict>
  );

  if (!sent && r.unavailable && !r.loading) {
    return (
      <CaseStep ctx={ctx} verdict={verdict} checklist={[]} open="blocked" onOpen={() => {}}>
        <Pane id="blocked">
          <NextStep
            tone={lock.settled ? "info" : "warn"}
            title="Appeal not available"
            actions={
              r.claimLeg === "partial" && !locked ? (
                <button type="button" className="cv-btn is-primary" onClick={() => toClaim("request_claim_release")}>
                  Ask for the balance
                </button>
              ) : r.claimLeg === "queried" && !locked ? (
                <button type="button" className="cv-btn is-primary" onClick={() => toClaim("respond_claim_query")}>
                  Answer on the Claim step
                </button>
              ) : null
            }
          >
            {r.unavailable}
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  const names = {};
  r.lines.forEach((line, i) => {
    names[line.sequence ?? i + 1] = line.service_name || line.name || `Line ${line.sequence ?? i + 1}`;
  });
  const statement = [
    { label: "Claimed", value: r.totals.submitted?.value },
    r.totals.eligible?.value != null && r.totals.submitted?.value != null && r.totals.submitted.value - r.totals.eligible.value > 0 && { label: "Disallowed", value: -(r.totals.submitted.value - r.totals.eligible.value) },
    r.totals.copay?.value > 0 && { label: "Co-payment", value: -r.totals.copay.value },
    { label: "Approved", value: r.approved, total: true },
  ].filter(Boolean);
  const bundle = r.caseId && r.correlationId ? { cashlessCaseId: r.caseId, transactionType: "reprocess", correlationId: r.correlationId } : null;

  return (
    <>
      <CaseStep
        ctx={ctx}
        verdict={verdict}
        checklist={groups}
        open={open}
        onOpen={pane.openItem} moves={pane.moves}
        checklistLabel="Appeal checklist"
        sendStep
        loading={r.loading || unread}
        loadingText={unread ? "Reading the payer's answer…" : "Reading the case…"}
        paneRef={pane.paneRef}
      >
        <Pane id="reason">
          <div className="cv-pane-stack">
            <RejectionCard rejection={r.rejection} />
            <Card title="Reason for the appeal" meta="The payer sees this code with your explanation.">
              <div className="cv-card-body rp-reason">
                {locked ? <div className="cv-kv"><span>Reason</span><span>{reasonName(r.reasonCode)}</span></div> : <Dropdown compact ariaLabel="Appeal reason" value={r.reasonCode} options={REASON_CODES} onChange={r.setReasonCode} />}
              </div>
            </Card>
          </div>
        </Pane>

        <Pane id="explanation">
          <div className="cv-pane-stack">
            <RejectionCard rejection={r.rejection} />
            <Card title="Explanation" meta="Why should the payer look again?">
              <div className="cv-card-body">
                <textarea
                  className="cv-ctl cv-textarea cv-ctl-fill rp-explain"
                  aria-label="Explanation"
                  placeholder="Your reason…"
                  value={r.description}
                  readOnly={locked}
                  onFocus={() => pane.pin(open)}
                  onChange={(e) => r.setDescription(e.target.value)}
                />
              </div>
            </Card>
          </div>
        </Pane>

        <Pane id="documents">
          <Card title="Documents" meta="Attach what the payer asked for. Reloading drops files.">
            <div className="cv-card-body">
              {r.documents.error && (
                <div className="cv-notice is-bad cv-drawer-note" role="alert">
                  <div className="cv-notice-body">{r.documents.error}</div>
                </div>
              )}
              <DocumentChecklist
                documents={r.documents.documents}
                onUpload={(doc, uploaded) => r.documents.attach(r.documents.documents.indexOf(doc), uploaded)}
                onAddDocument={r.documents.addCustom}
                onRenameDocument={r.documents.rename}
                onRemoveDocument={r.documents.remove}
                readOnly={locked}
                hideSummary
              />
            </div>
          </Card>
        </Pane>

        <Pane id="decision">
          {isFailed ? (
            <Card title={isRefused ? "Refused by the payer" : "Not delivered"}>
              <div className="cv-card-body">
                <div className="cv-kv"><span>Reason</span><span>{failureMessage || (isRefused ? "The payer gave no reason." : "The request did not reach the payer.")}</span></div>
                {failureErrors.length > 0 && (
                  <div className="cv-sub-note-top">
                    <PayerWords notes={[]} errors={failureErrors} empty="" />
                  </div>
                )}
                <TechnicalDetails ids={[{ label: "Request id", value: r.correlationId }]} bundle={bundle} />
              </div>
            </Card>
          ) : isNotFound ? (
            <Card title="No answer on record">
              <div className="cv-card-intro">Not registered with the payer yet. Usually takes minutes.</div>
              <div className="cv-card-body">
                <TechnicalDetails ids={[{ label: "Request id", value: r.correlationId }]} bundle={bundle} />
              </div>
            </Card>
          ) : !isComplete ? (
            <Card title="Waiting for the payer" chip={<span className="cv-chip is-info">Waiting</span>}>
              <div className="cv-card-body">
                <div className="cv-kv"><span>Sent</span><span>{data?.submitted_at ? formatDateTime(data.submitted_at) : "—"}</span></div>
                <div className="cv-kv"><span>Waiting for</span><span>{r.status.elapsedMs == null ? "—" : `${formatDuration(minutes(r.status.elapsedMs))}`}</span></div>
                <div className="cv-kv"><span>Last checked</span><span>{r.status.lastCheckedAt ? formatDateTime(new Date(r.status.lastCheckedAt)) : "checking now"}</span></div>
                <TechnicalDetails ids={[{ label: "Request id", value: r.correlationId }]} bundle={bundle} />
              </div>
            </Card>
          ) : (
            <Card title="Payer decision" meta={isUnclear ? "The payer answered without a clear decision." : undefined}>
              <div className="cv-card-body">
                <div className="cv-kv"><span>Decision</span><span>{isUnclear ? "Unclear" : chip[0]}</span></div>
                {r.approved != null && <div className="cv-kv"><span>Approved</span><span>{formatMoney(r.approved)}</span></div>}
                {(view.notes.length > 0 || r.payerErrors.length > 0) && (
                  <div className="cv-sub-note-top">
                    <PayerWords notes={view.notes} errors={r.payerErrors} />
                  </div>
                )}
                <TechnicalDetails
                  ids={[
                    { label: "Raw outcome", value: r.claimResponse?.outcome },
                    { label: "Request id", value: r.correlationId },
                  ]}
                  bundle={bundle}
                />
              </div>
            </Card>
          )}
        </Pane>

        <Pane id="amounts">
          <Card title="Amounts" meta="Claimed, cut and approved.">
            <div className="cv-card-body">
              {statement.map((row) => (
                <div key={row.label} className={`cv-kv${row.total ? " is-total" : ""}`}>
                  <span>{row.label}</span>
                  <span className="money">{row.value == null ? "—" : row.value < 0 ? `− ${formatMoney(-row.value)}` : formatMoney(row.value)}</span>
                </div>
              ))}
            </div>
          </Card>
        </Pane>

        <Pane id="lines">
          <Card title="Line by line" meta="Payer's answer per line.">
            <div className="cv-in-card cv-sub-note-top">
              <AdjudicationTable items={r.lines} totals={r.totals} names={names} requestedLabel="Claimed" />
            </div>
          </Card>
        </Pane>

        <Pane id="notes">
          <Card title="Payer's notes" meta="The payer's own words.">
            <div className="cv-card-body">
              <PayerWords notes={view.notes} errors={r.payerErrors} />
            </div>
          </Card>
        </Pane>

        <Pane id="details">
          <Card title="What was sent">
            <div className="cv-card-body">
              <div className="cv-kv"><span>Reason given</span><span>{r.sentReason ? reasonName(r.sentReason) : "—"}</span></div>
              {r.send.result && <div className="cv-kv"><span>Explanation</span><span>{r.explanation || "—"}</span></div>}
              {r.send.result && <div className="cv-kv"><span>Documents</span><span>{r.attached.length}</span></div>}
              <div className="cv-kv"><span>Sent</span><span>{data?.submitted_at ? formatDateTime(data.submitted_at) : "—"}</span></div>
              <TechnicalDetails ids={[{ label: "Request id", value: r.correlationId }]} bundle={bundle} />
            </div>
          </Card>
        </Pane>
      </CaseStep>

      <ReviewSendModal
        ctx={ctx}
        open={confirmOpen}
        sendLabel="Send appeal"
        facts={[
          ["Reason", reasonName(r.reasonCode)],
          ["Explanation", r.explanation.length > 120 ? `${r.explanation.slice(0, 120)}…` : r.explanation],
        ]}
        rows={groups.flatMap((g) => g.rows)}
        error={r.send.error}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          if (await r.send.run()) setConfirmOpen(false);
        }}
      />

      <DropToAttach enabled={!sent && !locked && !r.loading} target="Documents" documents={r.documents} />
    </>
  );
}
