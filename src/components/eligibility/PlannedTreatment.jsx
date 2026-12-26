import { formatDate, formatMoney, humanize, plainName } from "../../lib/format.js";
import Dropdown from "../ui/Dropdown";
import PackagePicker from "./PackagePicker";
import PackageLines from "./PackageLines";
import CheckNotes, { LineNotes } from "../case/step/CheckNotes";
import { splitChecks } from "../case/step/planChecks";
import { mainMissing, ruleFacts, tierWord } from "./packageChoice";
import PackageMoneyLine from "./PackageMoneyLine";

const yes = (v) => /^(y|yes|true|1)$/i.test(String(v ?? "").trim());

const VISIT_ROWS = [
  ["Diagnoses", (v) => (v.diagnoses?.length ? v.diagnoses.join(", ") : v.diagnosis)],
  ["Reason for admission", (v) => (v.visit_type === "opd" ? null : v.reason)],
  ["Procedures recorded", (v) => v.procedures?.join(", ")],
  ["Doctor", (v) => [v.doctor, v.speciality].filter(Boolean).join(" · ")],
  ["Ward", (v) => [v.ward, v.ward_speciality].filter(Boolean).join(" · ")],
  ["Admission", (v) => (v.visit_type === "opd" ? null : [v.admission_no, v.admitted_on && formatDate(v.admitted_on)].filter(Boolean).join(" · "))],
  ["OPD visit", (v) => (v.visit_type === "opd" && v.admitted_on ? formatDate(v.admitted_on) : null)],
];

function chosenTotal(chosen) {
  return chosen.reduce((sum, pkg) => {
    const tier = pkg.tiers?.find((t) => t.code === pkg.modifier_code);
    const unit = pkg.typed ? pkg.amount : (tier?.rate ?? pkg.rate);
    const quantity = Number(pkg.quantity) > 0 ? Number(pkg.quantity) : 1;
    return unit != null && unit !== "" ? sum + Number(unit) * quantity : sum;
  }, 0);
}

