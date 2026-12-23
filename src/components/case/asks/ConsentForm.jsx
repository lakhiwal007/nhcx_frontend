import { useEffect, useState } from "react";
import { api } from "../../../api";
import FormEditor from "./PayerForms";

const isSigned = (form) => form.items.filter((it) => it.type === "attachment" && it.required).every((it) => it.file);

export default function ConsentForm({ caseId, stage, readOnly, onState, reloadKey }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!caseId) return;
    let live = true;
    api
      .getPayerForms(caseId, stage)
      .then((res) => {
        if (!live) return;
        const consent = (res?.forms || []).find((f) => f.consent) || null;
        setForm(consent);
        setError(null);
        onState?.(consent ? (isSigned(consent) ? "signed" : "missing") : null);
      })
      .catch((err) => live && setError(err?.message || "Could not load the consent form."));
    return () => {
      live = false;
    };
  }, [caseId, stage, reloadKey, onState]);

  if (error) return <div className="cv-notice is-warn"><div className="cv-notice-body">{error} Reload the page to try again.</div></div>;
  if (!form) return null;
  const signed = isSigned(form);
  return (
    <section className="cv-card" aria-label={form.title}>
      <div className="cv-card-head">
        <h2 className="cv-card-title">{form.title}</h2>
        <span className="cv-card-meta">In place of the scan</span>
      </div>
      <div className="cv-row">
        <span className={`cv-chip cv-row-badge ${signed ? "is-ok" : "is-bad"}`}>{signed ? "Signed" : "Required"}</span>
        <div className="cv-row-body">
          <div className="cv-row-title">Signed declaration</div>
          <div className="cv-row-sub">{signed ? "Goes with this request." : "Upload it if the patient cannot be scanned."}</div>
        </div>
        <button type="button" className="cv-btn" onClick={() => setOpen(true)}>
          {readOnly ? "View" : signed ? "Edit" : "Fill"}
        </button>
      </div>
      {open && (
        <FormEditor
          caseId={caseId}
          stage={stage}
          form={form}
          readOnly={readOnly}
          lockedBy="account"
          onClose={() => setOpen(false)}
          onSaved={(saved) => {
            setForm(saved);
            setOpen(false);
            onState?.(isSigned(saved) ? "signed" : "missing");
          }}
        />
      )}
    </section>
  );
}
