import { useState } from "react";
import { Drawer } from "../../ui/Overlay";
import { formatMoney } from "../../../lib/format.js";
import { DocumentChecklist } from "../../ui/Common";
import { useCaseDocuments } from "../../../hooks/case/useCaseDocuments";

const PROOF = [{ category: "attachment", name: "Proof the balance is owed", code: "ATTACHMENT" }];

export default function ReleaseDrawer({ open, onClose, owed, againstApproved, initialAmount, release, onSent }) {
  const [amount, setAmount] = useState(() => String(initialAmount || (owed > 0 ? owed : "") || ""));
  const [note, setNote] = useState("");
  const documents = useCaseDocuments(null, { seed: PROOF });
  const overLimit = owed > 0 && Number(amount) > owed;
  const valid = Number(amount) > 0 && !overLimit;
  const proven = documents.attached.length > 0;
  const close = () => {
    release.reset();
    onClose();
  };
  return (
    <Drawer
      open={open}
      onClose={release.busy ? undefined : close}
      title="Ask for the balance"
      subtitle="Ask the payer for what is still owed."
      width={520}
      footer={
        <>
          <button type="button" className="cv-btn" onClick={close} disabled={release.busy}>
            Cancel
          </button>
          <button
            type="button"
            className="cv-btn is-primary"
            aria-busy={release.busy}
            disabled={release.busy || !valid || !proven}
            title={valid && !proven ? "Attach the proof first." : undefined}
            onClick={() =>
              release.run({ amount, note, documents: documents.attached }).then((res) => {
                if (res) {
                  onSent?.(res);
                  onClose();
                }
              })
            }
          >
            {release.busy ? "Sending…" : `Ask for ${valid ? formatMoney(Number(amount)) : "the balance"}`}
          </button>
        </>
      }
    >
      {owed > 0 && <p className="cv-drawer-intro">The payer {againstApproved ? "approved" : "paid"} {formatMoney(owed)} less than was claimed. You can ask for up to that much.</p>}
      <label className="cv-field-stack">
        <span className="cv-field-key">Amount still owed (INR)</span>
        <input className="cv-ctl" type="number" min="0" step="0.01" max={owed > 0 ? owed : undefined} aria-invalid={overLimit || undefined} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {overLimit && <span className="cv-field-key" role="alert">Ask for {formatMoney(owed)} or less.</span>}
      </label>
      <label className="cv-field-stack cv-sub-note-top">
        <span className="cv-field-key">Note to the payer (optional)</span>
        <textarea className="cv-ctl cv-textarea" placeholder="Why the balance is owed" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="cv-field-stack cv-sub-note-top">
        <span className="cv-field-key">Proof for the payer</span>
        <DocumentChecklist
          documents={documents.documents}
          onUpload={(doc, uploaded) => documents.attach(documents.documents.indexOf(doc), uploaded)}
          readOnly={release.busy}
          hideSummary
        />
      </div>
      {release.error && (
        <div className="cv-notice is-bad cv-drawer-note" role="alert">
          <div className="cv-notice-body">{release.error}</div>
        </div>
      )}
    </Drawer>
  );
}
