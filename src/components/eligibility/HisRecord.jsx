import { formatDate, formatMoney, formatSittings } from "../../lib/format.js";

function Code({ row }) {
  const tags = [
    row.icd10 && ["ICD-10", row.icd10],
    row.snomed && ["SNOMED", row.snomed],
    row.loinc && ["LOINC", row.loinc],
    row.code && !row.icd10 && !row.snomed && !row.loinc && ["Code", row.code],
  ].filter(Boolean);
  if (!tags.length) return <span className="cv-his-nocode">No code</span>;
  return (
    <span className="cv-his-codes">
      {tags.map(([system, value]) => (
        <span key={system} className="cv-his-code" title={`${system} ${value}`}>
          <span className="cv-his-sys">{system === "SNOMED" ? "SCT" : system === "ICD-10" ? "ICD" : system}</span> {value}
        </span>
      ))}
    </span>
  );
}

function Rows({ label, rows }) {
  if (!rows?.length) return null;
  return (
    <>
      <div className="cv-sub">{label}</div>
      {rows.map((row) => (
        <div key={row.name} className="cv-his-row">
          <span>{row.name}</span>
          <Code row={row} />
        </div>
      ))}
    </>
  );
}

function Bill({ bill }) {
  if (!bill?.items?.length) return null;
  return (
    <>
      <div className="cv-sub cv-his-billhead">
        <span>Hospital bill</span>
        <span>{formatMoney(bill.total)}</span>
      </div>
      {bill.items.map((line, i) => (
        <div key={`${line.name}-${i}`} className="cv-his-row">
          <span>
            {line.name}
            <span className="cv-his-billmeta">{[line.category, line.quantity > 1 && `${line.quantity} × ${formatMoney(line.unit_price)}`, formatSittings(line.package_items)].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="cv-his-amount">{line.net_amount != null ? formatMoney(line.net_amount) : "—"}</span>
        </div>
      ))}
    </>
  );
}

export function WithHisRecord({ visit, children }) {
  if (!visit) return children;
  return (
    <div className="cv-with-his">
      <div className="cv-with-his-main">{children}</div>
      <HisRecord visit={visit} />
    </div>
  );
}

export default function HisRecord({ visit }) {
  if (!visit) return null;
  const diagnoses = visit.coded_diagnoses?.length ? visit.coded_diagnoses : (visit.diagnoses || []).map((name) => ({ name }));
  const procedures = visit.coded_procedures?.length ? visit.coded_procedures : (visit.procedures || []).map((name) => ({ name }));
  const tests = visit.coded_investigations || [];
  const facts = [visit.doctor, visit.speciality, visit.ward, visit.admitted_on && `Admitted ${formatDate(visit.admitted_on)}`].filter(Boolean);
  if (!diagnoses.length && !procedures.length && !facts.length && !visit.bill?.items?.length) return null;
  return (
    <section className="cv-card" aria-label="From the hospital system">
      <div className="cv-card-head">
        <h2 className="cv-card-title">From the hospital system</h2>
      </div>
      <div className="cv-card-body cv-his">
        <Rows label="Diagnoses" rows={diagnoses} />
        <Rows label="Procedures" rows={procedures} />
        <Rows label="Tests" rows={tests} />
        <Bill bill={visit.bill} />
        {!diagnoses.length && !procedures.length && <div className="cv-card-meta">No diagnosis or procedure recorded yet.</div>}
        {facts.length > 0 && <div className="cv-his-facts">{facts.join(" · ")}</div>}
      </div>
    </section>
  );
}
