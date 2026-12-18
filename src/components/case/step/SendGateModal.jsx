import ConfirmModal from "../../ui/ConfirmModal";
import { SENDING_LABEL, SLOW_TEXT } from "./ReviewSendModal";

export default function SendGateModal({
  gate,
  title = "Send without these?",
  subtitle = "Allowed, but the payer may query.",
  sendLabel = "Send anyway",
  busy = false,
  sendError,
  children,
}) {
  return (
    <ConfirmModal
      open={gate.open}
      title={title}
      subtitle={subtitle}
      confirmLabel={sendLabel}
      cancelLabel="Go back"
      busy={gate.saving || busy}
      busyLabel={gate.saving ? "Saving the reason…" : SENDING_LABEL}
      slowText={SLOW_TEXT}
      disabled={!gate.reason.trim()}
      error={gate.error || (gate.failed ? sendError || "Not sent. Try again." : null)}
      onCancel={gate.cancel}
      onConfirm={gate.proceed}
    >
      <ul className="cv-gate-list">
        {gate.waived.map((ask) => (
          <li key={`${ask.kind || "item"}-${ask.code || ask.form_url || ask.display}`}>{ask.display || ask.name || ask.code}</li>
        ))}
      </ul>
      {children}
      <label className="cv-gate-reason">
        <span className="cv-card-meta">Reason (kept as a case note)</span>
        <textarea className="cv-ctl cv-textarea" value={gate.reason} onChange={(e) => gate.setReason(e.target.value)} />
      </label>
    </ConfirmModal>
  );
}
