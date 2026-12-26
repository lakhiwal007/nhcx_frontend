import { DocumentChecklist } from "../../ui/Common";
import Dropdown from "../../ui/Dropdown";
import { formatDate, formatTime, plainName } from "../../../lib/format";
import CourseEnd from "./CourseEnd";

const METHOD_WORD = { FACE_AUTH: "face", FINGERPRINT: "fingerprint", IRIS: "iris" };

const limitText = (pack) =>
  pack.approved_sessions ? `${pack.approved_sessions} approved. ` : pack.max_sessions ? `The plan allows ${pack.max_sessions} sessions. ` : "";

export default function SessionsPane({ caseId, cycle, hisSittings, docs, documents, readOnly, reportsRequired, onCourseChanged }) {
  const free = docs.filter((d) => d.kind === "health_record" && !d.session && !d.url);
  const options = free.map((d) => ({ value: d.record_id, label: d.event_date ? `${d.name}, visit on ${d.event_date}` : d.name }));

  const release = (number) => {
    const held = docs.findIndex((d) => d.session === number && !d.url);
    if (held >= 0) documents.attach(held, { session: undefined, error: null });
  };
  const attachFile = (number, slot, uploaded) => {
    release(number);
    documents.attachAsk({ code: slot.code, display: slot.name }, { ...uploaded, session: number, optional: !reportsRequired, custom: true });
  };
  const attachRecord = (number, recordId) => {
    release(number);
    const index = docs.findIndex((d) => String(d.record_id) === String(recordId));
    documents.attach(index, { session: number });
    documents.attachRecord(index);
  };
  const remove = (doc) => {
    const index = docs.indexOf(doc);
    if (doc.record_id) documents.attach(index, { session: undefined, attachment: undefined, url: undefined, error: null });
    else documents.remove(index);
  };

  const packs = cycle.packages || [cycle];
  const many = packs.length > 1;
  const scanWords = (session) => `Verified by ${METHOD_WORD[session.auth_method] || "biometrics"}.`;
  const sittings = (hisSittings || []).flatMap((pkg) => pkg.items.filter((item) => item.sittings).map((item) => ({ ...item, pkg: pkg.name })));
  const total = packs.reduce((n, p) => n + p.sessions.length, 0);

  const renderSession = (session) => {
    const tied = docs.filter((d) => d.session === session.number);
    const report = tied.find((d) => d.url);
    const label = `Session ${session.cycle || session.number}`;
    const slot = { code: `SESSION-${session.number}`, name: `${many ? `${plainName(session.name)} ` : ""}${label} report`, optional: !reportsRequired, custom: true };
    const rows = report ? [report] : [...tied, slot];
    return (
      <div key={session.number} className="cyc-session">
        <div>
          <div className="cv-row-title">{label}</div>
          <div className="cv-row-sub">
            {formatDate(session.started_at)}, {formatTime(session.ended_at)}. {scanWords(session)}
          </div>
        </div>
        <DocumentChecklist
          documents={rows}
          onUpload={(doc, uploaded) => attachFile(session.number, doc, uploaded)}
          onRemoveDocument={report ? () => remove(report) : undefined}
          onFetchRecord={(i) => documents.attachRecord(docs.indexOf(rows[i]))}
          onDetachRecord={() => remove(report)}
          readOnly={readOnly}
          hideSummary
        />
        {!report && !readOnly && options.length > 0 && (
          <div className="cyc-record">
            <Dropdown compact ariaLabel={`Hospital record for ${label.toLowerCase()}`} value="" options={options} placeholder="Or use a hospital record" onChange={(id) => attachRecord(session.number, id)} />
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="cv-card" aria-label="Treatment sessions">
      <div className="cv-card-head">
        <h2 className="cv-card-title">Treatment sessions</h2>
        <span className="cv-card-meta">
          {many ? "" : (
            <>
              {plainName(cycle.name)} <span className="cv-mono">{cycle.code}</span>. {limitText(cycle)}
            </>
          )}
          The payer pays only the sessions recorded here.
        </span>
      </div>
      <div className="cv-card-body">
        {packs.map((pack) => (
          <div key={pack.code}>
            {many && (
              <div className="cv-row-title">
                {plainName(pack.name)} <span className="cv-mono">{pack.code}</span>
                {limitText(pack) ? <span className="cv-card-meta"> {limitText(pack)}</span> : null}
              </div>
            )}
            {pack.sessions.length === 0 && <div className="cv-card-meta">No sessions yet.</div>}
            {pack.sessions.map(renderSession)}
          </div>
        ))}
        {sittings.length > 0 && (
          <div className="cv-card-meta cv-sub-note-top">
            Hospital bill: {sittings.map((item) => `${item.pkg === item.name ? item.name : `${item.pkg}, ${item.name}`} ${item.used} of ${item.sittings} sittings`).join("; ")}. Only scanned sessions are paid.
          </div>
        )}
        <CourseEnd caseId={caseId} cycle={cycle} readOnly={readOnly} onSaved={onCourseChanged} />
        {total > 0 && <div className="cv-card-meta cv-sub-note-top">{reportsRequired ? "Attach a report for each session." : "Attach reports now or before the final claim."}</div>}
      </div>
    </section>
  );
}
