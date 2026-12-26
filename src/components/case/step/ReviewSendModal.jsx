import { useState } from "react";
import { Check } from "lucide-react";
import ConfirmModal from "../../ui/ConfirmModal";
import PayerName from "../../ui/PayerName";

export const SENDING_LABEL = "Sending to the payer…";
export const SLOW_TEXT = "NHCX is slow right now. Still sending, so keep this open and don't press again.";

export default function ReviewSendModal({ ctx, open, facts, rows, sendLabel, onCancel, onConfirm, busy = false, error }) {
  const [sending, setSending] = useState(false);
  const [tried, setTried] = useState(false);
  const payerId = ctx.cashlessCase?.payer_id;
  const payerName = ctx.caseState.payer?.name;
  const done = rows.filter((r) => r.tone === "ok");
  const stillOpen = rows.filter((r) => r.tone === "warn" && !r.his).length;
  return (
    <ConfirmModal
      open={open}
      title="Check before you send"
      subtitle="This goes to the payer. You can't change it after."
      confirmLabel={sendLabel}
      cancelLabel="Go back"
      busy={sending || busy}
      busyLabel={SENDING_LABEL}
      slowText={SLOW_TEXT}
      error={tried ? error : null}
      onCancel={() => {
        setTried(false);
        onCancel();
      }}
      onConfirm={async () => {
        setTried(true);
        setSending(true);
        try {
          await onConfirm();
        } finally {
          setSending(false);
        }
      }}
    >
      <div className="cv-review-facts">
        {[["Patient", ctx.patient?.name], ["Payer", (payerId || payerName) && <PayerName id={payerId} name={payerName} showCode />], ...facts]
          .filter((f) => f && f[1] != null && f[1] !== "")
          .map(([label, value]) => (
            <div key={label} className="cv-rkv">
              <span>{label}</span>
              <b>{value}</b>
            </div>
          ))}
      </div>
      {stillOpen > 0 && (
        <div className="cv-notice is-warn cv-review-note">
          <div className="cv-notice-body">
            {stillOpen === 1 ? "1 thing you could still check. You can send without it." : `${stillOpen} things you could still check. You can send without them.`}
          </div>
        </div>
      )}
      {done.length > 0 && (
        <>
          <p className="cv-card-meta cv-review-title">Going with it</p>
          <ul className="cv-review-list">
            {done.map((row, i) => (
              <li key={row.id} style={{ "--i": i }}>
                <Check size={14} aria-hidden="true" />
                <span>{row.name}</span>
                <em>{row.fact}</em>
              </li>
            ))}
          </ul>
        </>
      )}
    </ConfirmModal>
  );
}
