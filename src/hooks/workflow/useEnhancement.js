import { useCallback, useEffect, useMemo, useState } from "react";
import { api, markHandled } from "../../api";
import { useSend } from "../util/useSend";
import { useCaseDocuments } from "../case/useCaseDocuments";
import { claimSent } from "../../components/case/frame/caseStages";
import { usePlannedPackages } from "./useEligibility";
import { packageChoice, packageRow, parentsOf, implantsOf, pickBarred, limitAsk, rulesOf, tierAsk } from "../../components/eligibility/packageChoice";

const HIS_BLOCKERS = new Set(["diagnoses", "items", "preauth_ref"]);
export const REVISED_ESTIMATE = { category: "revised_estimate", name: "Revised estimate", code: "REVISED_ESTIMATE", optional: true };

const EMPTY_FORM = { leftOutLines: {}, lineEdits: {}, uncheckedProcedures: {}, reason: "", picked: [] };

const itemKey = (item) => item.service_code ?? item.service_name;
const procKey = (proc) => proc.code ?? proc.name;

export function unavailableReason(legs, closed = false, shut = closed) {
  if (shut) return "Case closed. Reopen to enhance.";
  if (closed) return "Claim settled. Can't enhance.";
  if (claimSent(legs)) return "Claim sent. Can't enhance.";
  if (legs?.preauth === "queried") return "Answer the open query first.";
  if (legs?.preauth === "submitting" || legs?.preauth === "cancelling") return "Wait for the payer's answer.";
  if (legs?.preauth === "cancelled") return "This pre-auth was cancelled, so it cannot be enhanced.";
  return null;
}