export function ChoosePackage({ choice, visit, plan, planCorrelationId, startQuery, searchTerms, money }) {
  const visitFacts = visit ? VISIT_ROWS.map(([label, read]) => [label, read(visit)]).filter(([, value]) => value) : [];
  const { of, shared } = splitChecks(choice.checks, choice.chosen.map((p) => p.code));
  return (
    <div className="cv-split">
      <section className="cv-card" aria-label="This visit">
        <div className="cv-card-head">
          <h2 className="cv-card-title">This visit</h2>
        </div>
        <div className="cv-card-body">
          <div className="cv-sub">From the hospital system</div>
          {visitFacts.map(([label, value]) => (
            <div key={label} className="cv-kv">
              <span>{label}</span>
              <span>{value}</span>
            </div>
          ))}
          {visitFacts.length === 0 && <div className="cv-card-meta">No diagnosis or procedure recorded yet.</div>}
        </div>
        <div className="cv-card-body cv-split-part">
          <div className="cv-sub">Chosen packages</div>
          <CheckNotes checks={shared} />
          {choice.chosen.map((pkg) => {
            const tier = pkg.tiers?.find((t) => t.code === pkg.modifier_code);
            const unit = pkg.typed ? pkg.amount : (tier?.rate ?? pkg.rate);
            const quantity = Number(pkg.quantity) > 0 ? Number(pkg.quantity) : 1;
            const facts = ruleFacts({ day_care: pkg.dayCare, ward_tier: pkg.tiers?.length > 0 && tierWord(pkg) === "ward tier", needs_implant: pkg.needsImplant, standalone: pkg.standalone });
            const most = pkg.cycles || pkg.allowed || null;
            const price = unit != null && unit !== "" ? Number(unit) * quantity : null;
            return (
              <div key={pkg.code} className="cv-chosen">
                <div className="cv-chosen-head">
                  <span className="cv-chosen-name">
                    <strong>{plainName(pkg.name)}</strong> <span className="cv-mono cv-card-meta">{pkg.code}</span>
                    {pkg.kind === "Implant" && <span className="cv-chip is-info cv-chip-after">Implant</span>}
                    {pkg.cyclic && <span className="cv-chip is-info cv-chip-after">Cyclic · one scan per cycle</span>}
                  </span>
                  <button type="button" className="cv-btn" onClick={() => choice.onRemove(pkg.code)}>
                    Remove
                  </button>
                </div>
                {facts.length > 0 && (
                  <div className="cv-card-meta">{facts.join(" · ")}</div>
                )}
                {pkg.unspecified && (
                  <label className="cv-chosen-field">
                    <span className="cv-card-meta">Procedure</span>
                    <input className="cv-ctl" aria-label={`Procedure name for ${pkg.code}`} placeholder="Procedure name" value={pkg.name} onChange={(ev) => choice.onEdit(pkg.code, { name: ev.target.value })} />
                  </label>
                )}
                <label className="cv-chosen-field">
                  <span className="cv-card-meta">{pkg.cycles ? "Sessions" : "Quantity"}</span>
                  <span className="cv-chosen-ctl">
                    <input className="cv-ctl cv-mono cv-chosen-num" type="number" min="1" max={most || undefined} step="1" aria-label={`Quantity for ${pkg.name}`} value={pkg.quantity ?? 1} onChange={(ev) => choice.onEdit(pkg.code, { quantity: most && Number(ev.target.value) > most ? most : ev.target.value })} />
                    {most && <span className={`cv-card-meta${Number(pkg.quantity) > most ? " is-bad" : ""}`}>Up to {most}</span>}
                  </span>
                </label>
                {pkg.typed && (
                  <label className="cv-chosen-field">
                    <span className="cv-card-meta">Amount for one</span>
                    <input className="cv-ctl cv-mono cv-chosen-num" type="number" min="0" aria-label={`Amount for ${pkg.code}`} placeholder="₹" value={pkg.amount ?? ""} onChange={(ev) => choice.onEdit(pkg.code, { amount: ev.target.value })} />
                  </label>
                )}
                {pkg.tiers?.length > 0 && (
                  <div className={`cv-chosen-field cv-tier${pkg.modifier_code ? "" : " is-need"}`} data-tier={pkg.code}>
                    <span className="cv-card-meta">{tierWord(pkg) === "option" ? "Option" : "Ward tier"}</span>
                    <span className="cv-chosen-ctl is-stack">
                      {!pkg.modifier_code && <span className="cv-tier-ask">Choose {tierWord(pkg) === "option" ? "an option" : "a ward tier"}. The payer needs it.</span>}
                      <Dropdown
                        compact
                        ariaLabel={`${tierWord(pkg) === "option" ? "Option" : "Ward tier"} for ${pkg.name}`}
                        value={pkg.modifier_code || ""}
                        options={[{ value: "", label: `No ${tierWord(pkg)}` }, ...pkg.tiers.map((t) => ({ value: t.code, label: `${t.label} · ${formatMoney(t.rate)}` }))]}
                        onChange={(v) => choice.onEdit(pkg.code, { modifier_code: v })}
                      />
                    </span>
                  </div>
                )}
                <LineNotes checks={of(pkg.code)} />
                {mainMissing(pkg, choice.held || choice.chosen) && (
                  <div className="cv-tier is-need">
                    <span className="cv-tier-ask">Add-on. Add its main package too: {pkg.parents.slice(0, 3).join(", ")}{pkg.parents.length > 3 ? " or others" : ""}.</span>
                  </div>
                )}
                {pkg.noEnhancement && <div className="cv-card-meta">No enhancement later. Check the {tierWord(pkg)} and quantity now.</div>}
                {choice.implantMissing?.has(String(pkg.code)) && (
                  <div className="cv-tier is-need">
                    <span className="cv-tier-ask">Needs an implant. The payer requires it.</span>
                    <button type="button" className="cv-btn" onClick={() => choice.onFindImplant(pkg.code)}>Add an implant</button>
                  </div>
                )}
                <div className="cv-chosen-price">
                  <span className="cv-card-meta">{pkg.typed ? "Amount" : "Plan rate"}</span>
                  <span>{price != null ? formatMoney(price) : pkg.typed ? "Enter the amount" : "No rate in the plan"}</span>
                </div>
              </div>
            );
          })}
          {choice.chosen.length === 0 && <div className="cv-card-meta">None yet. Choose a package from the plan.</div>}
          {money && <PackageMoneyLine money={money} draftTotal={chosenTotal(choice.chosen)} />}
        </div>
      </section>
      <PackagePicker
        key={choice.implantFor || "all"}
        implantFor={choice.implantFor || ""}
        onClearImplant={() => choice.onFindImplant("")}
        correlationId={planCorrelationId}
        plan={plan}
        startQuery={startQuery}
        searchTerms={searchTerms}
        chosenCodes={new Set(choice.chosen.map((p) => String(p.code)))}
        onChoose={choice.onChoose}
        onBrowse={choice.onBrowse}
        blocked={choice.blocked}
        enhancing={!!choice.enhancing}
      />
    </div>
  );
}

