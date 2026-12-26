import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Send, FileJson, ArrowRight, Pencil } from "lucide-react";
import { DocumentChecklist } from "../ui/Common";
import { formatDate, formatMoney, plainText } from "../../lib/format.js";
import PatientDetailsForm from "../case/forms/PatientDetailsForm";
import PayerAsks from "../case/asks/PayerAsks";
import SentFiles from "../case/asks/SentFiles";
import BiometricCard from "../case/policy/BiometricCard";
import FhirBundleModal from "../ui/FhirBundleModal";
import SendGateModal from "../case/step/SendGateModal";
import ReviewSendModal from "../case/step/ReviewSendModal";
import DropToAttach from "../case/step/DropToAttach";
import { burst } from "../../lib/confetti";
import LinesEditor from "../case/forms/LinesEditor";
import PackageLines from "../eligibility/PackageLines";
import { WithHisRecord } from "../eligibility/HisRecord";
import DiagnosesEditor from "../case/forms/DiagnosesEditor";
import AdmissionTypeField from "../case/forms/AdmissionTypeField";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import { useCasePane } from "../case/step/useCasePane";
import { LATEST_SENT } from "../case/step/useFhirFields";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { preauthReopened } from "../case/frame/caseStages";
import { usePreauthDraft } from "../../hooks/workflow/usePreauthDraft";
import { useSendGate } from "../../hooks/util/useSendGate";
import { fieldList, NEWBORN_MISSING } from "../case/forms/fieldLabels";
import { firstPreauthItem } from "../case/preauth/preauthChecklist";
import CheckNotes from "../case/step/CheckNotes";
import { blockingChecks, checkRows, isPackageCheck, splitChecks } from "../case/step/planChecks";
import ClinicalNotes from "../case/step/ClinicalNotes";
import PackageMoneyLine from "../eligibility/PackageMoneyLine";

const PLAN_GROUPS = [
  ["block", "Blocks sending"],
  ["warn", "Check"],
  ["info", "Good to know"],
  ["ok", "Fine"],
];

function newbornAction(d, navigate) {
  if (d.newbornMissing.every((f) => f === "newborn.proof_of_birth")) return { act: "Attach", open: "files" };
  if (d.newbornMissing.includes("newborn.parent_member_id")) return { act: "Choose the parent", onClick: () => navigate("../prep") };
  return { act: "Reload", onClick: d.reload };
}

