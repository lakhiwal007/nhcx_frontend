import { useEffect, useState } from "react";
import { Modal } from "./Overlay";

const SLOW_MS = 10000;

export default function ConfirmModal({
  open,
  title,
  subtitle,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  busyLabel = "Working…",
  slowText,
  disabled = false,
  error,
  onCancel,
  onConfirm,
  width = 520,
  children,
}) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!busy || !slowText) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy, slowText]);

  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={title} subtitle={subtitle} width={width}>
      {children && <div className={`confirm-body${busy ? " is-sending" : ""}`}>{children}</div>}
      {busy && slow && slowText && (
        <div className="cv-notice is-info confirm-error" role="status">
          <div className="cv-notice-body">{slowText}</div>
        </div>
      )}
      {error && !busy && (
        <div className="cv-notice is-bad confirm-error" role="alert">
          <div className="cv-notice-body">{error}</div>
        </div>
      )}
      <div className="confirm-actions">
        <button type="button" className="cv-btn" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`cv-btn ${danger ? "is-danger-fill" : "is-primary"}${busy ? " is-sending" : ""}`}
          onClick={busy ? undefined : onConfirm}
          disabled={disabled && !busy}
          aria-disabled={busy || undefined}
        >
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