export default function PlannedTreatment({ procedures, packages, checks, source, planReady, choice, visit, plan, planCorrelationId, startQuery, searchTerms, treatment, ruleChecks, onChange, money }) {
  if (choice?.active) return <ChoosePackage choice={choice} visit={visit} plan={plan} planCorrelationId={planCorrelationId} startQuery={startQuery} searchTerms={searchTerms} money={money} />;

  return (
    <section className="cv-card" aria-label="Planned treatment">
      <div className="cv-card-head">
        <h2 className="cv-card-title">Planned treatment</h2>
        {onChange && (
          <button type="button" className="cv-btn" style={{ marginLeft: "auto" }} onClick={onChange}>
            Change packages
          </button>
        )}
        {procedures.length > 0 ? <span className="cv-chip is-todo">{procedures.length} planned</span> : <span className="cv-chip is-warn">None recorded</span>}
        {source && <span className="cv-card-meta">{source === "override" ? "Chosen at the desk" : `From the ${humanize(source).toLowerCase()}`}</span>}
      </div>
      {treatment?.length > 0 && <PackageLines lines={treatment} checks={ruleChecks} />}
      {money && (
        <div className="cv-card-body">
          <PackageMoneyLine money={money} />
        </div>
      )}
      {treatment?.length > 0 ? null : procedures.length === 0 ? (
        <div className="cv-card-body">
          No procedure recorded. Ask the doctor to add it, then resend.
        </div>
      ) : (
        <div className="cv-tw cv-in-card">
          <table>
            <thead>
              <tr>
                <th>Procedure</th>
                <th>In the plan</th>
                <th className="is-num">Plan rate</th>
                <th className="is-num">Payer allows</th>
                <th>Pre-auth</th>
                <th>Asked with it</th>
              </tr>
            </thead>
            <tbody>
              {procedures.map((proc, i) => {
                const pkg = packages[String(proc.code)];
                const benefit = checks?.benefits.items.find((it) => String(it.product_or_service?.code) === String(proc.code));
                const auth = checks?.auth.items.find((it) => String(it.product_or_service?.code) === String(proc.code));
                const needs = auth?.authorization_required ?? (pkg ? true : null);
                const auto = needs && yes(pkg?.conditions?.ApprovalNotRequired);
                const docs = [
                  ...(auth?.authorization_supporting || []).map((d) => d.display || d.code),
                  ...(pkg?.supporting_info || []).map((d) => d.display || d.code),
                ].filter((d, j, a) => d && a.indexOf(d) === j);
                return (
                  <tr key={i}>
                    <td>
                      <strong>{plainName(proc.name)}</strong> <span className="cv-mono cv-card-meta">{proc.code}</span>
                    </td>
                    <td>{!planReady ? "—" : pkg ? <span className="cv-chip is-todo">Yes</span> : String(proc.code) in packages ? <span className="cv-chip is-warn">Not in plan</span> : "…"}</td>
                    <td className="is-num">{pkg?.rate != null ? formatMoney(pkg.rate) : "—"}</td>
                    <td className="is-num">
                      {benefit?.excluded ? <span className="cv-chip is-bad">Excluded</span> : benefit?.benefit?.[0]?.allowed?.value != null ? formatMoney(benefit.benefit[0].allowed.value) : "—"}
                    </td>
                    <td>{needs == null ? "—" : <span className={`cv-chip ${needs && !auto ? "is-warn" : "is-todo"}`}>{auto ? "Auto-approved" : needs ? "Needed" : "Not needed"}</span>}</td>
                    <td>{docs.length ? docs.join(", ") : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
