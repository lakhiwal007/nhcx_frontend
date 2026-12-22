import { useState } from "react";
import { api } from "../../api";
import { useSend } from "../util/useSend";
import { usePlannedPackages } from "./useEligibility";
import { packageChoice, packageRow, implantBarred } from "../../components/eligibility/packageChoice";

const codeOf = (item) => String(item.code ?? "").toUpperCase();

const fromLine = (line, benefit) => {
  const base = benefit
    ? packageChoice(benefit)
    : { code: line.code, name: line.display, category: line.category_code || undefined, tiers: [], kind: line.kind, unspecified: !!line.unspecified, typed: !!line.unspecified, parents: [], implantCodes: [] };
  return {
    ...base,
    name: line.display || base.name,
    modifier_code: line.modifier_code || "",
    quantity: Number(line.quantity) > 0 ? Number(line.quantity) : 1,
    ...(base.typed && line.unit_price != null ? { amount: line.unit_price } : {}),
  };
};

export function usePackageSwap(ctx, { treatment, reload }) {
  const { caseState, caseRecord } = ctx;
  const caseId = caseState.cashless_case_id;
  const plan = caseRecord?.insurance_plan;
  const planCorrelationId = plan?.plan_status === "ready" ? plan.correlation_id : null;
  const live = (treatment || []).filter((line) => line.status !== "rejected");
  const held = usePlannedPackages(planCorrelationId, [...new Set(live.map((line) => String(line.code ?? "")).filter((c) => c.length >= 2))]);

  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [implantFor, setImplantFor] = useState("");

  const start = () => {
    setChosen(live.map((line) => fromLine(line, held[String(line.code)])));
    setEditing(true);
  };

  const tied = (main, others) =>
    others.filter((other) => other.kind === "Implant" && (main.implantCodes?.includes(codeOf(other)) || other.parents?.includes(codeOf(main))));

  const remove = (code) =>
    setChosen((prev) => {
      const gone = prev.find((p) => String(p.code) === String(code));
      const dropped = gone && gone.kind !== "Implant" ? tied(gone, prev).map((p) => String(p.code)) : [];
      return prev.filter((p) => String(p.code) !== String(code) && !dropped.includes(String(p.code)));
    });

  const implantMissing = chosen.filter((p) => p.needsImplant && !chosen.some((i) => i.kind === "Implant" && (p.implantCodes?.includes(codeOf(i)) || i.parents?.includes(codeOf(p)))));
  const tierMissing = chosen.filter((p) => p.tiers?.length > 0 && !p.modifier_code);
  const overAllowed = chosen.filter((p) => p.allowed && Number(p.quantity) > p.allowed);
  const untyped = chosen.filter((p) => p.typed && !(Number(p.amount) > 0));
  const ask = !chosen.length
    ? "Choose at least one package."
    : tierMissing.length
      ? `Choose a ward tier for ${tierMissing.map((p) => p.code).join(", ")}.`
      : overAllowed.length
        ? `Change the quantity of ${overAllowed.map((p) => p.code).join(", ")} to ${overAllowed[0].allowed}.`
        : implantMissing.length
          ? `Add an implant for ${implantMissing.map((p) => p.code).join(", ")}.`
          : untyped.length
            ? `Enter the amount for ${untyped.map((p) => p.code).join(", ")}.`
            : null;

  const save = useSend(
    async () => {
      const res = await api.sendEligibility({ cashless_case_id: caseId, procedures: chosen.map(packageRow) });
      setEditing(false);
      reload();
      return res;
    },
    { success: "Packages changed. Resubmit to send them to the payer" },
  );

  const choice = {
    active: true,
    chosen,
    sending: save.busy,
    onRemove: remove,
    onBrowse: () => {},
    blocked: (benefit) => implantBarred(benefit, chosen),
    implantFor,
    implantMissing: new Set(implantMissing.map((p) => String(p.code))),
    onFindImplant: (code) => setImplantFor(code ? String(code) : ""),
    onChoose: (benefit) => setChosen((prev) => (prev.some((p) => String(p.code) === String(benefit.code)) ? prev : [...prev, packageChoice(benefit)])),
    onEdit: (code, patch) => setChosen((prev) => prev.map((p) => (String(p.code) === String(code) ? { ...p, ...patch } : p))),
  };

  const cancel = () => {
    setEditing(false);
    setImplantFor("");
  };

  return { available: !!caseId && !!planCorrelationId && live.length > 0, editing, start, cancel, choice, ask, save, planCorrelationId, plan };
}
