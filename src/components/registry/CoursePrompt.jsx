import ConfirmModal from "../ui/ConfirmModal";
import { formatCaseRef, formatDate } from "../../lib/format.js";
import "../case/frame/case-v2.css";

export default function CoursePrompt({ course }) {
  const { prompt, busy, error, close, confirm, startNew } = course;
  const c = prompt?.course;
  const ref = c ? formatCaseRef(c.cashless_case_id) : "";
  const done = c?.course ? (c.course.max_sessions ? `${c.course.sessions} of ${c.course.max_sessions} sessions done` : `${c.course.sessions} sessions done`) : "";
  const visit = prompt?.visit;

  return (
    <ConfirmModal
      open={!!prompt}
      title="Is this visit a session of the open course?"
      subtitle={c ? `${c.course?.name || "Cyclic package"} on ${ref}. ${done}.` : undefined}
      confirmLabel={`Record on ${ref}`}
      busy={busy}
      error={error}
      onCancel={close}
      onConfirm={confirm}
    >
      <p className="cv-card-meta">
        {visit?.admission_no || "This admission"}
        {visit?.started_at ? `, admitted ${formatDate(visit.started_at)}` : ""}. A cyclic course has one pre-auth and one claim. Each visit adds a session to it.
      </p>
      <div className="cv-notice-actions">
        <button type="button" className="cv-btn" disabled={busy} onClick={startNew}>
          Start a new case instead
        </button>
      </div>
    </ConfirmModal>
  );
}
