import BackButton from "../ui/BackButton";
import CountUp from "../ui/CountUp";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Wallet } from "lucide-react";
import { NextStep, Tip } from "../ui/Common";
import { formatDate, formatDateTime, formatMoney, formatTime } from "../../lib/format.js";
import { stageWord } from "../../domain/paymentEvents.js";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { usePayment } from "../../hooks/workflow/usePayment";
import { useCasePane } from "../case/step/useCasePane";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import PaymentsTable from "../case/payment/PaymentsTable";
import TechnicalDetails from "../case/step/TechnicalDetails";
import { buildPaymentChecklist, firstPaymentItem } from "../case/payment/paymentChecklist";

const money = (v) => (v == null ? "—" : formatMoney(v));
const checkedAt = (at) => (at ? `Checked ${formatTime(new Date(at))}` : null);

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

export default function PaymentReconciliation({ ctx }) {
  const navigate = useNavigate();
  const lock = useCaseLock(ctx, "payment");
  const p = usePayment(ctx);
  const pane = useCasePane();

  const canRetry = (pay) => !lock.viewOnly && !!(pay.payment_reference || pay.notice_identifier);
  const failed = p.failedPayments;
  const balanceAsk = p.shortBy && !ctx.cashlessCase?.release_blocked ? (ctx.cashlessCase?.release_once ? ctx.cashlessCase.release_cap ?? p.shortBy : p.shortBy) : 0;
  const onlyFailed = failed.length === 1 ? failed[0] : null;
  const latestStage = p.data?.latest_stage;
  const waiting = !p.error && (p.isNotFound || !p.allSettled);

  const groups = p.isNotFound || !p.data
    ? []
    : buildPaymentChecklist({
        allSettled: p.allSettled,
        shortBy: p.shortBy,
        net: p.net,
        utr: p.latestUtr,
        missingUtr: p.missingUtr,
        payments: p.payments.length,
        adjustments: p.adjustments.length,
        ackFailed: failed.length,
        ackPending: p.ackPending,
      });
  const open = firstPaymentItem(groups, pane.picked);

  const chip = p.error && !p.data
    ? ["Not loaded", "warn"]
    : p.noPayment
      ? ["No payment due", "todo"]
      : p.isNotFound
        ? ["Awaiting payment", "info"]
        : failed.length
          ? ["Confirmation failed", "bad"]
          : p.onlyAdjusted
            ? ["Adjusted, not paid", "warn"]
            : p.allSettled
            ? p.shortBy
              ? ["Settled short", "warn"]
              : ["Settled", "ok"]
            : p.settledPayments.length
              ? [`${p.settledPayments.length} of ${p.payments.length} settled`, "info"]
              : [`Payment ${(stageWord(latestStage) || "in progress").toLowerCase()}`, "info"];

  const primary = !lock.viewOnly && failed.length > 1
    ? { label: "Open confirmations", onClick: () => pane.openItem("acks") }
    : onlyFailed && canRetry(onlyFailed)
      ? { label: "Confirm the payment again", busy: !!p.acking[onlyFailed.group_key], busyLabel: "Confirming…", onClick: () => p.acknowledge(onlyFailed) }
      : balanceAsk > 0 && !lock.viewOnly
        ? { label: "Ask for the balance", icon: Wallet, write: false, onClick: () => navigate("../claim", { state: { openAction: "request_claim_release", releaseAmount: balanceAsk, claim_id: p.claimId, cashless_case_id: p.caseId } }) }
        : p.noPayment
          ? { label: p.noPayment.label, icon: ArrowRight, write: false, onClick: () => navigate(p.noPayment.to) }
          : null;

  const secondary = [];
  const ago = checkedAt(p.status.lastCheckedAt);

  const notes = [
    p.error && { tone: "warn", text: `Check failed, retrying: ${p.error}` },
    lock.viewOnly && { tone: "info", text: lock.reason },
    failed.length > 0 && { tone: "bad", text: "Payer not told yet. Confirm the payment again." },
    p.shortBy && { tone: "warn", text: `Paid ${formatMoney(p.shortBy)} short. Not TDS? ${balanceAsk > 0 ? "Ask for the balance." : "Ask the payer why."}` },
    p.missingUtr && !failed.length && { tone: "warn", text: "No UTR yet. Can't match to the bank." },
    p.adjustments.length > 0 && { tone: "warn", text: p.onlyAdjusted ? "The payer sent an adjustment, not a payment. Ask the payer if this claim will be paid." : "The payer also sent an adjustment. It is not counted as paid. Ask the payer what changed." },
    p.isNotFound && !p.noPayment && { tone: "info", text: "Unlinked payments wait on the Payments list.", action: { label: "See unlinked payments", onClick: () => navigate("/payments?view=unlinked") } },
  ];
  const stageKey = String(latestStage || "").toUpperCase();
  const tips = failed.length
    ? ["Fails again? The payer may be down. Try later."]
    : p.onlyAdjusted
      ? ["Mark the task done once the payer answers."]
    : p.isNotFound && !p.noPayment
      ? ["Notices take hours to days. This page checks itself.", "Nothing after a week? Ask the payer in Communications."]
      : p.allSettled && !p.shortBy && !p.missingUtr
        ? ["Match the UTR with the bank statement.", "Not in the bank in 2 days? Ask the payer, quote the UTR."]
        : waiting && p.data && !p.isNotFound
          ? [
              stageKey === "PAYMENT_PROCESSED"
                ? "Next, the payer settles it and sends the UTR."
                : "Next, the payer processes it, then sends the UTR.",
              "This page updates itself when a notice arrives.",
              "No change in 3 days? Ask the payer in Communications.",
            ]
          : [];

  const summary = p.isNotFound || !p.data ? (
    ago
  ) : (
    <>
      {p.net != null ? <><strong>{formatMoney(p.net)}</strong> credited</> : "Nothing credited yet"}
      {p.inProgress != null ? ` · ${formatMoney(p.inProgress)} in progress` : ""}
      {p.latestUtr && <span className="cv-mono cv-card-meta cv-bar-ref">{p.latestUtr}</span>}
      {ago && <span className="cv-card-meta cv-bar-ref">{ago}</span>}
    </>
  );

  const verdict = (
    <Verdict ctx={ctx} chip={chip[0]} chipTone={chip[1]} summary={summary} notes={notes} primary={primary} secondary={secondary}>
      {tips.map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
    </Verdict>
  );

  if (!p.claimId) {
    return (
      <CaseStep ctx={ctx} verdict={<Verdict ctx={ctx} chip="No claim" chipTone="todo" />} checklist={[]} open="none" onOpen={() => {}}>
        <Pane id="none">
          <NextStep
            tone="info"
            title="No claim on this case yet"
            actions={
              <BackButton onClick={() => navigate("../claim")}>Back to claim</BackButton>
            }
          >
            Payment follows an approved final claim.
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  if (p.error && !p.data) {
    return <CaseStep ctx={ctx} verdict={verdict} checklist={[]} open="none" onOpen={() => {}} error={`The payment status could not be read: ${p.error}`} onRetry={p.status.refresh} />;
  }

  if (p.noPayment || p.isNotFound || !p.data) {
    return (
      <CaseStep ctx={ctx} verdict={verdict} checklist={[]} open="state" onOpen={() => {}} loading={p.loading} loadingText="Reading the payment notices…">
        <Pane id="state">
          {p.noPayment ? (
            <NextStep tone="info" title={p.noPayment.title}>
              {p.noPayment.text}
            </NextStep>
          ) : (
            <Card title="No payment notice yet" meta="The settled notice carries the UTR.">
              <div className="cv-card-body">
                <div className="cv-kv"><span>Approved by payer</span><span className="money">{money(p.approved)}</span></div>
                {p.toCollect > 0 && <div className="cv-kv"><span>Patient payable</span><span className="money">{formatMoney(p.toCollect)}</span></div>}
                <div className="cv-kv"><span>Last checked</span><span>{p.status.lastCheckedAt ? formatDateTime(new Date(p.status.lastCheckedAt)) : "checking now"}</span></div>
                <TechnicalDetails ids={[{ label: "Claim id", value: p.claimId }]} />
              </div>
            </Card>
          )}
        </Pane>
      </CaseStep>
    );
  }

  const statement = [
    ["Approved by payer", p.approved],
    ["Gross paid", p.gross],
    ["TDS deducted", p.tds > 0 ? -p.tds : null],
    ["Net credited", p.net],
    ["In progress", p.inProgress],
    ["Payer adjustments", p.adjusted ? p.adjusted : null],
    ["Short of approved amount", p.shortBy],
    ["Patient share", p.ledger.patient_payable?.value || null],
    ["Advances paid at the hospital", p.ledger.advances_paid?.value ? -p.ledger.advances_paid.value : null],
    ["Still to collect from patient", p.toCollect > 0 ? p.toCollect : null],
  ].filter(([, value]) => value != null);

  return (
    <CaseStep ctx={ctx} verdict={verdict} checklist={groups} open={open} onOpen={pane.openItem} moves={pane.moves} checklistLabel="Payment checklist" paneRef={pane.paneRef}>
      <Pane id="amounts">
        <Card title="Amounts" meta="TDS is tax the payer deducts and deposits for the hospital.">
          <div className="cv-card-body">
            {statement.map(([label, value]) => (
              <div key={label} className={`cv-kv${label === "Net credited" ? " is-total" : ""}`}>
                <span>{label}</span>
                <span className="money"><CountUp value={value} format={(v) => (v < 0 ? `− ${formatMoney(-v)}` : formatMoney(v))} /></span>
              </div>
            ))}
          </div>
        </Card>
      </Pane>

      <Pane id="utr">
        <Card title="UTR against the bank statement" meta="The bank's transfer reference.">
          <div className="cv-tw cv-in-card">
            <table>
              <thead>
                <tr>
                  <th>Payment</th>
                  <th>UTR</th>
                  <th>Transfer type</th>
                  <th>Paid on</th>
                  <th className="is-num">Net</th>
                </tr>
              </thead>
              <tbody>
                {p.payments.map((pay) => (
                  <tr key={pay.group_key}>
                    <td className="cv-mono">{pay.payment_reference || "—"}</td>
                    <td className="cv-mono">{pay.utr || (pay.settled ? "Not sent by the payer" : "Not yet")}</td>
                    <td>{pay.utr_type || "—"}</td>
                    <td>{pay.payment_date ? formatDate(pay.payment_date) : "—"}</td>
                    <td className="is-num">{money(pay.net_payment_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Pane>

      <Pane id="payments">
        <Card title="Payments" meta="One row per payment. Open it for details.">
          <PaymentsTable payments={p.payments} ackOf={p.ackOf} acking={p.acking} results={p.results} onRetry={p.acknowledge} canRetry={canRetry} />
        </Card>
      </Pane>

      <Pane id="adjustments">
        <Card title="Adjustments" meta="The payer sent these. They are not counted as paid.">
          <PaymentsTable payments={p.adjustments} ackOf={p.ackOf} acking={p.acking} results={p.results} onRetry={p.acknowledge} canRetry={canRetry} />
        </Card>
      </Pane>

      <Pane id="acks">
        <Card title="Confirmations" meta="Confirmed automatically. Retry only if one fails.">
          <PaymentsTable payments={p.notices} ackOf={p.ackOf} acking={p.acking} results={p.results} onRetry={p.acknowledge} canRetry={canRetry} expandFailed />
        </Card>
      </Pane>
    </CaseStep>
  );
}
