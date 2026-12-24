import { formatMoney, plainName } from "../../lib/format.js";
import { ruleFacts } from "./packageChoice";
import CheckNotes, { LineNotes } from "../case/step/CheckNotes";
import { splitChecks } from "../case/step/planChecks";

const STATUS = {
  planned: ["To send", "is-todo"],
  sent: ["With the payer", "is-info"],
  approved: ["Approved", "is-ok"],
  rejected: ["Refused", "is-bad"],
};

const cycleLabel = (line) => (line.cycle_from == null ? null : line.cycle_to > line.cycle_from ? `Cycles ${line.cycle_from}–${line.cycle_to}` : `Cycle ${line.cycle_from}`);

export default function PackageLines({ lines = [], checks = [], onRemove, onAddCycle, busy }) {
  const live = lines.filter((l) => l.status !== "rejected");
  const lastCycle = new Map(live.filter((l) => l.cyclic).map((l) => [l.code, l.line_no]));
  const { of, shared } = splitChecks(checks, live.map((l) => l.code));
  const noted = new Map();
  for (const l of live) if (!noted.has(l.code) || (l.status === "planned" && noted.get(l.code).status !== "planned")) noted.set(l.code, l);
  const actions = !!(onRemove || onAddCycle);
  const total = live.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
  const unpriced = live.some((l) => l.amount == null);
  return (
    <>
    {shared.length > 0 && (
      <div className="cv-in-table-notes">
        <CheckNotes checks={shared} />
      </div>
    )}
    <div className="cv-tw cv-in-card">
      <table>
        <thead>
          <tr>
            <th>Line</th>
            <th>Package</th>
            <th className="is-num">Qty</th>
            <th className="is-num">Plan rate</th>
            <th className="is-num">Amount</th>
            <th>Payer</th>
            {actions && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const [label, tone] = STATUS[line.status] || [line.status, "is-todo"];
            return (
              <tr key={line.line_no}>
                <td className="cv-mono">{line.line_no}</td>
                <td>
                  <strong>{plainName(line.display) || line.code}</strong> <span className="cv-mono cv-card-meta">{line.code}</span>
                  <div className="cv-card-meta">{[line.kind === "Implant" && "Implant", line.cyclic && "Cyclic · one scan per cycle", line.cyclic && cycleLabel(line), line.category_display, line.modifier_display || line.modifier_code, line.stage === "enhancement" && "Enhancement"].filter(Boolean).join(" · ")}</div>
                  {ruleFacts(line.rules).length > 0 && <div className="cv-card-meta">Plan: {ruleFacts(line.rules).join(" · ")}</div>}
                  {noted.get(line.code) === line && <LineNotes checks={of(line.code)} />}
                </td>
                <td className="is-num">{line.quantity ?? 1}{line.cyclic ? ` session${Number(line.quantity ?? 1) === 1 ? "" : "s"}` : ""}</td>
                <td className="is-num">
                  {line.unit_price != null ? formatMoney(line.unit_price) : line.unspecified ? "No fixed rate" : "—"}
                  {line.repriced_from != null && <div className="cv-card-meta">was {formatMoney(line.repriced_from)}; the plan changed</div>}
                </td>
                <td className="is-num">{line.amount != null ? formatMoney(line.amount) : line.unspecified ? "Enter on pre-auth" : "—"}</td>
                <td>
                  <span className={`cv-chip ${tone}`}>{label}</span>
                  {line.status === "approved" && line.approved_amount != null && <div className="cv-card-meta">{formatMoney(line.approved_amount)}</div>}
                </td>
                {actions && (
                  <td>
                    {onRemove && line.status === "planned" && (
                      <button type="button" className="cv-pick" disabled={busy} onClick={() => onRemove(line)}>
                        Remove
                      </button>
                    )}
                    {onAddCycle && line.status !== "rejected" && lastCycle.get(line.code) === line.line_no && (
                      <button type="button" className="cv-pick" disabled={busy} onClick={() => onAddCycle(line)}>
                        Add a cycle
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
          <tr className="is-total">
            <td colSpan={4}>Total at plan rates</td>
            <td className="is-num">{unpriced && total === 0 ? "—" : formatMoney(total)}</td>
            <td colSpan={onRemove ? 2 : 1} />
          </tr>
        </tbody>
      </table>
    </div>
    </>
  );
}
