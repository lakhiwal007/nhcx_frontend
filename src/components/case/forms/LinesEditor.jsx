import { Fragment, useState } from "react";
import { Search } from "lucide-react";
import { formatDate, formatMoney, plainName } from "../../../lib/format.js";
import DiagnosisCodeFinder from "./DiagnosisCodeFinder";
import { SNOMED_CT } from "./diagnosisCodes";

const PROCEDURE_SYSTEMS = [{ key: "snomed", label: "SNOMED CT" }];
const pickProcedure = (row) => ({ service_code: row.code, code_system: row.code_system || SNOMED_CT });
const uncoded = (item) => !item.service_code || item.code_system === SNOMED_CT || /^(IPD-\d+|\d+)$/.test(String(item.service_code));

export default function LinesEditor({ items, total, unspecifiedCodes, locked, onChange, onPick, totalLabel = "Amount requested", emptyText = "No billable items on record." }) {
  const [finding, setFinding] = useState(null);
  const unspecified = (item) => unspecifiedCodes?.has(String(item.service_code || "").toUpperCase());
  return (
    <fieldset className="cv-tw cv-in-card cv-plain" disabled={locked}>
      <table>
        <thead>
          <tr>
            <th>Service</th>
            <th className="cv-col-qty">Qty</th>
            <th className="cv-col-price">Unit price</th>
            <th className="is-num cv-col-price">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <Fragment key={item._uid ?? `${item.service_code}-${i}`}>
            <tr>
              <td>
                {unspecified(item) && !locked ? (
                  <input
                    className="cv-ctl cv-ctl-fill"
                    aria-label="Procedure name"
                    placeholder="Name the procedure, and the ward if it matters"
                    value={item.service_name || ""}
                    onChange={(e) => onChange(i, "service_name", e.target.value)}
                  />
                ) : (
                  <strong>{plainName(item.service_name)}</strong>
                )}
                <div className="cv-card-meta cv-line-meta">
                  {[item.service_code, unspecified(item) && "unspecified package: the name and amount go as typed", item.category, item.service_start_date && formatDate(item.service_start_date)]
                    .filter(Boolean)
                    .join(" · ")}
                  {onPick && !locked && uncoded(item) && (
                    <button type="button" className={`cv-btn${finding === i ? " is-picked" : ""}`} onClick={() => setFinding(finding === i ? null : i)} aria-label="Find a procedure code" title="Find a procedure code" aria-expanded={finding === i}>
                      <Search size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </td>
              <td>
                <input className="cv-ctl cv-ctl-fill cv-mono" type="number" min="1" aria-label="Quantity" value={item.quantity} onChange={(e) => onChange(i, "quantity", e.target.value)} />
              </td>
              <td>
                <input className="cv-ctl cv-ctl-fill cv-mono" type="number" min="0" aria-label="Unit price" value={item.unit_price} onChange={(e) => onChange(i, "unit_price", e.target.value)} />
              </td>
              <td className="is-num cv-strong">{formatMoney(item.net_amount)}</td>
            </tr>
            {finding === i && !locked && onPick && (
              <tr>
                <td colSpan={4}>
                  <DiagnosisCodeFinder
                    name={item.service_name}
                    what="procedure"
                    systems={PROCEDURE_SYSTEMS}
                    pick={pickProcedure}
                    onClose={() => setFinding(null)}
                    onPick={(patch) => {
                      onPick(i, patch);
                      setFinding(null);
                    }}
                  />
                </td>
              </tr>
            )}
            </Fragment>
          ))}
          {!items.length && (
            <tr>
              <td colSpan={4} className="cv-card-meta">
                {emptyText}
              </td>
            </tr>
          )}
          <tr className="is-total">
            <td colSpan={3}>{totalLabel}</td>
            <td className="is-num">{formatMoney(total)}</td>
          </tr>
        </tbody>
      </table>
    </fieldset>
  );
}
