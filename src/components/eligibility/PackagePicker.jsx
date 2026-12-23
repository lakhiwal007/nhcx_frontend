import { useState } from "react";
import { formatMoney, plainName } from "../../lib/format.js";
import { usePlanPackages } from "../../hooks/workflow/usePlanPackages";
import Dropdown from "../ui/Dropdown";

const PAGE = 8;
const yes = (v) => /^(y|yes|true|1)$/i.test(String(v ?? "").trim());
const count = (n) => (n == null ? "—" : Number(n).toLocaleString("en-IN"));

export default function PackagePicker({ correlationId, plan, startQuery = "", searchTerms = [], chosenCodes, onChoose, onBrowse, implantFor = "", onClearImplant, blocked, enhancing = false }) {
  const categories = (plan?.categories || []).filter((c) => c.code);
  const [query, setQuery] = useState(startQuery);
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState(implantFor ? "Implant" : "Procedure");
  const [allowedOnly, setAllowedOnly] = useState(enhancing);
  const implants = kind === "Implant";
  const cyclic = kind === "Cyclic";
  const term = query.trim().length >= 2 ? query.trim() : "";
  const { loading, rows, total, error } = usePlanPackages(correlationId, { category, q: term, kind: cyclic ? "Procedure" : kind, flags: [cyclic && "cyclic", allowedOnly && "enhanceable"].filter(Boolean).join(","), parent: implants ? implantFor : "", limit: PAGE, offset: page * PAGE });
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <section className="cv-card" aria-label="Packages in the payer's plan">
      <div className="cv-card-head">
        <h2 className="cv-card-title">Packages in the payer's plan</h2>
        <span className="cv-card-meta">{count(plan?.benefit_count)}</span>
      </div>
      <div className="cv-card-body cv-picker">
        <div className="cv-picker-filters">
          {[["Procedure", "Packages"], ["Implant", "Implants"], ["Cyclic", "Cyclic"]].map(([value, label]) => (
            <button key={value} type="button" className="cv-fchip" aria-pressed={kind === value} onClick={() => { setKind(value); setQuery(""); setPage(0); if (value !== "Implant") onClearImplant?.(); }}>
              {label}
            </button>
          ))}
          {enhancing && (
            <button type="button" className="cv-fchip" style={{ marginLeft: "auto" }} aria-pressed={allowedOnly} title={allowedOnly ? "Click to show every package in the plan" : "Show only what the plan allows on an enhancement"} onClick={() => { setAllowedOnly(!allowedOnly); setPage(0); }}>
              Allowed on enhancement
            </button>
          )}
          {implants && implantFor && (
            <button type="button" className="cv-fchip" aria-pressed="true" onClick={() => { onClearImplant?.(); setPage(0); }}>
              For {implantFor} · Show all
            </button>
          )}
        </div>
        <div className="cv-picker-filters">
          <input
            className="cv-ctl"
            placeholder={implants ? "Search by implant name or code" : cyclic ? "Search cyclic packages by name or code" : "Search by package name or code"}
            aria-label="Search packages"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
          />
          <Dropdown
            compact
            ariaLabel="Speciality"
            value={category}
            options={[{ value: "", label: "All specialities" }, ...categories.map((c) => ({ value: c.code, label: c.display || c.code }))]}
            onChange={(v) => { setCategory(v); setPage(0); }}
          />
        </div>
        {!implants && searchTerms.length > 1 && (
          <div className="cv-picker-filters cv-picker-terms" role="group" aria-label="Search for this visit's diagnoses and procedures">
            {searchTerms.map((t) => (
              <button key={t} type="button" className="cv-fchip" title={t} aria-pressed={query.trim() === t} onClick={() => { setQuery(t); setPage(0); }}>
                {t}
              </button>
            ))}
          </div>
        )}
        {error && <div className="cv-notice is-bad">{error}</div>}
        <div className="cv-tw">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>{implants ? "Implant" : "Package"}</th>
                <th className="is-num">Rate</th>
                <th>Pre-auth</th>
                <th aria-label="Use" />
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const chosen = chosenCodes?.has(String(b.code));
                const needs = !yes(b.conditions?.ApprovalNotRequired);
                const barred = blocked?.(b) || null;
                return (
                  <tr key={b.id ?? `${b.category_code}:${b.code}`} className={chosen ? "is-selected" : undefined}>
                    <td className="cv-mono">{b.code}</td>
                    <td>
                      {plainName(b.display) || b.code}
                      {!cyclic && yes(b.conditions?.CyclicProcedure) && <span className="cv-chip is-info cv-chip-after">Cyclic</span>}
                      {!category && b.category_display && <div className="cv-card-meta">{b.category_display}</div>}
                    </td>
                    <td className="is-num">{b.rate != null ? formatMoney(b.rate) : "—"}</td>
                    <td><span className={`cv-chip ${needs ? "is-warn" : "is-todo"}`} title={needs ? undefined : "The payer approves this package itself, so there is no pre-auth to enhance."}>{needs ? "Needed" : "Not needed"}</span></td>
                    <td>
                      {chosen ? (
                        <span className="cv-chip is-ok">Chosen</span>
                      ) : barred ? (
                        <span className="cv-chip is-warn" title={barred}>Not allowed</span>
                      ) : (
                        <button type="button" className="cv-btn" onClick={() => onChoose(b)}>Use</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {loading && (
                <tr><td colSpan={5} className="cv-card-meta">Loading packages…</td></tr>
              )}
              {!loading && !error && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="cv-card-meta">
                    {allowedOnly ? `Nothing allowed on an enhancement${term ? ` matches "${term}"` : " here"}. Turn off the filter to see all.` : term ? `No match for "${term}".` : implants ? "The plan lists no implant here." : cyclic ? (category ? "No cyclic package in this speciality." : "This plan has no cyclic packages.") : "No package in this speciality."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="cv-pager">
          <span>{total ? `Showing ${page * PAGE + 1}–${Math.min(total, (page + 1) * PAGE)} of ${count(total)}` : implants ? "No implants" : cyclic ? "No cyclic packages" : "No packages"}</span>
          <button type="button" className="cv-btn" style={{ marginLeft: "auto" }} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <button type="button" className="cv-btn" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
        <div className="cv-card-meta">
          Rules, ward tiers and documents for each package are on the{" "}
          <button type="button" className="cv-pick" onClick={onBrowse}>Insurance plan</button> pane.
        </div>
      </div>
    </section>
  );
}
