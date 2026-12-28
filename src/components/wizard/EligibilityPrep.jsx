import { lateAdmissionNote, admissionDeadlineNote } from "../registry/registryUtil";
import BackButton from "../ui/BackButton";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { NextStep, Tip } from "../ui/Common";
import { formatDate, formatMoney, plainName } from "../../lib/format.js";
import { STEP_FORWARD_LABEL, preauthStanding } from "../case/frame/caseStages";
import { eligibilityBeneficiaries, eligibilityRequirements } from "../../domain/caseStatus";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { useEligibility } from "../../hooks/workflow/useEligibility";
import { useCasePane } from "../case/step/useCasePane";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import BiometricCard from "../case/policy/BiometricCard";
import PlanCard from "../eligibility/PlanCard";
import PayerAnswer from "../eligibility/EligibilityResponses";
import Members from "../eligibility/Members";
import FormDrawer from "../eligibility/FormDrawer";
import PlannedTreatment from "../eligibility/PlannedTreatment";
import { checkRows, packageFlag } from "../case/step/planChecks";
import { yes, tiersOf, implantNeeded, parentsOf, implantsOf, allowedOf, cyclesOf, packageChoice, byPackage, packageRow, pickBarred, limitAsk, rulesOf, tierAsk } from "../eligibility/packageChoice";
import { WithHisRecord } from "../eligibility/HisRecord";
import { CHECK_NAMES, deriveChecks } from "../eligibility/checks";
import { planState } from "../eligibility/planProfile";
import { buildChecklist, firstOpen } from "../eligibility/checklist";
import ReviewSendModal from "../case/step/ReviewSendModal";

const ELIGIBILITY_TIPS = {
  "Waiting for the plan": ["Next, the checks go out by themselves.", "Plans take minutes. PMJAY can take an hour."],
  "Waiting for the payer": ["This page updates itself.", "No answer in an hour? Send again from More."],
  Eligible: ["Next, build the pre-auth.", "Check the patient and package before sending."],
  "Not eligible": ["Often a wrong member ID or expired policy."],
  "Check refused": ["Often a wrong member ID or missing package."],
  "Checks complete": ["Ask the payer to confirm, or treat as cash."],
};

const FAILED_PLAN = new Set(["refused", "unreachable", "no_plan", "no_packages"]);
const CARD_ASKS = new Set(["tier_missing", "implant_missing", "parent_package_missing"]);

