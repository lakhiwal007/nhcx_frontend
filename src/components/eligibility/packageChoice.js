export const yes = (v) => /^(y|yes|true|1)$/i.test(String(v ?? "").trim());

export const tiersOf = (benefit) => (benefit?.extras || []).filter((x) => x.code && Number(x.rate) > 0 && /strat/i.test(`${x.type || ""} ${x.code}`)).map((x) => ({ code: x.code, label: x.label || x.code, rate: Number(x.rate) }));

export const parentsOf = (benefit) => String(benefit?.conditions?.ParentProcedure || "").toUpperCase().split(/[ ,]+/).filter((c) => /^[A-Z]{2,}\d[A-Z0-9]*$/.test(c));

export const implantsOf = (benefit) => (benefit?.extras || []).filter((x) => /implant/i.test(String(x.type || "")) && x.code).map((x) => String(x.code).toUpperCase());

export const implantBarred = (benefit, held) => {
  if (benefit?.kind !== "Implant") return null;
  const parents = parentsOf(benefit);
  if (!parents.length) return null;
  const code = String(benefit.code).toUpperCase();
  const packages = held.filter((h) => h.kind !== "Implant");
  if (packages.some((h) => parents.includes(String(h.code).toUpperCase()) || h.implantCodes?.includes(code))) return null;
  return `${benefit.code} only goes with ${parents.slice(0, 3).join(", ")}${parents.length > 3 ? " and others" : ""}. Add one of those packages first.`;
};

export const cyclesOf = (benefit) => {
  if (!yes(benefit?.conditions?.CyclicProcedure)) return null;
  const limits = [benefit.conditions?.MaximumCyclesAllowed, benefit.conditions?.QuantityAllowed].map((v) => Number.parseInt(v, 10)).filter((n) => n > 0);
  return limits.length ? Math.min(...limits) : null;
};

export const allowedOf = (benefit) => {
  if (!benefit || yes(benefit.conditions?.CyclicProcedure)) return null;
  const max = Number.parseInt(benefit.conditions?.QuantityAllowed, 10);
  return max > 0 ? max : null;
};

export const ruleFacts = (rules) =>
  !rules
    ? []
    : [
        rules.day_care && "Day care, same-day discharge",
        rules.no_enhancement && "No enhancement",
        rules.ward_tier && "Priced by ward tier",
        rules.needs_implant && "Implant needed",
        rules.standalone && "Booked alone",
        rules.quantity_allowed && (rules.cyclic ? `Up to ${rules.quantity_allowed} sessions` : `${rules.quantity_allowed} allowed`),
      ].filter(Boolean);

export const everyLine = (treatment, rule) => {
  const live = (treatment || []).filter((line) => line.status !== "rejected" && line.kind !== "Implant");
  return live.length > 0 && live.every((line) => line.rules?.[rule]);
};

const upper = (item) => String(item?.code ?? "").toUpperCase();

export const rulesOf = (benefit) => ({
  standalone: yes(benefit?.conditions?.Standalone),
  dayCare: yes(benefit?.conditions?.IsDayCare) && !yes(benefit?.conditions?.CyclicProcedure) && !tiersOf(benefit).length,
  noEnhancement: benefit?.kind !== "Implant" && /^n$/i.test(String(benefit?.conditions?.EnhancementAllowed ?? "").trim()),
});

export const pickBarred = (benefit, held) => {
  const packages = held.filter((h) => h.kind !== "Implant");
  const alone = packages.find((h) => h.standalone);
  if (benefit?.kind !== "Implant" && alone) return `${alone.code} must be booked alone. Remove it first.`;
  if (benefit?.kind !== "Implant" && packages.length > 0 && rulesOf(benefit).standalone) return `${benefit.code} must be booked alone. Remove the other packages first.`;
  return implantBarred(benefit, held);
};

export const mainMissing = (pkg, held) => pkg.kind !== "Implant" && pkg.parents?.length > 0 && !held.some((h) => pkg.parents.includes(upper(h)));

export const limitAsk = (picked, held = picked) => {
  const packages = held.filter((p) => p.kind !== "Implant");
  const alone = packages.find((p) => p.standalone);
  if (alone && packages.length > 1) return `${alone.code} must be booked alone. Remove the other packages.`;
  const over = picked.find((p) => (p.cycles || p.allowed) && Number(p.quantity) > (p.cycles || p.allowed));
  if (over) return `Change the ${over.cycles ? "sessions" : "quantity"} of ${over.code} to ${over.cycles || over.allowed}.`;
  const addOn = picked.find((p) => mainMissing(p, held));
  return addOn ? `${addOn.code} is an add-on. Add its main package too.` : null;
};

export const packageChoice = (benefit) => ({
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
  ...rulesOf(benefit),
  quantity: cyclesOf(benefit) || 1,
  typed: yes(benefit.conditions?.Unspecified) || /^[A-Z]{2}(U100|215)$/i.test(String(benefit.code)) || (benefit.kind === "Implant" && !(Number(benefit.rate) > 0)),
  rate: benefit.rate,
});

export const byPackage = (lines) =>
  lines.reduce((acc, line) => {
    const same = acc.find((held) => held.code === line.code);
    if (!same) return [...acc, { ...line }];
    same.quantity = Number(same.quantity ?? 1) + Number(line.quantity ?? 1);
    return acc;
  }, []);

export const packageRow = (p) => ({
  code: p.code,
  name: p.name,
  ...(p.category ? { category: p.category } : {}),
  ...(p.modifier_code ? { modifier_code: p.modifier_code } : {}),
  ...(Number(p.quantity) > 1 ? { quantity: Number(p.quantity) } : {}),
  ...(p.typed && Number(p.amount) > 0 ? { amount: Number(p.amount) } : {}),
});