export default function PreauthDraft({ ctx }) {
  const navigate = useNavigate();
  const { caseState, cashlessCase } = ctx;
  const { cashless_case_id, claim_id } = caseState;
  const lock = useCaseLock(ctx, "review");
  const leg = cashlessCase?.legs?.preauth;
  const preauthRefused = leg === "error";
  const reopened = preauthReopened(cashlessCase);
  const preauthAlreadyLive = !preauthRefused && !reopened && !!((leg && leg !== "none") || caseState.preauthCorrelationId || caseState.preauthDecision || cashlessCase?.preauth_status || cashlessCase?.preauth?.correlation_id);
  const locked = lock.viewOnly || lock.settled;

  const [biometric, setBiometric] = useState(null);
  const d = usePreauthDraft(ctx, {
    locked: locked || preauthAlreadyLive,
    biometric,
    onSent: (res) => {
      burst();
      navigate("../status", { state: { preauthWarnings: res?.warnings || [] } });
    },
  });
  const gate = useSendGate({ caseId: d.caseId, waived: d.warnAsks, label: "Pre-auth", onSend: d.send.run });
  const pane = useCasePane();
  const [showSent, setShowSent] = useState(false);
  const [review, setReview] = useState(false);

  useEffect(() => {
    if (!cashless_case_id && !claim_id) navigate("../payer", { replace: true });
  }, [cashless_case_id, claim_id, navigate]);

  const groups = d.groups;
  const rows = groups.flatMap((g) => g.rows);
  const blockers = rows.filter((r) => r.blocks);
  const ruleBlocks = blockingChecks(d.planToFix);
  const canSubmit = d.missingFields.length === 0 && !d.notInForce && blockers.length === 0 && ruleBlocks.length === 0 && !d.send.busy;
  const open = pane.picked || firstPreauthItem(groups);
  const live = !preauthAlreadyLive;
  const openOtherCase = (c) => {
    if (String(c.child_id) === String(ctx.patient?.child_id)) navigate(`/registry?child_id=${c.child_id}`);
    else navigate(`/case/${c.child_id}/?case=${c.case_id}`, { state: { cashless_case_id: c.case_id, claim_id: null } });
  };
  const ruleFix = (c) => {
    if (c.kind === "policy_expiry") return { act: "Go to Policy", onClick: () => navigate("../payer") };
    if (c.kind === "open_preauth_elsewhere" && c.case_id && c.child_id) return { act: `Find CASE-${c.case_id}`, onClick: () => openOtherCase(c) };
    if (c.kind === "abha_missing" && rows.some((r) => r.id === "verify")) return { act: "View", open: "verify" };
    if (c.kind === "unspecified_needs_auth_requirements") return { act: "Open Eligibility", onClick: () => navigate("../prep") };
    if (isPackageCheck(c)) return d.draft?.treatment?.length > 0 ? { act: "Change packages", onClick: () => navigate("../prep", { state: { changePackages: true } }) } : { act: "View", open: "lines" };
    return { act: "View rules", open: "plan" };
  };
  const fixes = [
    d.notInForce && live && { id: "fix-policy", tone: "bad", blocks: true, name: "Policy not active", fact: "Choose another, or treat as cash", act: "Go to Policy", onClick: () => navigate("../payer") },
    d.hisBlockers.length > 0 && { id: "fix-his", tone: "warn", blocks: true, name: "Missing in hospital records", fact: fieldList(d.hisBlockers), act: "Reload", onClick: d.reload },
    d.newbornMissing.length > 0 && live && { id: "fix-newborn", tone: "warn", blocks: true, name: "Newborn details", fact: d.newbornMissing.map((f) => NEWBORN_MISSING[f] || fieldList([f])).join(", "), ...newbornAction(d, navigate) },
    d.memberUnchosen && live && { id: "fix-member", tone: "warn", name: `${d.cardMembers.length} people on this policy`, fact: "Choose who is admitted", act: "Choose the patient", onClick: () => navigate("../prep") },
    d.asksError && { id: "fix-asks", tone: "warn", name: "Payer's asks", fact: "Could not reload", act: "Try again", onClick: d.refreshAsks },
    d.eligibility && d.eligibility.status !== "complete" && live && { id: "fix-elig", tone: "wait", name: "Eligibility", fact: "Not finished yet", act: "Open Eligibility", onClick: () => navigate("../prep") },
    ...checkRows(d.planToFix, ruleFix),
  ].filter(Boolean);
  const mustDo = blockers.length + fixes.filter((f) => f.blocks).length;
  const toLookAt = [...fixes, ...rows].filter((r) => r.tone === "warn" && !r.blocks).length;

  const chip = d.error
    ? ["Could not build the draft", "warn"]
    : preauthAlreadyLive
    ? ["Sent", "info"]
    : locked
      ? ["Not sent", "todo"]
      : canSubmit || d.send.busy
        ? [toLookAt ? `Ready to send · ${toLookAt} good to check` : "Ready to send", toLookAt ? "warn" : "ok"]
        : [`${mustDo} needed before you can send`, "warn"];

  const primary = d.error
    ? { label: "Send pre-auth", icon: Send, disabled: true, reason: "The draft could not be built." }
    : preauthAlreadyLive
    ? { label: "View decision", icon: ArrowRight, write: false, onClick: () => navigate("../status") }
    : locked
      ? null
      : {
          label: d.send.busy ? "Sending…" : "Send pre-auth",
          icon: Send,
          busy: d.send.busy,
          busyLabel: "Sending…",
          disabled: !canSubmit,
          toTodo: !d.notInForce && blockers.length + ruleBlocks.length > 0,
          reason: d.notInForce
            ? "The payer says this policy is not active."
            : blockers.length
              ? `First: ${blockers.map((r) => r.name.toLowerCase()).join(", ")}.`
              : d.hisBlockers.length
                ? `Missing in hospital records: ${fieldList(d.hisBlockers)}.`
                : ruleBlocks.length
                  ? plainText(ruleBlocks[0].message)
                  : "Finish the marked items first.",
          onClick: () => setReview(true),
        };

  const canChange = preauthAlreadyLive && !lock.settled && !lock.viewOnly && !lock.claimWithPayer;
  const change = !canChange
    ? null
    : leg === "rejected"
      ? { label: "Edit and resubmit", icon: Pencil, onClick: () => navigate("../status", { state: { openAction: "resubmit_preauth" } }) }
      : leg === "queried"
        ? { label: "Answer the query", icon: Pencil, onClick: () => navigate("../status", { state: { openAction: "respond_preauth_query" } }) }
        : (leg === "approved" || leg === "partial") && !ctx.caseRecord?.enhancement_blocked
          ? { label: "Ask for an enhancement", icon: Pencil, write: false, onClick: () => navigate("../enhancement") }
          : null;

  const secondary = [
    change,
    (preauthAlreadyLive || reopened) && d.caseId && { label: reopened ? "View the cancelled one" : "View what was sent", icon: FileJson, write: false, onClick: () => setShowSent(true) },
  ];

  const notes = [
    d.send.error && { tone: "bad", text: `Not sent: ${d.send.error} Fix it and resend. Draft kept.` },
    gate.error && { tone: "bad", text: gate.error },
    preauthAlreadyLive && {
      tone: "info",
      text: `A pre-auth has already been sent${lock.movedOnLabel ? ` and the case has moved on to ${lock.movedOnLabel}` : ""}. ${leg === "submitting" ? "It can be changed once the payer answers." : d.error ? "" : "This form is rebuilt from current records, not what was sent."}`,
      action: lock.movedOnTo ? { label: `Go to ${lock.movedOnLabel}`, onClick: () => navigate(`../${lock.movedOnTo}`) } : null,
    },
    reopened && !locked && { tone: "info", text: "The last pre-auth was cancelled. Change what you need and send it again as a new request." },
    lock.viewOnly && { tone: "info", text: lock.reason },
  ];

  const draft = d.draft;
  const accommodation = draft?.accommodation || {};
  const opd = draft?.visit_type === "opd";
  const known = {
    abha: draft?.patient?.abha,
    member_id: draft?.patient?.member_id,
    dob: draft?.patient?.dob,
    admission_date: draft?.admission_date,
    discharge_date: draft?.discharge_date,
    policy_number: draft?.policy_number,
  };
  const resetLink = (edited, onReset) =>
    edited && !locked && !preauthAlreadyLive ? (
      <span className="cv-card-tools">
        <button type="button" className="cv-link" onClick={onReset}>
          Reset to hospital record
        </button>
      </span>
    ) : null;

  return (
    <>
      <CaseStep
        ctx={ctx}
        verdict={
          <Verdict
            ctx={ctx}
            chip={chip[0]}
            chipTone={chip[1]}
            summary={
              draft && (
                <>
                  <strong>{formatMoney(d.effectiveTotal)}</strong> asked for · {d.displayItems.length} {d.displayItems.length === 1 ? "treatment" : "treatments"}
                  {d.edited.items ? " · edited" : ""}
                  {d.editsSaved ? " · edits saved on this browser" : ""}
                </>
              )
            }
            notes={notes}
            primary={primary}
            secondary={secondary}
          />
        }
        checklist={groups}
        open={open}
        onOpen={pane.openItem} moves={pane.moves}
        checklistLabel="Pre-auth checklist"
        loading={d.loading}
        loadingText="Building the pre-auth draft…"
        error={d.error}
        onRetry={d.reload}
        paneRef={pane.paneRef}
        sendStep
        extraTodo={fixes}
        fhir={{ caseId: d.caseId, type: "preauth", sentId: preauthAlreadyLive ? LATEST_SENT : null, asks: d.asks, answer: leg }}
      >
        <Pane id="verify">
          <CheckNotes checks={d.planToFix.filter((c) => c.kind === "abha_missing")} />
          <BiometricCard
            caseId={d.caseId}
            stage="Preauth"
            readOnly={locked || preauthAlreadyLive}
            onCard={setBiometric}
            onVerified={() => {
              pane.setPicked("verify");
              d.refreshAsks();
            }}
          />
        </Pane>

        {d.patientContextMissing.length > 0 && (
          <Pane id="details">
            <PatientDetailsForm
              key={d.patientContextMissing.join("|")}
              claimId={draft?.claim_id || claim_id}
              cashlessCaseId={cashless_case_id}
              missingFields={d.patientContextMissing}
              known={known}
              locked={locked || preauthAlreadyLive}
              onResolved={(remaining) => {
                d.setMissingFields(remaining);
                if (remaining.length === 0) d.reload();
              }}
            />
          </Pane>
        )}

        <Pane id="admission">
          <CheckNotes checks={d.routedChecks.admission} />
          {opd ? (
          <section className="cv-card" aria-label="OPD visit">
            <div className="cv-card-head">
              <h2 className="cv-card-title">OPD visit</h2>
              <span className="cv-card-meta">From the hospital records.</span>
            </div>
            <div className="cv-card-body cv-cols">
              <div>
                <div className="cv-kv"><span>Visit date</span><span>{draft?.admission_date ? formatDate(draft.admission_date) : "—"}</span></div>
                <div className="cv-kv"><span>Visit type</span><span>Out-patient</span></div>
              </div>
              <div>
                <div className="cv-kv"><span>Priority</span><span>{draft?.urgent ? "Urgent" : "Routine"}</span></div>
                <div className="cv-kv"><span>{draft?.newborn ? "Parent's member ID" : "Member ID"}</span><span className="cv-mono">{draft?.patient?.member_id || draft?.newborn?.parent_member_id || "—"}</span></div>
              </div>
            </div>
          </section>
          ) : (
          <section className="cv-card" aria-label="Admission">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Admission</h2>
              <span className="cv-card-meta">From the hospital records.</span>
            </div>
            <div className="cv-card-body cv-cols">
              <div>
                <div className="cv-kv"><span>Admission</span><span>{draft?.admission_date ? formatDate(draft.admission_date) : "—"}</span></div>
                <div className="cv-kv"><span>Discharge</span><span>{draft?.discharge_date ? formatDate(draft.discharge_date) : "Not discharged"}</span></div>
                <div className="cv-kv"><span>Encounter</span><span>{draft?.inpatient === false ? "Out-patient" : "In-patient"}</span></div>
                <div className="cv-kv"><span>Admission type</span><AdmissionTypeField caseId={d.caseId} value={draft?.admission_type} locked={locked || preauthAlreadyLive} onSaved={d.reload} /></div>
                <div className="cv-kv"><span>{draft?.newborn ? "Parent's member ID" : "Member ID"}</span><span className="cv-mono">{draft?.patient?.member_id || draft?.newborn?.parent_member_id || "—"}</span></div>
              </div>
              <div>
                <div className="cv-kv"><span>Ward</span><span>{accommodation.ward || "—"}</span></div>
                <div className="cv-kv"><span>Specialty</span><span>{accommodation.specialty || "—"}</span></div>
                <div className="cv-kv"><span>Room</span><span>{accommodation.room || "—"}</span></div>
                <div className="cv-kv"><span>Bed</span><span className="cv-mono">{accommodation.bed_code || "—"}</span></div>
              </div>
            </div>
          </section>
          )}
        </Pane>

        <Pane id="diagnosis">
          <CheckNotes checks={d.routedChecks.diagnosis} />
          <section className="cv-card" aria-label="Diagnosis">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Diagnosis</h2>
              <span className="cv-card-meta">From hospital records. Edit if needed.</span>
              {resetLink(d.edited.diagnoses, d.resetDiagnoses)}
            </div>
            <DiagnosesEditor
              diagnoses={d.displayDiagnoses}
              outpatient={opd}
              locked={locked || preauthAlreadyLive}
              onChange={d.updateDiagnosis}
              onPick={d.pickDiagnosis}
              onPrimary={d.setPrimaryDiagnosis}
              onAdd={d.addDiagnosis}
              onRemove={d.removeDiagnosis}
            />
          </section>
        </Pane>

        <Pane id="justification">
          <CheckNotes checks={d.routedChecks.justification} />
          <section className="cv-card" aria-label="Reason for treatment">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Reason for treatment</h2>
              <span className="cv-card-meta">Fuller notes mean fewer payer queries.</span>
            </div>
            <ClinicalNotes draft={draft} leg="pre-auth" />
          </section>
        </Pane>

        <Pane id="team">
          <section className="cv-card" aria-label="Treating team">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Treating team</h2>
              {d.teamMissingReg > 0 && <span className="cv-chip is-warn">{d.teamMissingReg} without a registration number</span>}
              {resetLink(d.edited.careTeam, d.resetCareTeam)}
            </div>
            {d.displayCareTeam.length > 0 ? (
              <fieldset className="cv-tw cv-in-card cv-plain" disabled={locked || preauthAlreadyLive}>
                <table>
                  <thead>
                    <tr>
                      <th>Doctor</th>
                      <th>Speciality</th>
                      <th>Registration no.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.displayCareTeam.map((doc, i) => (
                      <tr key={doc.doc_id || i}>
                        <td><input className="cv-ctl cv-ctl-fill" aria-label="Doctor name" value={doc.doc_name || ""} onChange={(e) => d.updateCareTeamMember(i, "doc_name", e.target.value)} /></td>
                        <td><input className="cv-ctl cv-ctl-fill" aria-label="Speciality" value={doc.speciality_display || doc.speciality || ""} onChange={(e) => d.updateCareTeamMember(i, "speciality_display", e.target.value)} /></td>
                        <td><input className="cv-ctl cv-ctl-fill cv-mono" aria-label="Registration number" placeholder="Required" value={doc.registration_no || ""} onChange={(e) => d.updateCareTeamMember(i, "registration_no", e.target.value)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </fieldset>
            ) : (
              <div className="cv-card-intro">No treating doctor recorded. Ask the ward to add one.</div>
            )}
          </section>
        </Pane>

        {draft?.discharge_summary && (
          <Pane id="discharge">
            <section className="cv-card" aria-label="Discharge summary">
              <div className="cv-card-head">
                <h2 className="cv-card-title">Discharge summary</h2>
              </div>
              <div className="cv-card-body">
                <div className="cv-kv"><span>Condition</span><span>{draft.discharge_summary.condition || "—"}</span></div>
                <div className="cv-kv"><span>Advice</span><span>{draft.discharge_summary.advice || "—"}</span></div>
                <div className="cv-kv"><span>Follow-up</span><span>{draft.discharge_summary.followup_on ? formatDate(draft.discharge_summary.followup_on) : "—"}</span></div>
              </div>
            </section>
          </Pane>
        )}

        <Pane id="lines">
          <CheckNotes checks={d.routedChecks.lines} />
          {!(draft?.treatment?.length > 0) && <CheckNotes checks={splitChecks(d.planToFix, []).shared} />}
          <WithHisRecord visit={ctx.caseRecord?.visit}>
          <section className="cv-card" aria-label="Treatment and cost">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Treatment and cost</h2>
              {d.edited.items && <span className="cv-card-meta">Edited. Amount recalculated.</span>}
              {resetLink(d.edited.items, d.resetItems)}
            </div>
            {d.unbilledProcedures.length > 0 && (
              <div className="cv-card-intro">Procedures not billed as a line: {d.unbilledProcedures.map((p) => `${p.name}${p.code ? ` (${p.code})` : ""}`).join(", ")}</div>
            )}
            {d.notedProcedures.length > 0 && (
              <div className="cv-card-intro">Also in the doctor's notes: {d.notedProcedures.map((p) => p.name).join(", ")}.</div>
            )}
            {draft?.treatment?.length > 0 ? (
              <>
                <div className="cv-card-intro">
                  Billed by package at plan rates.
                  {!locked && !preauthAlreadyLive && (
                    <>
                      {" "}
                      <button type="button" className="cv-pick" onClick={() => navigate("../prep", { state: { changePackages: true } })}>Change packages</button>
                    </>
                  )}
                </div>
                {draft.treatment_missing?.length > 0 && (
                  <div className="cv-notice is-bad">
                    The payer's plan no longer lists {draft.treatment_missing.join(", ")}. Choose the package again on the Eligibility step before sending.
                  </div>
                )}
                <PackageLines lines={draft.treatment} checks={live && !locked ? d.planRuleChecks : []} />
                {ctx.caseRecord?.package_money && (
                  <div className="cv-card-body">
                    <PackageMoneyLine money={ctx.caseRecord.package_money} note />
                  </div>
                )}
              </>
            ) : (
              <LinesEditor items={d.displayItems} total={d.effectiveTotal} unspecifiedCodes={d.unspecifiedCodes} onPick={d.pickItemCode} locked={locked || preauthAlreadyLive} onChange={d.updateItem} />
            )}
          </section>
          </WithHisRecord>
        </Pane>

        <Pane id="plan">
          <section className="cv-card" aria-label="Plan rules">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Plan rules</h2>
            </div>
            <div className="cv-card-body">
              {d.planRuleChecks.length === 0 && <div className="cv-card-meta">{d.admissibility?.status === "checked" ? "Nothing to look at." : "This draft has not been checked against a plan."}</div>}
              {PLAN_GROUPS.map(([level, title]) => {
                const items = d.planRuleChecks.filter((c) => c.level === level);
                if (!items.length) return null;
                return (
                  <div key={level} className="cv-plan-group">
                    <div className="cv-plan-group-title">{title}</div>
                    {items.map((c, i) => (
                      <div key={`${c.kind}-${i}`} className={`cv-plan-check is-${c.level}`}>
                        {plainText(c.message)}
                      </div>
                    ))}
                  </div>
                );
              })}
              {d.admissibility?.exclusions?.length > 0 && <div className="cv-card-meta cv-sub-note-top">Excluded by the plan: {d.admissibility.exclusions.join("; ")}.</div>}
            </div>
          </section>
        </Pane>

        <Pane id="asks">
          <PayerAsks
            caseId={d.caseId}
            stage="preauth"
            asks={draft?.payer_asks}
            documents={d.docs}
            readOnly={locked || preauthAlreadyLive}
            onAttach={d.documents.attachAsk}
            onFormsChange={d.setAskForms}
            reloadKey={d.asksReload}
            cyclic={!!biometric?.cyclic}
          />
        </Pane>

        <Pane id="files">
          {(locked || preauthAlreadyLive) && <SentFiles caseId={d.caseId} stage="preauth" />}
          <section className="cv-card" aria-label="Other files">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Other files</h2>
              <span className="cv-card-meta">Sent with the pre-auth. Reloading drops files.</span>
            </div>
            <div className="cv-card-body">
              <DocumentChecklist
                documents={d.otherDocs}
                onUpload={(doc, uploaded) => d.documents.attach(d.docs.indexOf(doc), uploaded)}
                onAddDocument={d.documents.addCustom}
                onRenameDocument={(i, name) => d.documents.rename(d.docs.indexOf(d.otherDocs[i]), name)}
                onRemoveDocument={(i) => d.documents.remove(d.docs.indexOf(d.otherDocs[i]))}
                onFetchRecord={(i) => d.documents.attachRecord(d.docs.indexOf(d.otherDocs[i]))}
                onDetachRecord={(i) => d.documents.detachRecord(d.docs.indexOf(d.otherDocs[i]))}
                readOnly={locked || preauthAlreadyLive}
                hideSummary
              />
            </div>
          </section>
        </Pane>
      </CaseStep>

      <SendGateModal gate={gate} busy={d.send.busy} sendError={d.send.error} />

      <ReviewSendModal
        open={review}
        sendLabel="Send pre-auth"
        ctx={ctx}
        facts={[
          ["Policy", draft?.policy_number],
          ["Treatments", d.displayItems.length],
          ["Asking for", formatMoney(d.effectiveTotal)],
        ]}
        rows={[...fixes, ...rows]}
        error={d.send.error}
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

      <DropToAttach enabled={!locked && !preauthAlreadyLive && !d.loading && !d.error} documents={d.documents} />

      <FhirBundleModal open={showSent} onClose={() => setShowSent(false)} cashlessCaseId={d.caseId} transactionType="preauth" />
    </>
  );
}