export default function EligibilityPrep({ ctx }) {
  const navigate = useNavigate();
  const { patient, caseState } = ctx;
  const { payer, policy, cashless_case_id: caseId } = caseState;
  const lock = useCaseLock(ctx, "prep");
  const e = useEligibility(ctx);
  const full = e.full;
  const [openForm, setOpenForm] = useState(null);
  const [biometric, setBiometric] = useState(null);
  const [picked, setPicked] = useState(null);
  const changePackages = !!useLocation().state?.changePackages;
  const [editing, setEditing] = useState(changePackages);
  const [review, setReview] = useState(null);
  const [implantFor, setImplantFor] = useState("");
  const pane = useCasePane(changePackages ? "treatment" : null);

  const noWayToPrepare = !caseId && (!payer || !policy);
  useEffect(() => {
    if (patient && noWayToPrepare) navigate("../payer", { replace: true });
  }, [patient, noWayToPrepare, navigate]);

  const movedOn = e.movedOn;
  const movedOnLabel = movedOn ? STEP_FORWARD_LABEL[movedOn] : null;
  const locked = lock.viewOnly || lock.settled || !!movedOn;

  const isComplete = full?.status === "complete";
  const isPartial = full?.status === "partial";
  const isPending = full?.status === "pending";
  const isFailed = full?.status === "failed";
  const benefitsTimedOut = isPartial && full?.next_actions?.includes("prepare_preauth");
  const needsResubmit = (isPartial || isPending) && full?.next_actions?.includes("resubmit");
  const isStalePending = isPending && needsResubmit;
  const needsRetry = isFailed && full?.next_actions?.includes("retry");
  const nextActionsAllow = full?.next_actions?.includes("prepare_preauth") && (isComplete || isPartial);

  const plan = full?.insurance_plan;
  const state = planState(plan);
  const checks = deriveChecks(full?.coverage_eligibility, benefitsTimedOut);
  const checksWaiting = !!checks && [checks.validation, checks.benefits, checks.auth].some((c) => c?.state === "pending" && c?.sub?.status !== "not_found");
  const stalled = needsResubmit && !isStalePending && !checksWaiting && !e.polling;
  const waitingOn = checks?.waitingOn || null;
  const planFailed = waitingOn === "plan" && FAILED_PLAN.has(state.key);
  const packageCoded = full?.eligibility_items === "plan_packages";
  const packagesOpen = packageCoded && state.key === "ready" && !locked;
  const canChange = packagesOpen && !!full?.next_actions?.includes("change_package");
  const held = byPackage((full?.treatment || []).filter((line) => line.status !== "rejected")).map((line) => ({
    code: line.code,
    name: line.display || line.code,
    category: line.category_code || undefined,
    modifier_code: line.modifier_code || "",
    tiers: line.modifier_code ? [{ code: line.modifier_code, label: line.modifier_display || line.modifier_code, rate: line.unit_price }] : tiersOf(e.plannedPackages[String(line.code)]),
    unspecified: !!line.unspecified,
    kind: line.kind,
    needsImplant: line.kind !== "Implant" && implantNeeded(e.plannedPackages[String(line.code)]),
    parents: parentsOf(e.plannedPackages[String(line.code)]),
    implantCodes: implantsOf(e.plannedPackages[String(line.code)]),
    allowed: allowedOf(e.plannedPackages[String(line.code)]),
    cycles: cyclesOf(e.plannedPackages[String(line.code)]),
    ...rulesOf(e.plannedPackages[String(line.code)]),
    cyclic: !!line.cyclic || yes(e.plannedPackages[String(line.code)]?.conditions?.CyclicProcedure),
    quantity: line.quantity ?? 1,
    typed: !!line.unspecified,
    amount: line.unspecified ? line.unit_price : undefined,
    rate: line.unit_price,
  }));
  const chosen = picked ?? held;
  const tierMissing = chosen.filter((p) => p.tiers?.length > 0 && !p.modifier_code);
  const quantityAsk = limitAsk(chosen);
  const showTier = () => {
    pane.setPicked("treatment");
    setTimeout(() => {
      const box = document.querySelector(`[data-tier="${tierMissing[0]?.code}"]`);
      if (!box) return;
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.classList.remove("is-flash");
      void box.offsetWidth;
      box.classList.add("is-flash");
      box.querySelector("button, select")?.focus({ preventScroll: true });
    }, 80);
  };
  const implantMissing = chosen.filter((p) => p.needsImplant && !chosen.some((i) => i.kind === "Implant" && (p.implantCodes?.includes(String(i.code).toUpperCase()) || i.parents?.includes(String(p.code).toUpperCase()))));
  const findImplant = (code) => {
    setImplantFor(code ? String(code) : "");
    pane.setPicked("treatment");
  };
  const choosing = packagesOpen && (!!full?.next_actions?.includes("choose_package") || (canChange && (editing || picked !== null || tierMissing.length > 0)));
  const packageAsk = tierMissing.length ? tierAsk(tierMissing) : quantityAsk ? quantityAsk : implantMissing.length ? `Add an implant for ${implantMissing.map((p) => p.code).join(", ")}.` : null;
  const failedReady = needsRetry && !(choosing && packageAsk);
  const setChosen = (change) => setPicked((prev) => change(prev ?? held));
  const canSendNow = !!full?.next_actions?.includes("send_eligibility") && !locked;
  const chosenCodes = new Set(chosen.map((p) => String(p.code)));
  const choosePackage = (benefit) => {
    setChosen((prev) => (prev.some((p) => String(p.code) === String(benefit.code)) ? prev : [...prev, packageChoice(benefit)]));
    pane.setPicked("treatment");
  };
  const ruleChecks = locked || picked !== null ? [] : (full?.plan_checks || []).filter((c) => !choosing || !CARD_ASKS.has(c.kind));
  const openPackages = () => {
    if (canChange) setEditing(true);
    pane.setPicked("treatment");
  };
  const choice = {
    active: choosing,
    checks: ruleChecks,
    chosen,
    sending: e.sendChecks.busy,
    onRemove: (code) => setChosen((prev) => prev.filter((p) => String(p.code) !== String(code))),
    onBrowse: () => pane.setPicked("plan"),
    blocked: (benefit) => pickBarred(benefit, chosen),
    implantFor,
    implantMissing: new Set(implantMissing.map((p) => String(p.code))),
    onFindImplant: findImplant,
    onChoose: (benefit) => choosePackage(benefit),
    onEdit: (code, patch) => setChosen((prev) => prev.map((p) => (String(p.code) === String(code) ? { ...p, ...patch } : p))),
    onSend: () =>
      e.sendChecks.run(chosen.map(packageRow)).then((res) => {
        if (!res) return res;
        setPicked(null);
        setEditing(false);
        return res;
      }),
  };
  const inforce = checks?.inforce;
  const visit = full?.visit || null;
  const searchTerms = [...(visit?.procedures || []), ...(visit?.diagnoses || []), visit?.diagnosis]
    .map((t) => String(t || "").trim())
    .filter((t, i, a) => t.length >= 2 && a.indexOf(t) === i)
    .slice(0, 8);
  const startQuery = searchTerms[0] || "";
  const notInForce = inforce === false;
  const canProceed = nextActionsAllow && !notInForce;

  const closed = !!ctx.caseClosed || full?.status === "closed";
  const admission = { started_at: full?.stay?.admitted_at, visit_type: full?.stay?.visited_at ? "opd" : "ipd" };
  const lateNote = lateAdmissionNote(admission, full?.admission_days_allowed);
  const deadlineNote = !["none", undefined, null].includes(full?.legs?.preauth) || movedOn ? null : admissionDeadlineNote(admission, full?.admission_days_allowed);
  const refused = checks ? ["validation", "benefits", "auth"].map((id) => [CHECK_NAMES[id], checks[id]]).filter(([, check]) => check.state === "error") : [];
  const refusedChecks = refused.map(([name]) => name);
  const failedNames = refusedChecks.length ? `Failed: ${refusedChecks.join(", ")}. ` : "";
  const refusedReason = refused.flatMap(([, check]) => check.sub?.errors || []).map((err) => err?.message || err?.code).find(Boolean) || null;
  const coverText = inforce ? "Policy in force." : checks?.validation.state === "pending" && checks.validation.sub && checks.validation.sub.status !== "not_found" ? "Cover check with the payer." : checks?.validation.sub?.status === "not_found" ? "Policy not checked yet." : "Plan loaded.";
  const canRerunNow = !lock.settled && !lock.viewOnly && !preauthStanding(full?.legs) && !e.polling && (isComplete || isFailed || needsResubmit || isPartial);
  const verdict = closed
    ? full?.status === "closed"
      ? { tone: "todo", label: "Closed", text: "Case closed. Reopen to continue." }
      : { tone: "todo", label: "Read-only", text: `${lock.reason} Shown as last checked.` }
    : failedReady
    ? { tone: "bad", label: "Check failed", text: `${failedNames}${full?.prepare_error?.message || "Couldn't send the request."}`, next: canRerunNow ? "Send again. Still failing? Check the policy." : undefined }
    : choosing && !notInForce
      ? { tone: "todo", label: "Choose the package", text: `${needsRetry ? failedNames || "The last check failed. " : ""}${coverText} ${packageAsk || (chosen.length ? "Send the checks." : "Choose a package on Treatment.")}` }
      : planFailed || (waitingOn === "plan" && isStalePending)
        ? {
            tone: "warn",
            label: planFailed ? "Plan not loaded" : "No plan from the payer",
            text: planFailed ? "The payer's plan could not be loaded. Checks not sent." : "No plan from the payer yet. Checks not sent.",
            next: packageCoded ? "Fetch the plan again." : "Fetch the plan again, or send without it from More.",
          }
        : waitingOn === "plan"
          ? { tone: "info", label: "Waiting for the plan", text: "Checks go out once the plan arrives." }
          : isStalePending
      ? { tone: "warn", label: "No answer from the payer", text: "The request may have been lost.", next: "Send again. No answer? Call the payer." }
      : stalled && !choosing && refusedChecks.length === 0
        ? { tone: "warn", label: "Checks stalled", text: `Some checks didn't finish.${canRerunNow ? " Send them again." : ""}` }
      : notInForce
        ? { tone: "bad", label: "Not eligible", text: "Policy not in force.", next: "Choose another policy, or treat as cash." }
        : refusedChecks.length > 0
          ? {
              tone: "bad",
              label: "Check refused",
              text: `${failedNames}${refusedReason ? `The payer says: ${refusedReason}` : ""}`.trim(),
              next: canRerunNow ? "Open the failed check, fix it, then send again." : undefined,
            }
        : e.polling || isPending || checksWaiting
          ? { tone: "info", label: "Waiting for the payer", text: "Answers arrive in minutes. PMJAY can take an hour." }
          : inforce
            ? { tone: "ok", label: "Eligible", text: "Policy in force." }
            : isComplete
              ? { tone: "todo", label: "Checks complete", text: "Payer didn't confirm the policy." }
              : { tone: "todo", label: "Not confirmed", text: "Refresh for the latest answer." };

  const ce = full?.coverage_eligibility;
  const members = eligibilityBeneficiaries(ce);
  const requirements = eligibilityRequirements(ce);
  const chosenMemberId = caseState.beneficiaryMemberId || full?.beneficiary_member_id || (members.length === 1 ? members[0].member_id : null);
  const formTitle = (url) => e.planForms.find((f) => f.url === url)?.title;
  const procedures = e.procedures;
  const plannedCodes = new Set(procedures.map((p) => String(p.code)));
  const discovery = caseState.policy?.source === "discovery" ? caseState.policy : null;
  const canFetch = !lock.viewOnly && !lock.settled && !!(full?.child_id || patient?.child_id);
  const planResult = e.fetchPlan.result;
  const fetchResult = e.fetchPlan.error
    ? { tone: "is-bad", text: e.fetchPlan.error }
    : planResult?.message
      ? { tone: planResult.kind === "refused" ? "is-warn" : "is-info", text: planResult.message, code: planResult.code, id: planResult.id || planResult.pending }
      : null;
  const balance = checks?.wallet?.balance;
  const validTo = checks?.coverage?.benefit_period?.end;
  const facts = [balance != null && `${formatMoney(balance)} left`, validTo && `valid to ${formatDate(validTo)}`].filter(Boolean);

  const groups = buildChecklist({
    biometric,
    members,
    chosenId: chosenMemberId,
    newborn: full?.newborn,
    procedures,
    packages: e.plannedPackages,
    checks,
    requirements,
    plan,
    state,
    locked,
    choice,
    packageFlag: packageFlag(ruleChecks),
  });
  const blockers = groups.flatMap((g) => g.rows).filter((r) => r.blocks);

  const sentPackages = review?.withPackages ? chosen : [];
  const priceOf = (p) => {
    const tier = p.tiers?.find((t) => t.code === p.modifier_code);
    const unit = p.typed ? p.amount : (tier?.rate ?? p.rate);
    return unit != null && unit !== "" ? Number(unit) * (Number(p.quantity) > 0 ? Number(p.quantity) : 1) : null;
  };
  const packageTotal = sentPackages.reduce((sum, p) => sum + (priceOf(p) ?? 0), 0);
  const reviewRows = [
    ...sentPackages.map((p) => {
      const tier = p.tiers?.find((t) => t.code === p.modifier_code);
      const price = priceOf(p);
      return {
        id: `pkg-${p.code}`,
        tone: "ok",
        name: p.name && p.name !== p.code ? `${p.code} · ${plainName(p.name)}` : p.code,
        fact: [tier?.label, Number(p.quantity) > 1 && `× ${p.quantity}`, price != null && formatMoney(price)].filter(Boolean).join(" · "),
      };
    }),
    ...groups.flatMap((g) => g.rows).filter((r) => r.tone === "warn" && !r.ref),
  ];
  const member = members.find((m) => m.member_id === chosenMemberId);
  const askToSend = (run, withPackages = true, again = false) => setReview({ run, withPackages, again });
  const open = pane.picked || (choosing ? "treatment" : firstOpen(groups));

  const fetchPlanFirst = (planFailed || (waitingOn === "plan" && isStalePending)) && canFetch;
  const canResend = canRerunNow && picked === null && !fetchPlanFirst;
  const resendDue = canResend && !movedOn && tierMissing.length === 0 && (choosing ? needsRetry && chosen.length === 0 : needsRetry || stalled || isStalePending);
  const resendBeside = canResend && !movedOn && !resendDue && !choosing && tierMissing.length === 0 && refusedChecks.length > 0;
  const resend = {
    label: e.rerun.busy ? "Sending…" : "Send the checks again",
    busy: e.rerun.busy,
    busyLabel: "Sending…",
    onClick: tierMissing.length ? showTier : () => askToSend(e.rerun.run, chosen.length > 0, true),
  };
  const choosePackages = { label: "Choose the package", icon: ArrowRight, write: false, onClick: () => pane.setPicked("treatment") };

  const primary = closed
    ? undefined
    : movedOn
    ? { label: `Continue to ${movedOnLabel}`, icon: ArrowRight, write: false, onClick: () => navigate(`../${movedOn}`) }
    : fetchPlanFirst
      ? { label: "Fetch the plan again", icon: ArrowRight, busy: e.fetchPlan.busy, busyLabel: "Asking…", onClick: () => e.fetchPlan.run(true) }
    : resendDue
      ? { ...resend, icon: ArrowRight }
    : choosing && !notInForce
      ? chosen.length === 0
        ? choosePackages
        : { label: e.sendChecks.busy ? "Sending…" : failedReady ? "Send the checks again" : "Send the checks", icon: ArrowRight, disabled: e.sendChecks.busy, reason: packageAsk || undefined, onClick: tierMissing.length ? showTier : quantityAsk ? () => pane.setPicked("treatment") : implantMissing.length ? () => findImplant(implantMissing[0].code) : () => askToSend(choice.onSend) }
      : {
        label: "Continue to pre-auth",
        icon: ArrowRight,
        write: false,
        disabled: !canProceed || blockers.length > 0,
        toTodo: canProceed && blockers.length > 0,
        reason: notInForce
          ? "The payer reports this policy as not in force."
          : blockers.length
            ? `First: ${blockers.map((r) => r.name.toLowerCase()).join(", ")}.`
            : e.polling
              ? "Waiting for the payer's answer."
              : "The checks must finish first.",
        onClick: () => navigate("../review"),
      };

  const secondary = [resendDue && choosing && { ...choosePackages, icon: undefined }, resendBeside && resend];
  const more = [
    canSendNow && {
      label: e.sendChecks.busy ? "Sending…" : "Send the checks now, without the plan",
      busy: e.sendChecks.busy,
      onClick: () => askToSend(() => e.sendChecks.run(), false),
    },
    canResend && !resendDue && !resendBeside && !(choosing && chosen.length > 0) && resend,
  ];

  const notes = [
    verdict.next && { tone: "info", text: verdict.next },
    movedOn && { tone: "info", text: `Moved on to ${movedOnLabel}. Shown as last checked.` },
    lock.viewOnly && { tone: "info", text: lock.reason },
    fetchResult && waitingOn === "plan" && pane.picked !== "plan" && { tone: fetchResult.tone.replace("is-", ""), text: fetchResult.text },
    lateNote && !closed && !movedOn && { tone: "warn", text: lateNote },
    deadlineNote && !closed && { tone: "info", text: deadlineNote },
    e.rerun.error && { tone: "warn", text: e.rerun.error },
    e.sendChecks.error && { tone: "warn", text: e.sendChecks.error },
    e.refresh.error && { tone: "warn", text: e.refresh.error },
    e.pollError && { tone: "warn", text: `Check failed${e.polling ? ", retrying" : ""}: ${e.pollError}` },
  ];

  if (e.sumInsured) {
    const nums = e.sumInsured.match(/[\d,]+/g)?.map((n) => Number(n.replace(/,/g, "")));
    const estimated = nums?.[0];
    const limit = nums?.[1];
    return (
      <CaseStep
        ctx={ctx}
        verdict={<Verdict ctx={ctx} chip="Not eligible" chipTone="bad" summary="The estimated bill is above this policy's sum insured." />}
        checklist={[]}
        open="blocked"
        onOpen={() => {}}
      >
        <Pane id="blocked">
          <NextStep
            tone="bad"
            title="Estimated bill exceeds the policy's sum insured"
            actions={
              <button type="button" className="cv-btn is-primary" onClick={() => navigate("../payer")}>
                Choose a different policy
              </button>
            }
          >
            {estimated && limit ? `Bill ${formatMoney(estimated)} is over the ${formatMoney(limit)} cover.` : e.sumInsured} A cashless case cannot be opened on this policy for this bill.
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  if (e.error && !full) {
    const notAdmitted = e.error.toLowerCase().includes("inpatient-only");
    return (
      <CaseStep
        ctx={ctx}
        verdict={<Verdict ctx={ctx} chip={notAdmitted ? "Not admitted" : "Not started"} chipTone="warn" summary={notAdmitted ? "The patient is not admitted." : "The eligibility checks could not be started."} />}
        checklist={[]}
        open="error"
        onOpen={() => {}}
      >
        <Pane id="error">
          <NextStep
            tone="bad"
            title={notAdmitted ? "Patient is not admitted" : "Preparation failed"}
            actions={
              <>
                {!notAdmitted && (
                  <button type="button" className="cv-btn is-primary" onClick={e.retry}>
                    Try again
                  </button>
                )}
                <BackButton onClick={() => navigate(notAdmitted ? "/registry" : "../payer")}>{notAdmitted ? "Patient Registry" : "Back to policy"}</BackButton>
              </>
            }
          >
            {e.error}
          </NextStep>
        </Pane>
      </CaseStep>
    );
  }

  return (
    <>
      <CaseStep
        ctx={ctx}
        verdict={
          <Verdict
            ctx={ctx}
            chip={verdict.label}
            chipTone={verdict.tone}
            summary={verdict.tone === "ok" && facts.length ? facts.join(" · ") : verdict.text}
            notes={notes}
            primary={primary}
            secondary={secondary}
            more={more}
          >
            {(ELIGIBILITY_TIPS[verdict.label] || []).map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
          </Verdict>
        }
        checklist={groups}
        open={open}
        onOpen={pane.openItem} moves={pane.moves}
        checklistLabel="Eligibility checklist"
        loading={e.loading}
        loadingText="Starting the case and asking the payer for its plan…"
        paneRef={pane.paneRef}
        extraTodo={checkRows(ruleChecks, () => ({ act: canChange && !editing ? "Change packages" : "View", onClick: openPackages }), { blocks: false })}
      >
        <Pane id="verify">
          <BiometricCard key={full?.newborn ? "newborn" : "patient"} caseId={caseId} stage="Preauth" readOnly={locked} onCard={setBiometric} onVerified={() => pane.setPicked("verify")} />
        </Pane>
        <Pane id="who">
          {members.length > 0 ? (
            <Members
              members={members}
              chosenId={chosenMemberId}
              choosing={e.chooseMember.busy ? e.chooseMember.pendingArgs?.[0]?.member_id || true : null}
              onChoose={(member) => {
                pane.setPicked("who");
                e.chooseMember.run(member);
              }}
              canChoose={(members.length > 1 || !!full?.newborn) && !locked && !!caseId}
              newborn={full?.newborn || null}
              patientDob={patient?.dob}
              savingNewborn={e.setNewborn.busy}
              canEditNewborn={!locked && !!caseId}
              onNewborn={(next) => {
                pane.setPicked("who");
                e.setNewborn.run(next);
              }}
              error={e.chooseMember.error || e.setNewborn.error}
            />
          ) : (
            <section className="cv-card" aria-label="Who is admitted">
              <div className="cv-card-head">
                <h2 className="cv-card-title">Who is admitted</h2>
              </div>
              <div className="cv-card-intro">Not listed yet. Shown when the payer answers.</div>
            </section>
          )}
        </Pane>
        <Pane id="treatment">
          <WithHisRecord visit={choosing ? null : visit}>
          <PlannedTreatment
            procedures={procedures}
            packages={e.plannedPackages}
            checks={checks}
            source={full?.procedures?.source}
            planReady={state.key === "ready"}
            choice={choice}
            treatment={full?.treatment}
            ruleChecks={ruleChecks}
            money={full?.package_money}
            onChange={canChange && !editing ? () => setEditing(true) : undefined}
            visit={visit}
            plan={plan}
            planCorrelationId={state.key === "ready" ? plan?.correlation_id : null}
            startQuery={startQuery}
            searchTerms={searchTerms}
          />
          </WithHisRecord>
        </Pane>
        <Pane id="plan">
          <PlanCard
            key={choosing ? "choose" : "view"}
            startTab={choosing ? "packages" : "overview"}
            onChoose={choosing ? choosePackage : undefined}
            startQuery={startQuery}
            chosenCodes={chosenCodes}
            plan={plan}
            state={state}
            plannedCodes={plannedCodes}
            forms={e.planForms}
            canFetch={canFetch}
            sending={e.fetchPlan.busy}
            fetchResult={fetchResult}
            onFetch={() => e.fetchPlan.run(state.key !== "not_requested")}
            onOpenForm={setOpenForm}
          />
        </Pane>
        {["validation", "benefits", "auth"].map((id) => (
          <Pane key={id} id={id}>
            <PayerAnswer id={id} checks={checks} requirements={requirements} discovery={discovery} formTitle={formTitle} onOpenForm={e.planCorrelationId ? setOpenForm : null} />
          </Pane>
        ))}
      </CaseStep>

      <ReviewSendModal
        open={!!review}
        sendLabel="Send the checks"
        ctx={ctx}
        facts={[
          ["Policy", full?.policy_number || caseState.policy?.policy_number],
          ["Member", member ? member.name || member.member_id : chosenMemberId],
          ["Packages", review?.withPackages ? sentPackages.length || null : review?.again ? "None chosen yet" : "None, sent without the plan"],
          ["Package total", sentPackages.length > 0 && packageTotal > 0 ? formatMoney(packageTotal) : null],
        ]}
        rows={reviewRows}
        error={review?.again ? e.rerun.error : e.sendChecks.error}
        onCancel={() => setReview(null)}
        onConfirm={async () => {
          if (await review?.run?.()) setReview(null);
        }}
      />

      <FormDrawer correlationId={e.planCorrelationId} url={openForm} onClose={() => setOpenForm(null)} />
    </>
  );
}
