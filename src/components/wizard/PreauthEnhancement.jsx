import BackButton from "../ui/BackButton";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Send } from "lucide-react";
import { DocumentChecklist, NextStep, Tip } from "../ui/Common";
import { formatDate, formatMoney, plainName, plainText } from "../../lib/format.js";
import PatientDetailsForm from "../case/forms/PatientDetailsForm";
import BiometricCard from "../case/policy/BiometricCard";
import ConsentForm from "../case/asks/ConsentForm";
import SendGateModal from "../case/step/SendGateModal";
import ReviewSendModal from "../case/step/ReviewSendModal";
import DropToAttach from "../case/step/DropToAttach";
import { burst } from "../../lib/confetti";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import { useCasePane } from "../case/step/useCasePane";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { useEnhancement } from "../../hooks/workflow/useEnhancement";
import PackageLines from "../eligibility/PackageLines";
import { WithHisRecord } from "../eligibility/HisRecord";
import PlannedTreatment from "../eligibility/PlannedTreatment";
import { useSendGate } from "../../hooks/util/useSendGate";
import { fieldList } from "../case/forms/fieldLabels";
import { buildEnhancementChecklist, firstEnhancementItem } from "../case/preauth/enhancementChecklist";
import { blockingChecks, checkRows, packageFlag } from "../case/step/planChecks";
import PackageMoneyLine from "../eligibility/PackageMoneyLine";

