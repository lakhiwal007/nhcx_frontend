import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { api } from "../../../api";
import { ViewFile } from "../../ui/Common";
import RefreshButton from "../../ui/RefreshButton";

export default function SentFiles({ caseId, stage, sayNone = false }) {
  const [state, setState] = useState({ key: null, files: [] });
  const [reloads, setReloads] = useState(0);
  const key = `${caseId}|${stage}`;

  useEffect(() => {
    if (!caseId) return;
    let live = true;
    api
      .getCaseFiles(caseId, stage)
      .then((res) => live && setState({ key, files: res?.files || [] }))
      .catch((err) => {
        if (err) err.handled = true;
        if (live) setState({ key, files: [], failed: true });
      });
    return () => {
      live = false;
    };
  }, [caseId, stage, key, reloads]);

  const files = state.key === key ? state.files : [];
  const leg = stage === "claim" ? "claim" : "pre-auth";
  if (files.length === 0) {
    if (!sayNone || state.key !== key) return null;
    return (
      <section className="cv-card" aria-label="Files sent to the payer">
        <div className="cv-card-head">
          <h2 className="cv-card-title">Files sent to the payer</h2>
          <RefreshButton iconOnly label="Refresh the files" onClick={() => setReloads((n) => n + 1)} />
        </div>
        <div className="cv-card-body cv-card-meta">{state.failed ? "The files could not be read. Press refresh to try again." : `No files went with the latest ${leg}.`}</div>
      </section>
    );
  }

  return (
    <section className="cv-card" aria-label="Files sent to the payer">
      <div className="cv-card-head">
        <h2 className="cv-card-title">Files sent to the payer</h2>
        <span className="cv-card-meta">
          {files.length} {files.length === 1 ? "file" : "files"} went with the latest {leg}
        </span>
        <RefreshButton iconOnly label="Refresh the files" onClick={() => setReloads((n) => n + 1)} />
      </div>
      <div className="cv-card-body">
        <div className="doc-list">
          {files.map((file) => (
            <div key={file.sequence} className="doc-row is-attached">
              <CheckCircle2 size={17} className="doc-icon" aria-hidden="true" />
              <div className="doc-main">
                <div className="doc-name">{file.title}</div>
                {file.code && (
                  <div className="doc-meta">
                    <span className="cv-mono">{file.code}</span>
                  </div>
                )}
              </div>
              <div className="doc-actions">
                <span className="cv-chip is-ok doc-attached">
                  <CheckCircle2 size={11} aria-hidden="true" /> Sent
                </span>
                <ViewFile name={file.title} load={() => api.getCaseFile(caseId, { stage, sequence: file.sequence })} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
