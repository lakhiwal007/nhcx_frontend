import { useState } from "react";
import { api } from "../../../api";
import { useSend } from "../../../hooks/util/useSend";
import { formatMoney, formatDateTime } from "../../../lib/format.js";
import Dropdown from "../../ui/Dropdown";
import PackageMoneyLine from "../../eligibility/PackageMoneyLine";

const REASONS = [
  { value: "outside_package", label: "A service outside any package, or care outside the PMJAY episode" },
  { value: "patient_choice", label: "A room or extra the patient chose above their entitlement" },
  { value: "other", label: "Another reason" },
];

const WARNING = "PMJAY does not allow charging for a covered treatment. Keep the reason on file.";

export default function PatientShare({ caseId, money, locked, onSaved }) {
  const share = money?.patient_share || null;
  const [form, setForm] = useState(() => ({ amount: share?.amount != null ? String(share.amount) : "", reason: share?.reason || "", note: share?.note || "" }));
  const [open, setOpen] = useState(false);
  const save = useSend(
    async (next) => {
      await api.patchCashlessPatientContext(caseId, { patient_context: { patient_share: next } });
      await onSaved?.();
      return next;
    },
    { success: (next) => (next ? "Patient share saved" : "Patient share cleared"), onDone: () => setOpen(false) },
  );
  if (!money) return null;

  const notCovered = money.not_covered ?? null;
  const advance = money.advance ?? null;
  const amount = Number(form.amount);
  const tooMuch = notCovered != null && amount > notCovered;
  const ready = amount > 0 && !tooMuch && form.reason && (form.reason !== "other" || form.note.trim());
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <section className="cv-card" aria-label="HIS bill against the PMJAY packages">
      <div className="cv-card-head">
        <h2 className="cv-card-title">HIS bill against the packages</h2>
        {notCovered != null ? <span className="cv-chip is-warn">{formatMoney(notCovered)} not covered</span> : <span className="cv-chip is-ok">Covered</span>}
      </div>
      <div className="cv-card-body">
        <PackageMoneyLine money={money} />
        {notCovered != null && (
          <>
            <div className="cv-kv">
              <span>Not covered by the packages</span>
              <span>{formatMoney(notCovered)}</span>
            </div>
            <div className="cv-kv">
              <span>Patient pays</span>
              <span>{share ? formatMoney(share.amount) : "Nothing marked"}</span>
            </div>
            <div className="cv-kv">
              <span>Hospital absorbs</span>
              <span>{formatMoney(money.hospital_absorbs ?? notCovered)}</span>
            </div>
          </>
        )}
        {advance != null && (
          <div className="cv-kv">
            <span>Advance paid at the HIS</span>
            <span>
              {formatMoney(advance)} · {share ? "adjust it against what the patient pays, refund the rest" : "refund or adjust it"}
            </span>
          </div>
        )}
        {share && (
          <div className="cv-card-meta">
            Marked for the patient: {share.reason_label}
            {share.note ? `. ${share.note}` : ""}
            {share.by_name ? ` · ${share.by_name}` : ""}
            {share.at ? ` · ${formatDateTime(share.at)}` : ""}
          </div>
        )}
      </div>
      {notCovered != null && !locked && !open && (
        <div className="cv-card-body">
          <button type="button" className="cv-btn" onClick={() => setOpen(true)}>
            {share ? "Change what the patient pays" : "Collect from patient"}
          </button>
          {share && (
            <button type="button" className="cv-btn" style={{ marginLeft: 8 }} disabled={save.busy} onClick={() => save.run(null)}>
              Clear
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="cv-card-body">
          <div className="cv-notice is-warn">
            <div className="cv-notice-body">{WARNING}</div>
          </div>
          <label className="cv-chosen-field">
            <span className="cv-card-meta">Amount the patient pays, at most {formatMoney(notCovered)}</span>
            <input className="cv-ctl cv-mono" type="number" min="1" max={notCovered ?? undefined} placeholder="₹" aria-label="Amount the patient pays" value={form.amount} onChange={(ev) => set("amount")(ev.target.value)} />
          </label>
          {tooMuch && <div className="cv-card-meta" role="alert" style={{ color: "var(--error)" }}>More than the part the packages don't cover.</div>}
          <div className="cv-chosen-field">
            <span className="cv-card-meta">Why the patient pays</span>
            <Dropdown value={form.reason} options={REASONS} onChange={set("reason")} placeholder="Choose the reason" ariaLabel="Why the patient pays" />
          </div>
          <label className="cv-chosen-field">
            <span className="cv-card-meta">{form.reason === "other" ? "Note (needed)" : "Note"}</span>
            <input className="cv-ctl" maxLength={300} aria-label="Note" value={form.note} onChange={(ev) => set("note")(ev.target.value)} />
          </label>
          {save.error && (
            <div className="cv-notice is-bad" role="alert">
              <div className="cv-notice-body">{save.error}</div>
            </div>
          )}
          <div className="cv-notice-actions">
            <button type="button" className="cv-btn is-primary" disabled={!ready || save.busy} onClick={() => save.run({ amount: form.amount, reason: form.reason, note: form.note.trim() || undefined })}>
              {save.busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="cv-btn" disabled={save.busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
