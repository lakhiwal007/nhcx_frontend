import BackButton from "../ui/BackButton";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { NextStep, Tip } from "../ui/Common";
import { formatDate, formatMoney } from "../../lib/format.js";
import { STEP_FORWARD_LABEL } from "../case/frame/caseStages";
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
import { WithHisRecord } from "../eligibility/HisRecord";
import { deriveChecks } from "../eligibility/checks";
import { planState } from "../eligibility/planProfile";
import { buildChecklist, firstOpen } from "../eligibility/checklist";
import ReviewSendModal from "../case/step/ReviewSendModal";

const yes = (v) => /^(y|yes|true|1)$/i.test(String(v ?? "").trim());

const tiersOf = (benefit) => (benefit?.extras || []).filter((x) => x.code && Number(x.rate) > 0 && /strat/i.test(`${x.type || ""} ${x.code}`)).map((x) => ({ code: x.code, label: x.label || x.code, rate: Number(x.rate) }));

const parentsOf = (benefit) => String(benefit?.conditions?.ParentProcedure || "").toUpperCase().split(/[ ,]+/).filter((c) => c && c !== "NA");

const implantsOf = (benefit) => (benefit?.extras || []).filter((x) => /implant/i.test(String(x.type || "")) && x.code).map((x) => String(x.code).toUpperCase());

const cyclesOf = (benefit) => {
  if (!yes(benefit.conditions?.CyclicProcedure)) return null;
  const max = Number.parseInt(benefit.conditions?.MaximumCyclesAllowed, 10);
  return max > 0 ? max : null;
};

const allowedOf = (benefit) => {
  if (!benefit || yes(benefit.conditions?.CyclicProcedure)) return null;
  const max = Number.parseInt(benefit.conditions?.QuantityAllowed, 10);
  return max > 0 ? max : null;
};

const packageChoice = (benefit) => ({
  code: benefit.code,
  name: benefit.display || benefit.code,
  category: benefit.category_code || undefined,
  modifier_code: "",
  tiers: tiersOf(benefit),
  unspecified: yes(benefit.conditions?.Unspecified) || /^[A-Z]{2}(U100|215)$/i.test(String(benefit.code)),
  kind: benefit.kind,
  needsImplant: benefit.kind !== "Implant" && yes(benefit.conditions?.ImplantApplicable),
  parents: parentsOf(benefit),
  implantCodes: implantsOf(benefit),
  cycles: cyclesOf(benefit),
  cyclic: yes(benefit.conditions?.CyclicProcedure),
  allowed: allowedOf(benefit),
  quantity: cyclesOf(benefit) || 1,
  typed: yes(benefit.conditions?.Unspecified) || /^[A-Z]{2}(U100|215)$/i.test(String(benefit.code)) || (benefit.kind === "Implant" && !(Number(benefit.rate) > 0)),
  rate: benefit.rate,
});

const byPackage = (lines) =>
  lines.reduce((acc, line) => {
    const same = acc.find((held) => held.code === line.code);
    if (!same) return [...acc, { ...line }];
    same.quantity = Number(same.quantity ?? 1) + Number(line.quantity ?? 1);
    return acc;
  }, []);

const packageRow = (p) => ({
  code: p.code,
  name: p.name,
  ...(p.category ? { category: p.category } : {}),
  ...(p.modifier_code ? { modifier_code: p.modifier_code } : {}),
  ...(Number(p.quantity) > 1 ? { quantity: Number(p.quantity) } : {}),
  ...(p.typed && Number(p.amount) > 0 ? { amount: Number(p.amount) } : {}),
});

