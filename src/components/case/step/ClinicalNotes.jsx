import { formatDate, formatDateTime } from "../../../lib/format.js";

const UNITS = { "[degF]": "°F", Cel: "°C", "mm[Hg]": "mmHg", "kg/m2": "kg/m²", m2: "m²" };

const unitOf = (unit) => (unit ? UNITS[unit] || unit : "");
const named = (row) => row?.name || row?.code || "";
const withDetail = (row) => (row.detail ? `${named(row)} (${row.detail})` : named(row));

function clinicalCount(draft) {
  return ["chief_complaints", "clinical_findings", "investigations", "medications", "vitals"].reduce((sum, key) => sum + (draft?.[key]?.length || 0), 0);
}

function Row({ label, children }) {
  return (
    <div className="cv-kv">
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

export default function ClinicalNotes({ draft, leg }) {
  const complaints = draft?.chief_complaints || [];
  const findings = draft?.clinical_findings || [];
  const tests = draft?.investigations || [];
  const vitals = draft?.vitals || [];
  const medicines = draft?.medications || [];
  const noteCount = draft?.source?.clinical_note_ids?.length || 0;
  const latestVital = vitals.reduce((at, row) => (row.at && (!at || row.at > at) ? row.at : at), null);

  if (!clinicalCount(draft)) {
    return (
      <div className="cv-card-intro">
        <div>The doctor has not added complaints, findings, tests, vitals or medicines yet.</div>
        <div>Ask the doctor to add them in the hospital system.</div>
      </div>
    );
  }

  return (
    <>
      <div className="cv-card-intro">
        {noteCount > 1 ? `Taken from ${noteCount} notes of this stay. The payer gets them with the ${leg}.` : `Taken from the doctor's note. The payer gets it with the ${leg}.`}
      </div>
      <div className="cv-card-body">
        {complaints.length > 0 && <Row label="Complaints">{complaints.map(withDetail).join(", ")}</Row>}
        {findings.length > 0 && <Row label="Findings">{findings.map(withDetail).join(", ")}</Row>}
        {vitals.length > 0 && (
          <Row label={<>Vitals{latestVital && <div className="cv-card-meta">{formatDateTime(latestVital)}</div>}</>}>
            {vitals.map((row) => `${row.name} ${row.value}${unitOf(row.unit) ? ` ${unitOf(row.unit)}` : ""}`).join(", ")}
          </Row>
        )}
        {tests.length > 0 && (
          <Row label="Tests">
            {tests.map((row) => (row.result ? `${named(row)}: ${row.result}` : named(row))).join(", ")}
          </Row>
        )}
      </div>
      {medicines.length > 0 && (
        <div className="cv-tw cv-in-card cv-plain">
          <table>
            <thead>
              <tr>
                <th>Medicine</th>
                <th>Dose</th>
                <th>How often</th>
                <th>How long</th>
                <th>Given by</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {medicines.map((row, i) => (
                <tr key={`${named(row)}-${i}`}>
                  <td>
                    {named(row)}
                    {row.generic_name && row.generic_name !== row.name && <div className="cv-card-meta">{row.generic_name}</div>}
                  </td>
                  <td>{row.dose ? `${row.dose}${row.amount ? ` (${row.amount})` : ""}` : row.amount || "—"}</td>
                  <td>{row.frequency || "—"}</td>
                  <td>{row.duration || "—"}</td>
                  <td>{row.route || "—"}</td>
                  <td>
                    {[row.food, row.instructions].filter(Boolean).join(". ") || "—"}
                    {row.prescribed_on && <div className="cv-card-meta">Prescribed {formatDate(row.prescribed_on)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
