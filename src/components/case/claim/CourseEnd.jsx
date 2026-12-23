import { useState } from "react";
import { api } from "../../../api";
import { useSend } from "../../../hooks/util/useSend";
import { formatDateTime, plainName } from "../../../lib/format.js";
import Dropdown from "../../ui/Dropdown";
import { shortPacks } from "./courseState";

const REASONS = [
  { value: "stopped", label: "The patient stopped coming" },
  { value: "lama", label: "The patient left against medical advice" },
  { value: "death", label: "The patient died" },
  { value: "other", label: "Another reason" },
];

const sessionsWord = (n) => `${n} ${n === 1 ? "session" : "sessions"}`;

export default function CourseEnd({ caseId, cycle, readOnly, onSaved }) {
  const [form, setForm] = useState({ reason: "", note: "" });
  const [open, setOpen] = useState(false);
  const save = useSend(
    async (next) => {
      await api.patchCashlessPatientContext(caseId, { patient_context: { course_ended: next } });
      await onSaved?.();
      return next;
    },
    { success: (next) => (next ? "Course marked as ended early" : "Course reopened"), onDone: () => setOpen(false) },
  );

  const ended = cycle.ended || null;
  const short = shortPacks(cycle);
  if (!ended && short.length === 0) return null;

  const ready = form.reason && (form.reason !== "other" || form.note.trim());
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const next = short.map((p) => p.next_allowed_at).filter(Boolean).sort()[0];

  if (ended) {
    return (
      <div className="cv-sub-note-top">
        <div className="cv-notice is-warn">
          <div className="cv-notice-body">
            Course ended early after {sessionsWord(ended.sessions ?? 0)}: {ended.reason_label}
            {ended.note ? `. ${ended.note}` : ""}
            {ended.by_name ? ` · ${ended.by_name}` : ""}
            {ended.at ? ` · ${formatDateTime(ended.at)}` : ""}. The payer pays only the sessions recorded.
          </div>
          {!readOnly && (
            <div className="cv-notice-actions">
              <button type="button" className="cv-btn" disabled={save.busy} onClick={() => save.run(null)}>
                {save.busy ? "Reopening…" : "Reopen the course"}
              </button>
            </div>
          )}
        </div>
        {save.error && (
          <div className="cv-notice is-bad" role="alert">
            <div className="cv-notice-body">{save.error}</div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="cv-sub-note-top">
      <div className="cv-notice is-warn">
        <div className="cv-notice-body">
          {short.map((p) => `${p.sessions.length} of ${p.approved_sessions} approved sessions done${short.length > 1 ? ` for ${plainName(p.name)}` : ""}`).join(". ")}. Send the claim after the last session
          {next ? `. Next session from ${formatDateTime(next)}` : ""}.
        </div>
        {!readOnly && !open && (
          <div className="cv-notice-actions">
            <button type="button" className="cv-btn" onClick={() => setOpen(true)}>
              The course ended early
            </button>
          </div>
        )}
      </div>
      {open && (
        <>
          <div className="cv-chosen-field">
            <span className="cv-card-meta">Why the course ended</span>
            <Dropdown value={form.reason} options={REASONS} onChange={set("reason")} placeholder="Choose the reason" ariaLabel="Why the course ended" />
          </div>
          <label className="cv-chosen-field">
            <span className="cv-card-meta">{form.reason === "other" ? "Note (needed)" : "Note"}</span>
            <input className="cv-ctl" maxLength={300} aria-label="Note on why the course ended" value={form.note} onChange={(ev) => set("note")(ev.target.value)} />
          </label>
          <div className="cv-card-meta">The claim then goes with the sessions recorded, and the payer pays only those.</div>
          {save.error && (
            <div className="cv-notice is-bad" role="alert">
              <div className="cv-notice-body">{save.error}</div>
            </div>
          )}
          <div className="cv-notice-actions">
            <button type="button" className="cv-btn is-primary" disabled={!ready || save.busy} onClick={() => save.run({ reason: form.reason, note: form.note.trim() || undefined })}>
              {save.busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="cv-btn" disabled={save.busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