const ELIGIBILITY_TIPS = {
  "Waiting for the plan": ["Next, the checks go out by themselves.", "Plans take minutes. PMJAY can take an hour."],
  "Waiting for the payer": ["This page updates itself.", "No answer in an hour? Send again from More."],
  Eligible: ["Next, build the pre-auth.", "Check the patient and package before sending."],
  "Not eligible": ["Often a wrong member ID or expired policy."],
  "Check refused": ["Often a wrong member ID or missing package."],
  "Checks complete": ["Ask the payer to confirm, or treat as cash."],
};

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
  const [editing, setEditing] = useState(false);
  const [review, setReview] = useState(null);
  const [implantFor, setImplantFor] = useState("");
  const pane = useCasePane();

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
    needsImplant: line.kind !== "Implant" && yes(e.plannedPackages[String(line.code)]?.conditions?.ImplantApplicable),
    parents: parentsOf(e.plannedPackages[String(line.code)]),
    implantCodes: implantsOf(e.plannedPackages[String(line.code)]),
    allowed: allowedOf(e.plannedPackages[String(line.code)]),
    cyclic: !!line.cyclic || yes(e.plannedPackages[String(line.code)]?.conditions?.CyclicProcedure),
    quantity: line.quantity ?? 1,
    typed: !!line.unspecified,
    amount: line.unspecified ? line.unit_price : undefined,
    rate: line.unit_price,
  }));
  const chosen = picked ?? held;
  const tierMissing = chosen.filter((p) => p.tiers?.length > 0 && !p.modifier_code);
  const overAllowed = chosen.filter((p) => p.allowed && Number(p.quantity) > p.allowed);
  const quantityAsk = overAllowed.length ? `Change the quantity of ${overAllowed.map((p) => p.code).join(", ")} to ${overAllowed[0].allowed}.` : null;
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
  const setChosen = (change) => setPicked((prev) => change(prev ?? held));
  const canSendNow = !!full?.next_actions?.includes("send_eligibility") && !locked;
  const chosenCodes = new Set(chosen.map((p) => String(p.code)));
  const choosePackage = (benefit) => {
    setChosen((prev) => (prev.some((p) => String(p.code) === String(benefit.code)) ? prev : [...prev, packageChoice(benefit)]));
    pane.setPicked("treatment");
  };
  const choice = {
    active: choosing,
    chosen,
    sending: e.sendChecks.busy,
    onRemove: (code) => setChosen((prev) => prev.filter((p) => String(p.code) !== String(code))),
    onBrowse: () => pane.setPicked("plan"),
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
  const refused = checks ? [["policy", checks.validation], ["benefits", checks.benefits], ["authorisation", checks.auth]].filter(([, check]) => check.state === "error") : [];
  const refusedChecks = refused.map(([name]) => name);
  const refusedReason = refused.flatMap(([, check]) => check.sub?.errors || []).map((err) => err?.message || err?.code).find(Boolean) || null;
  const coverText = inforce ? "Policy in force." : checks?.validation.state === "pending" && checks.validation.sub && checks.validation.sub.status !== "not_found" ? "Cover check with the payer." : checks?.validation.sub?.status === "not_found" ? "Policy not checked yet." : "Plan loaded.";
  const verdict = closed
    ? { tone: "todo", label: "Closed", text: "Case closed. Reopen to continue." }
    : needsRetry
    ? { tone: "bad", label: "Check failed", text: full?.prepare_error?.message || "Couldn't send the request.", next: "Send again. Still failing? Check the policy." }
    : choosing && !notInForce
      ? { tone: "todo", label: "Choose the package", text: `${coverText} ${tierMissing.length ? `Choose a ward tier for ${tierMissing.map((p) => p.code).join(", ")}.` : quantityAsk ? quantityAsk : implantMissing.length ? `Add an implant for ${implantMissing.map((p) => p.code).join(", ")}.` : chosen.length ? "Send the checks." : "Pick a package on Treatment."}` }
      : waitingOn === "plan" && isStalePending
        ? {
            tone: "warn",
            label: "No plan from the payer",
            text: "No plan from the payer yet. Checks not sent.",
            next: packageCoded ? "Fetch the plan again." : "Fetch the plan again, or send without it from More.",
          }
        : waitingOn === "plan"
          ? { tone: "info", label: "Waiting for the plan", text: "Checks go out once the plan arrives." }
          : isStalePending
      ? { tone: "warn", label: "No answer from the payer", text: "The request may have been lost.", next: "Send again. No answer? Call the payer." }
      : stalled && !choosing
        ? { tone: "warn", label: "Checks stalled", text: "Some checks didn't finish. Send them again." }
      : notInForce
        ? { tone: "bad", label: "Not eligible", text: "Policy not in force.", next: "Pick another policy, or treat as cash." }
        : refusedChecks.length > 0
          ? {
              tone: "bad",
              label: "Check refused",
              text: refusedReason ? `The payer says: ${refusedReason}` : `The payer refused the ${refusedChecks.join(" and ")} check${refusedChecks.length > 1 ? "s" : ""}.`,
              next: "Open the failed check, fix it, resend from More.",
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
  const canRerunNow = !lock.settled && !lock.viewOnly && !e.polling && (isComplete || isFailed || needsResubmit || isPartial);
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
        name: p.name && p.name !== p.code ? `${p.code} · ${p.name}` : p.code,
        fact: [tier?.label, Number(p.quantity) > 1 && `× ${p.quantity}`, price != null && formatMoney(price)].filter(Boolean).join(" · "),
      };
    }),
    ...groups.flatMap((g) => g.rows).filter((r) => r.tone === "warn" && !r.ref),
  ];
  const member = members.find((m) => m.member_id === chosenMemberId);
  const askToSend = (run, withPackages = true, again = false) => setReview({ run, withPackages, again });
  const open = pane.picked || (choosing ? "treatment" : firstOpen(groups));

  const primary = closed
    ? undefined
    : movedOn
    ? { label: `Continue to ${movedOnLabel}`, icon: ArrowRight, write: false, onClick: () => navigate(`../${movedOn}`) }
    : canRerunNow && !choosing && (needsRetry || stalled || isStalePending) && tierMissing.length === 0
      ? { label: e.rerun.busy ? "Sending…" : "Send the checks again", icon: ArrowRight, busy: e.rerun.busy, busyLabel: "Sending…", onClick: () => askToSend(e.rerun.run, true, true) }
    : choosing && !notInForce
      ? chosen.length === 0
        ? { label: "Choose the package", icon: ArrowRight, write: false, onClick: () => pane.setPicked("treatment") }
        : { label: e.sendChecks.busy ? "Sending…" : "Send the checks", icon: ArrowRight, disabled: e.sendChecks.busy, reason: tierMissing.length ? `Choose a ward tier for ${tierMissing.map((p) => p.code).join(", ")}.` : quantityAsk ? quantityAsk : implantMissing.length ? `Add an implant for ${implantMissing.map((p) => p.code).join(", ")}.` : undefined, onClick: tierMissing.length ? showTier : quantityAsk ? () => pane.setPicked("treatment") : implantMissing.length ? () => findImplant(implantMissing[0].code) : () => askToSend(choice.onSend) }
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

  const secondary = [];
  const more = [
    canSendNow && {
      label: e.sendChecks.busy ? "Sending…" : "Send the checks now, without the plan",
      busy: e.sendChecks.busy,
      onClick: () => askToSend(() => e.sendChecks.run(), false),
    },
    canRerunNow && !choosing && !((needsRetry || stalled || isStalePending) && tierMissing.length === 0) && {
      label: e.rerun.busy ? "Sending…" : needsRetry ? "Retry the checks" : "Send the checks to the payer again",
      busy: e.rerun.busy,
      onClick: tierMissing.length ? showTier : () => askToSend(e.rerun.run, true, true),
    },
  ];

  const notes = [
    verdict.next && { tone: "info", text: verdict.next },
    movedOn && { tone: "info", text: `Moved on to ${movedOnLabel}. Shown as last checked.` },
    lock.viewOnly && { tone: "info", text: lock.reason },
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
                Pick a different policy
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
        onOpen={pane.openItem}
        checklistLabel="Eligibility checklist"
        loading={e.loading}
        loadingText="Starting the case and asking the payer for its plan…"
        paneRef={pane.paneRef}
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
          ["Packages", review?.withPackages ? sentPackages.length || null : "None, sent without the plan"],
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
