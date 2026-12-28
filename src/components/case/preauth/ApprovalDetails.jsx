import CopyButton from "../../ui/CopyButton";
import { formatDate, formatDateTime, formatDuration, formatMoney, humanize, plainName } from "../../../lib/format.js";
import { packageRows, payerRemarks } from "./approvalRows";

const Fact = ({ label, children }) => (children ? <div className="cv-kv"><span>{label}</span><span>{children}</span></div> : null);

const minutesBetween = (from, to) => {
  const gap = (new Date(to) - new Date(from)) / 60000;
  return from && to && gap >= 0 ? Math.max(1, Math.round(gap)) : null;
};

export default function ApprovalDetails({ data, lines, treatment, stay, scheme }) {
  const rows = packageRows({ treatment, lines, scheme });
  const packaged = rows.some((r) => r.packaged);
  const remarks = payerRemarks(data?.process_notes, lines);
  const took = minutesBetween(data?.submitted_at, data?.answered_at);
  const diagnoses = data?.diagnoses || [];
  const visited = !stay?.admitted_at && stay?.visited_at;
  const anyTier = rows.some((r) => r.tier);
  const anyReason = rows.some((r) => r.reason);
  const anyRule = rows.some((r) => r.enhancement);
  const sum = (key) => (rows.every((r) => r[key] == null) ? null : rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0));
  return (
    <section className="cv-card" aria-label="Approval details">
      <div className="cv-card-head">
        <h2 className="cv-card-title">Approval details</h2>
      </div>
      <div className="cv-card-body">
        <div className="cv-cols">
          <div>
            <h3 className="cv-sub">Approval</h3>
            <Fact label="Payer's number">
              {data?.preauth_ref && (
                <>
                  <span className="cv-mono cv-break">{data.preauth_ref}</span> <CopyButton value={data.preauth_ref} label="Copy the payer's number" iconOnly />
                </>
              )}
            </Fact>
            <Fact label="Sent">{data?.submitted_at && formatDateTime(data.submitted_at)}</Fact>
            <Fact label="Approved">{data?.answered_at && formatDateTime(data.answered_at)}</Fact>
            <Fact label="Time taken">{took && formatDuration(took)}</Fact>
            <Fact label="Payer's remarks">{remarks.length > 0 && remarks.map((text) => <div key={text}>{text}</div>)}</Fact>
          </div>
          <div>
            <h3 className="cv-sub">Patient and stay</h3>
            <Fact label={diagnoses.length > 1 ? "Diagnoses" : "Diagnosis"}>
              {diagnoses.length > 0 &&
                diagnoses.map((d, i) => (
                  <div key={`${d.code}-${i}`}>
                    {d.name || d.code}
                    {d.primary && diagnoses.length > 1 ? " (principal)" : ""} {d.name && <span className="cv-mono cv-card-meta">{d.code}</span>}
                  </div>
                ))}
            </Fact>
            <Fact label="Admission number">{stay?.admission_no}</Fact>
            <Fact label="Admitted">{stay?.admitted_at && formatDateTime(stay.admitted_at)}</Fact>
            <Fact label="Visit">{visited && formatDate(visited)}</Fact>
            <Fact label="Admission type">{stay?.admission_type && humanize(stay.admission_type)}</Fact>
            <Fact label="Discharged">{stay?.discharged_at && formatDateTime(stay.discharged_at)}</Fact>
          </div>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="cv-in-card">
          <h3 className="cv-sub">{packaged ? "Packages" : "Items"}</h3>
          <div className="cv-tw">
            <table>
              <thead>
                <tr>
                  <th>{packaged ? "Package" : "Item"}</th>
                  {anyTier && <th>Ward tier or option</th>}
                  <th className="is-num">Quantity</th>
                  <th className="is-num">Requested</th>
                  <th className="is-num">Approved</th>
                  {anyRule && <th>Enhancement</th>}
                  {anyReason && <th>Payer's reason</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className={r.cut ? "is-cut" : undefined}>
                    <td>
                      <div>{plainName(r.name)}</div>
                      {r.code && <div className="cv-mono cv-card-meta">{r.code}</div>}
                    </td>
                    {anyTier && <td>{r.tier || "—"}</td>}
                    <td className="is-num">{r.quantity ?? "—"}</td>
                    <td className="is-num">{formatMoney(r.requested)}</td>
                    <td className={`is-num${r.cut ? " is-cut-amount" : ""}`}>{r.refused ? "Not approved" : formatMoney(r.approved)}</td>
                    {anyRule && <td>{r.enhancement || "—"}</td>}
                    {anyReason && <td>{r.reason || "—"}</td>}
                  </tr>
                ))}
                {rows.length > 1 && (
                  <tr className="is-total">
                    <td>Total</td>
                    {anyTier && <td />}
                    <td />
                    <td className="is-num">{formatMoney(sum("requested"))}</td>
                    <td className="is-num">{formatMoney(sum("approved"))}</td>
                    {anyRule && <td />}
                    {anyReason && <td />}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