export function useEnhancement(ctx, { onSent } = {}) {
  const { caseState, updateCaseState, cashlessCase, draftFiles, setDraftFiles, caseClosed, caseShut } = ctx;
  const { cashless_case_id, claim_id } = caseState;
  const anchor = cashless_case_id || claim_id || null;
  const filesKey = anchor ? `${anchor}:enhancement` : null;

  const [state, setState] = useState({ key: null, preview: null, missingFields: [], error: null, attempt: 0 });
  const loadKey = `${anchor || ""}|${state.attempt}`;
  const loading = !!anchor && state.key !== loadKey;

  useEffect(() => {
    if (!anchor) return undefined;
    let cancelled = false;
    api
      .preparePreauthEnhancement(cashless_case_id ? { cashless_case_id } : { claim_id })
      .then((res) => {
        if (cancelled) return;
        setState((prev) => ({ ...prev, key: loadKey, preview: res, missingFields: res.missing_fields ?? [], error: null }));
      })
      .catch((err) => {
        if (cancelled) return;
        markHandled(err);
        setState((prev) => ({ ...prev, key: loadKey, preview: null, missingFields: [], error: err?.message || "The enhancement could not be loaded." }));
      });
    return () => {
      cancelled = true;
    };
  }, [anchor, cashless_case_id, claim_id, loadKey]);

  const reload = () => setState((prev) => ({ ...prev, attempt: prev.attempt + 1 }));
  const preview = state.key === loadKey ? state.preview : null;
  const missingFields = state.key === loadKey ? state.missingFields : [];
  const setMissingFields = (next) => setState((prev) => ({ ...prev, missingFields: next }));

  const seed = useMemo(() => {
    if (!preview) return null;
    const docs = [...(preview.supporting_documents || [])];
    if (!docs.some((d) => d.code === REVISED_ESTIMATE.code)) docs.push(REVISED_ESTIMATE);
    return docs;
  }, [preview]);
  const documents = useCaseDocuments(ctx, { key: filesKey, seed });

  const formKey = filesKey ? `${filesKey}:form` : "enhancement:form";
  const { leftOutLines, lineEdits, uncheckedProcedures, reason, picked } = { ...EMPTY_FORM, ...draftFiles?.[formKey] };
  const changeForm = useCallback(
    (field, next) =>
      setDraftFiles(formKey, (prev) => {
        const form = { ...EMPTY_FORM, ...prev };
        return { ...form, [field]: typeof next === "function" ? next(form[field]) : next };
      }),
    [formKey, setDraftFiles],
  );
  const setLeftOutLines = (next) => changeForm("leftOutLines", next);
  const setLineEdits = (next) => changeForm("lineEdits", next);
  const setUncheckedProcedures = (next) => changeForm("uncheckedProcedures", next);
  const setReason = (next) => changeForm("reason", next);
  const setPicked = (next) => changeForm("picked", next);
  const reasonRequired = !!preview?.reason_required;
  const missingReason = reasonRequired && !reason.trim();

  const newProcedures = preview?.new_procedures || [];
  const newItems = preview?.new_items || [];
  const procedureKept = (proc) => !uncheckedProcedures[procKey(proc)] && !leftOutLines[procKey(proc)];
  const uncheckedProcKeys = new Set(newProcedures.filter((p) => !procedureKept(p)).map(procKey).filter((k) => k != null));
  const lineOf = (item) => {
    const edit = lineEdits[itemKey(item)];
    if (!edit) return item;
    const next = { ...item, ...edit };
    const unit = next.unit_price != null && next.unit_price !== "" ? Number(next.unit_price) || 0 : Number(item.quantity) ? (Number(item.net_amount) || 0) / Number(item.quantity) : 0;
    return { ...next, net_amount: (Number(next.quantity) || 0) * unit };
  };
  const excludedItem = (it) => uncheckedProcKeys.has(it.service_code) || uncheckedProcKeys.has(it.service_name) || !!leftOutLines[itemKey(it)];
  const submittedItems = (preview?.suggested_request?.items || []).filter((it) => !excludedItem(it)).map(lineOf);
  const scopeChanged = uncheckedProcKeys.size > 0 || Object.values(leftOutLines).some(Boolean) || Object.keys(lineEdits).length > 0;
  const revisedTotal = scopeChanged ? submittedItems.reduce((s, it) => s + (Number(it.net_amount) || 0), 0) : preview?.current?.total_amount;
  const revisedDelta = revisedTotal != null && preview?.authorized?.total_amount != null ? revisedTotal - preview.authorized.total_amount : preview?.delta_amount;
  const hisBlockers = missingFields.filter((f) => HIS_BLOCKERS.has(f.toLowerCase()));
  const patientMissing = missingFields.filter((f) => !HIS_BLOCKERS.has(f.toLowerCase()));
  const docs = documents.documents;
  const missingDocs = docs.filter((d) => !d.optional && !d.url && !d.attachment);
  const waivedDocs = docs.filter((d) => d.optional && d.code === REVISED_ESTIMATE.code && !d.url && !d.attachment);
  const unavailable = unavailableReason(cashlessCase?.legs, caseClosed, caseShut) || (preview?.blocked?.code === "PAYR-1245" ? preview.blocked.message : null);

  const toggleProcedure = (proc, i, checked) => {
    setUncheckedProcedures((p) => ({ ...p, [procKey(proc)]: !checked }));
    setLeftOutLines((p) => ({ ...p, [procKey(proc)]: false }));
  };
  const toggleLine = (item, included) => setLeftOutLines((p) => ({ ...p, [itemKey(item)]: !included }));
  const editLine = (item, field, value) => setLineEdits((p) => ({ ...p, [itemKey(item)]: { ...p[itemKey(item)], [field]: Number(value) } }));
  const resetScope = () => {
    setLeftOutLines({});
    setLineEdits({});
    setUncheckedProcedures({});
  };

  const treatment = preview?.treatment?.length ? preview.treatment : null;
  const liveLines = (treatment || []).filter((line) => line.status !== "rejected");
  const lineRow = (line) => ({
    code: line.code,
    name: line.display,
    ...(line.category_code ? { category: line.category_code } : {}),
    ...(line.modifier_code ? { modifier_code: line.modifier_code } : {}),
    ...(Number(line.quantity) > 1 ? { quantity: line.quantity } : {}),
    ...((line.unspecified || line.kind === "Implant") && line.unit_price != null ? { amount: line.unit_price } : {}),
  });
  const setPackages = useSend(
    async (rows) => {
      const res = await api.sendEligibility({ cashless_case_id, procedures: rows });
      resetScope();
      reload();
      return res;
    },
    { success: "Packages updated and checked with the payer again" },
  );
  const addPackage = (benefit) => setPackages.run([...liveLines.map(lineRow), { code: benefit.code, name: benefit.display || benefit.code, ...(benefit.category_code ? { category: benefit.category_code } : {}) }]);
  const removePackage = (line) => setPackages.run(liveLines.filter((held) => held.line_no !== line.line_no).map(lineRow));
  const planCorrelationId = preview?.plan_correlation_id || null;
  const plannedPackages = usePlannedPackages(planCorrelationId, [...new Set(liveLines.map((line) => String(line.code ?? "")).filter((c) => c.length >= 2))]);
  const [implantFor, setImplantFor] = useState("");
  const heldChoices = liveLines.map((line) => ({
    code: line.code,
    kind: line.kind,
    needsImplant: false,
    quantity: Number(line.quantity) > 0 ? Number(line.quantity) : 1,
    parents: parentsOf(plannedPackages[String(line.code)]),
    ...rulesOf(plannedPackages[String(line.code)]),
    implantCodes: implantsOf(plannedPackages[String(line.code)]),
  }));
  const everyPackage = [...heldChoices, ...picked];
  const tierMissing = picked.filter((p) => p.tiers?.length > 0 && !p.modifier_code);
  const ruleAsk = limitAsk(picked, everyPackage);
  const implantMissing = picked.filter((p) => p.needsImplant && !everyPackage.some((i) => i.kind === "Implant" && (p.implantCodes?.includes(String(i.code).toUpperCase()) || i.parents?.includes(String(p.code).toUpperCase()))));
  const packageAsk = tierMissing.length
    ? tierAsk(tierMissing)
    : picked.length && ruleAsk
      ? ruleAsk
      : implantMissing.length
        ? `Add an implant for ${implantMissing.map((p) => p.code).join(", ")}.`
        : null;
  const choice = {
    active: true,
    chosen: picked,
    held: everyPackage,
    enhancing: true,
    sending: setPackages.busy,
    onRemove: (code) => setPicked((prev) => prev.filter((p) => String(p.code) !== String(code))),
    onBrowse: () => {},
    blocked: (benefit) => (String(benefit.conditions?.EnhancementAllowed ?? "").toUpperCase() === "N" ? "The plan does not allow this package on an enhancement." : pickBarred(benefit, everyPackage)),
    implantFor,
    implantMissing: new Set(implantMissing.map((p) => String(p.code))),
    onFindImplant: (code) => setImplantFor(code ? String(code) : ""),
    onChoose: (benefit) => setPicked((prev) => (prev.some((p) => String(p.code) === String(benefit.code)) ? prev : [...prev, packageChoice(benefit)])),
    onEdit: (code, patch) => setPicked((prev) => prev.map((p) => (String(p.code) === String(code) ? { ...p, ...patch } : p))),
  };
  const savePicked = () => setPackages.run([...liveLines.map(lineRow), ...picked.map(packageRow)]).then((res) => {
    if (res) setPicked([]);
    return res;
  });
  const addCycle = (line) => setPackages.run([...liveLines.map(lineRow), { code: line.code, name: line.display, ...(line.category_code ? { category: line.category_code } : {}) }]);

  const send = useSend(
    async () => {
      const selectedProcs = newProcedures.filter(procedureKept);
      const res = await api.submitPreauthEnhancement({
        ...(cashless_case_id ? { cashless_case_id } : { claim_id }),
        total_amount: revisedTotal,
        items: submittedItems,
        ...(selectedProcs.length > 0 && { procedures: selectedProcs }),
        supporting_documents: docs.filter((d) => d.url),
        ...(reason.trim() && { enhancement_reason: reason.trim() }),
      });
      if (filesKey) setDraftFiles(filesKey, []);
      setDraftFiles(formKey, null);
      updateCaseState({ preauthCorrelationId: res.correlation_id, preauthDecision: null });
      return res;
    },
    { success: "Enhancement sent to the payer", onDone: onSent },
  );

  return {
    preview,
    loading,
    error: state.key === loadKey ? state.error : null,
    reload,
    missingFields,
    setMissingFields,
    hisBlockers,
    patientMissing,
    documents,
    docs,
    missingDocs,
    waivedDocs,
    unavailable,
    newProcedures,
    newItems,
    procedureKept,
    excludedItem,
    lineOf,
    leftOutLines,
    toggleProcedure,
    toggleLine,
    editLine,
    resetScope,
    scopeChanged,
    submittedItems,
    revisedTotal,
    revisedDelta,
    send,
    reason,
    setReason,
    reasonRequired,
    missingReason,
    itemKey,
    treatment,
    planCorrelationId,
    plannedPackages,
    choice,
    picked,
    packageAsk,
    savePicked,
    setPackages,
    addPackage,
    removePackage,
    addCycle,
  };
}