export default function PreauthEnhancement({ ctx }) {
  const navigate = useNavigate();
  const { caseState } = ctx;
  const { cashless_case_id, claim_id } = caseState;
  const lock = useCaseLock(ctx, "enhancement");
  const locked = lock.viewOnly || lock.settled;
  const back = () => navigate("../status");
  const e = useEnhancement(ctx, {
    onSent: () => {
      burst();
      back();
    },
  });
  const gate = useSendGate({ caseId: cashless_case_id, waived: e.waivedDocs, label: "Enhancement", onSend: e.send.run });
  const pane = useCasePane();
  const [review, setReview] = useState(false);
  const [biometric, setBiometric] = useState(null);
  const [consent, setConsent] = useState(null);
  const [scans, setScans] = useState(0);

  const preview = e.preview;
  const notEnhanceable = preview && (preview.status === "not_found" || !preview.enhanceable);
  const canAddPackage = !!e.treatment && preview?.status !== "not_found";
  const blockedReason = e.unavailable || (notEnhanceable && !canAddPackage ? preview.reason || "Nothing new to ask for" : null);

  const ruleChecks = locked ? [] : preview?.plan_checks || [];
  const ruleBlocks = blockingChecks(ruleChecks);
  const authorizedItems = preview?.authorized?.items || [];
  const authorizedTotal = preview?.authorized?.total_amount;
  const approvedSoFar = preview?.authorized?.approved_amount;

  const groups = buildEnhancementChecklist({
    biometric,
    consent,
    patientMissing: e.patientMissing.length,
    hisMissing: e.hisBlockers.length,
    packages: !!e.treatment,
    picked: e.picked.length,
    packageAsk: e.packageAsk,
    procedures: e.newProcedures.length,
    proceduresKept: e.newProcedures.filter(e.procedureKept).length,
    lines: e.newItems.length,
    linesKept: e.newItems.filter((it) => !e.excludedItem(it)).length,
    delta: e.revisedDelta,
    authorised: authorizedItems.length,
    missingDocs: e.missingDocs.length,
    waivedDocs: e.waivedDocs.length,
    attachedDocs: e.docs.filter((d) => d.url || d.attachment).length,
    reasonRequired: e.reasonRequired,
    reasonGiven: !e.missingReason,
    locked,
    packageFlag: packageFlag(ruleChecks),
  });
  const visit = ctx.caseRecord?.visit || null;
  const searchTerms = [...(visit?.procedures || []), ...(visit?.diagnoses || []), visit?.diagnosis]
    .map((term) => String(term || "").trim())
    .filter((term, i, all) => term.length >= 2 && all.indexOf(term) === i)
    .slice(0, 8);
  const choice = { ...e.choice, onBrowse: () => navigate("../prep") };
  const blockers = groups.flatMap((g) => g.rows).filter((r) => r.blocks);
  const canSubmit = !locked && !blockedReason && !e.send.busy && e.missingFields.length === 0 && e.missingDocs.length === 0 && !e.missingReason && consent !== "missing" && !preview?.blocked && (e.revisedDelta ?? 0) > 0;
  const open = pane.picked || firstEnhancementItem(groups);

  const chip = e.error
    ? ["Not loaded", "warn"]
    : blockedReason
      ? ["Not available", "todo"]
      : locked
        ? ["Not sent", "todo"]
        : blockers.length + ruleBlocks.length > 0
          ? [`${blockers.length + ruleBlocks.length} needed before you can send`, "warn"]
          : ["Ready to send", "ok"];

  const primary = blockedReason || e.error
    ? null
    : {
        label: "Send enhancement",
        icon: Send,
        busy: e.send.busy,
        busyLabel: "Sending…",
        disabled: !canSubmit,
        toTodo: !lock.reason && blockers.length + ruleBlocks.length > 0,
        reason: blockers.length ? `First: ${blockers.map((r) => r.name.toLowerCase()).join(", ")}.` : ruleBlocks.length ? plainText(ruleBlocks[0].message) : lock.reason || "Nothing new to send.",
        onClick: () => setReview(true),
      };
  const secondary = [{ label: "Back to approval", icon: ArrowLeft, write: false, onClick: back }];

  const notes = [
    e.send.error && { tone: "bad", text: `Not sent: ${e.send.error} Fix it and resend.` },
    gate.error && { tone: "bad", text: gate.error },
    lock.viewOnly && { tone: "info", text: lock.reason },
    e.hisBlockers.length > 0 && { tone: "warn", text: `Missing in hospital records: ${fieldList(e.hisBlockers)}. Add it, then reopen.` },
    e.scopeChanged && !locked && { tone: "info", text: "The amount is recomputed from what is kept.", action: { label: "Reset to the hospital record", onClick: e.resetScope } },
    ...(!preview?.plan_checks && preview?.blocked && preview.blocked.code !== "PAYR-1245" ? [{ tone: "bad", text: preview.blocked.message }] : []),
    ...((!preview?.plan_checks && preview?.warnings) || []).map((text) => ({ tone: "warn", text })),
  ];

  const summary =
    preview && !blockedReason ? (
      <>
        <strong>{formatMoney(e.revisedTotal)}</strong> revised
        {e.revisedDelta != null ? ` · ${e.revisedDelta >= 0 ? "+" : "−"} ${formatMoney(Math.abs(e.revisedDelta))}` : ""}
        {preview.preauth_ref ? <span className="cv-mono cv-card-meta cv-bar-ref"> {preview.preauth_ref}</span> : null}
      </>
    ) : blockedReason ? (
      "An enhancement cannot be sent right now."
    ) : null;

  const tips = e.error || locked
    ? []
    : blockedReason
      ? ["Needs an approved pre-auth first."]
      : blockers.length > 0
        ? ["Add the new treatments and their documents.", "Refused? Often a missing reason for the extra cost."]
        : ["Next, the payer answers on Approval."];
  const verdict = (
    <Verdict ctx={ctx} chip={chip[0]} chipTone={chip[1]} summary={summary} notes={notes} primary={primary} secondary={secondary}>
      {tips.map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
    </Verdict>
  );

  if (blockedReason && !e.loading) {
    return (
      <CaseStep ctx={ctx} verdict={verdict} checklist={[]} open="blocked" onOpen={() => {}}>
        <Pane id="blocked">
          <NextStep
            tone={e.unavailable ? "warn" : "info"}
            title={e.unavailable ? "Enhancement not available" : preview?.status === "not_found" ? "No pre-auth to enhance yet" : preview?.reason || "Nothing new to ask for"}
            actions={
              preview?.status === "not_found" ? (
                <button type="button" className="cv-btn is-primary" onClick={() => navigate("../review")}>
                  Open the pre-auth draft
                </button>
              ) : (
                <BackButton onClick={back}>Back to approval</BackButton>
              )
            }
          >
            {e.unavailable ||
              (preview?.status === "not_found"
                ? "Get a pre-auth approved first."
                : "Nothing new to add. Record a new procedure or charges first.")}
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  return (
    <>
      <CaseStep
        ctx={ctx}
        verdict={verdict}
        checklist={groups}
        open={open}
        onOpen={pane.openItem} moves={pane.moves}
        checklistLabel="Enhancement checklist"
        sendStep
        extraTodo={checkRows(ruleChecks, () => ({ act: "Open", open: "procedures" }))}
        loading={e.loading}
        loadingText="Working out what is new since the pre-auth…"
        error={e.error}
        onRetry={e.reload}
        paneRef={pane.paneRef}
      >
        <Pane id="verify">
          <BiometricCard
            caseId={cashless_case_id}
            stage="Preauth"
            readOnly={locked}
            onCard={setBiometric}
            onVerified={() => {
              pane.setPicked("verify");
              setScans((n) => n + 1);
            }}
          />
          <ConsentForm caseId={cashless_case_id} stage="preauth" readOnly={locked} onState={setConsent} reloadKey={scans} cyclic={!!biometric?.cyclic} />
        </Pane>
        {e.patientMissing.length > 0 && (
          <Pane id="details">
            <PatientDetailsForm
              key={e.patientMissing.join("|")}
              claimId={claim_id}
              cashlessCaseId={cashless_case_id}
              missingFields={e.patientMissing}
              locked={locked}
              onResolved={(remaining) => {
                e.setMissingFields(remaining);
                if (remaining.length === 0) e.reload();
              }}
            />
          </Pane>
        )}

        <Pane id="procedures">
          <WithHisRecord visit={e.treatment && !locked ? null : ctx.caseRecord?.visit}>
          <section className="cv-card" aria-label="New procedures">
            <div className="cv-card-head">
              <h2 className="cv-card-title">New procedures</h2>
              <span className="cv-card-meta">{e.treatment ? "Packages from the payer's plan, at its rates." : "Untick a procedure to leave it and its lines out."}</span>
            </div>
            {e.treatment ? (
              <>
                <div className="cv-card-intro">
                  Pick the extra package from the plan, with its ward tier, quantity or implant, then save.
                  {e.setPackages.error && ` ${e.setPackages.error}`}
                </div>
                <PackageLines lines={e.treatment} checks={ruleChecks} onRemove={locked ? undefined : e.removePackage} onAddCycle={locked ? undefined : e.addCycle} busy={e.setPackages.busy} />
                {ctx.caseRecord?.package_money && (
                  <div className="cv-card-body">
                    <PackageMoneyLine money={ctx.caseRecord.package_money} note hint={locked ? null : "If a procedure was done that no package covers, add its package below."} />
                  </div>
                )}
              </>
            ) : e.newProcedures.length === 0 ? (
              <div className="cv-card-intro">No new procedure is recorded since the pre-auth.</div>
            ) : (
              <ul className="en-procs">
                {e.newProcedures.map((proc, i) => (
                  <li key={proc.code ?? i}>
                    <label>
                      <input type="checkbox" checked={e.procedureKept(proc, i)} disabled={locked} onChange={(ev) => e.toggleProcedure(proc, i, ev.target.checked)} />
                      <span>
                        <span className="cv-strong-block">{plainName(proc.name)}</span>
                        <span className="cv-card-meta">{[proc.code, proc.date && formatDate(proc.date)].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {e.treatment && !locked && (
            <>
              <PlannedTreatment
                choice={choice}
                visit={visit}
                plan={ctx.caseRecord?.insurance_plan}
                planCorrelationId={e.planCorrelationId}
                startQuery={searchTerms[0] || ""}
                searchTerms={searchTerms}
              />
              <div className="cv-pane-action">
                {e.packageAsk && <div className="cv-card-meta is-bad">{e.packageAsk}</div>}
                <button type="button" className="cv-btn is-primary" disabled={e.picked.length === 0 || !!e.packageAsk || e.setPackages.busy} onClick={e.savePicked}>
                  {e.setPackages.busy ? "Saving…" : "Save the packages"}
                </button>
              </div>
            </>
          )}
          </WithHisRecord>
        </Pane>

        <Pane id="lines">
          <section className="cv-card" aria-label="New line items">
            <div className="cv-card-head">
              <h2 className="cv-card-title">New line items</h2>
              <span className="cv-card-meta">Untick to leave out. Edit quantity or price.</span>
            </div>
            {e.hisBlockers.length > 0 ? (
              <div className="cv-card-intro">The hospital records are missing {fieldList(e.hisBlockers)}, so the new lines cannot be built yet.</div>
            ) : e.newItems.length === 0 ? (
              <div className="cv-card-intro">No new billing since the pre-auth.</div>
            ) : (
              <div className="cv-tw cv-in-card">
                <table>
                  <thead>
                    <tr>
                      <th className="cv-col-check" aria-label="Include" />
                      <th>Service</th>
                      <th className="cv-col-qty">Qty</th>
                      <th className="cv-col-price">Unit price</th>
                      <th className="is-num cv-col-price">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.newItems.map((item) => {
                      const key = e.itemKey(item);
                      const line = e.lineOf(item);
                      const excluded = e.excludedItem(item);
                      return (
                        <tr key={key} className={excluded ? "en-excluded" : undefined}>
                          <td>
                            <input type="checkbox" aria-label={`Include ${item.service_name}`} checked={!e.leftOutLines[key]} disabled={locked || !!e.treatment} onChange={(ev) => e.toggleLine(item, ev.target.checked)} />
                          </td>
                          <td>
                            <strong>{plainName(item.service_name)}</strong>
                            <div className="cv-card-meta">{[item.service_code, item.category, excluded && "left out"].filter(Boolean).join(" · ")}</div>
                          </td>
                          <td>
                            <input className="cv-ctl cv-ctl-fill cv-mono" type="number" min="1" aria-label="Quantity" value={line.quantity ?? ""} disabled={locked || excluded || !!e.treatment} onChange={(ev) => e.editLine(item, "quantity", ev.target.value)} />
                          </td>
                          <td>
                            <input className="cv-ctl cv-ctl-fill cv-mono" type="number" min="0" aria-label="Unit price" value={line.unit_price ?? ""} disabled={locked || excluded || !!e.treatment} onChange={(ev) => e.editLine(item, "unit_price", ev.target.value)} />
                          </td>
                          <td className="is-num cv-strong">{formatMoney(line.net_amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </Pane>

        <Pane id="revised">
          <section className="cv-card" aria-label="Revised amount">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Revised amount</h2>
              <span className="cv-card-meta">What you are asking for on top of the earlier request.</span>
            </div>
            <div className="cv-card-body">
              <div className="cv-kv"><span>Previously requested</span><span>{formatMoney(authorizedTotal)}</span></div>
              {approvedSoFar != null && <div className="cv-kv"><span>Approved so far</span><span>{formatMoney(approvedSoFar)}</span></div>}
              {e.revisedDelta != null && (
                <div className="cv-kv">
                  <span>New scope</span>
                  <span>
                    {e.revisedDelta >= 0 ? "+ " : "− "}
                    {formatMoney(Math.abs(e.revisedDelta))}
                  </span>
                </div>
              )}
              <div className="cv-kv is-total"><span>Revised request</span><span>{formatMoney(e.revisedTotal)}</span></div>
            </div>
          </section>
        </Pane>

        {e.reasonRequired && (
          <Pane id="reason">
            <section className="cv-card" aria-label="Reason">
              <div className="cv-card-head">
                <h2 className="cv-card-title">Reason</h2>
                <span className="cv-card-meta">The payer reads this with the new lines.</span>
              </div>
              <div className="cv-card-body">
                <textarea
                  className="cv-ctl cv-textarea"
                  aria-label="Reason"
                  placeholder="Why the patient needs more treatment"
                  maxLength={4000}
                  value={e.reason}
                  disabled={locked}
                  onFocus={() => pane.pin(open)}
                  onChange={(ev) => e.setReason(ev.target.value)}
                />
              </div>
            </section>
          </Pane>
        )}

        <Pane id="authorised">
          <section className="cv-card" aria-label="Already authorised">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Already authorised</h2>
            </div>
            <div className="cv-tw cv-in-card">
              <table>
                <thead>
                  <tr>
                    <th>Service</th>
                    <th className="is-num">Qty</th>
                    <th className="is-num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {authorizedItems.map((item) => (
                    <tr key={e.itemKey(item)}>
                      <td>
                        <strong>{plainName(item.service_name)}</strong>
                        <div className="cv-card-meta">{item.service_code}</div>
                      </td>
                      <td className="is-num">{item.quantity}</td>
                      <td className="is-num">{formatMoney(item.net_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </Pane>

        <Pane id="documents">
          <section className="cv-card" aria-label="Documents">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Documents sent with it</h2>
              <span className="cv-card-meta">Attach a revised estimate. Reloading drops files.</span>
            </div>
            <div className="cv-card-body">
              <DocumentChecklist
                documents={e.docs}
                onUpload={(doc, uploaded) => e.documents.attach(e.docs.indexOf(doc), uploaded)}
                onAddDocument={e.documents.addCustom}
                onRenameDocument={(i, name) => e.documents.rename(i, name)}
                onRemoveDocument={(i) => e.documents.remove(i)}
                readOnly={locked}
                hideSummary
              />
            </div>
          </section>
        </Pane>
      </CaseStep>

      <ReviewSendModal
        ctx={ctx}
        open={review}
        sendLabel="Send enhancement"
        facts={[
          ["Pre-auth", preview?.preauth_ref],
          ["Previously requested", formatMoney(authorizedTotal)],
          ["Revised request", formatMoney(e.revisedTotal)],
          ...(e.reason.trim() ? [["Reason", e.reason.trim()]] : []),
        ]}
        rows={groups.flatMap((g) => g.rows)}
        error={e.send.error}
        onCancel={() => setReview(false)}
        onConfirm={async () => {
          if (gate.waived.length) {
            setReview(false);
            gate.request();
            return;
          }
          if (await gate.request()) setReview(false);
        }}
      />

      <DropToAttach enabled={!locked && !e.loading && !e.error} target="Documents sent with it" documents={e.documents} />

      <SendGateModal gate={gate} busy={e.send.busy} sendError={e.send.error} title="Send without a revised estimate?" subtitle="The payer may ask for it before deciding." sendLabel="Send anyway" />
    </>
  );
}
