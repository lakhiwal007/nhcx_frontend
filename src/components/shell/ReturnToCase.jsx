import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { clearReturn, readReturn, returnState } from "../../shell/returnToCase";

export default function ReturnToCase() {
  const navigate = useNavigate();
  const location = useLocation();
  if (location.pathname.startsWith("/case/")) return null;
  const entry = readReturn();
  if (!entry) return null;
  const label = [entry.patientName, entry.stageLabel].filter(Boolean).join(" · ") || "the case";
  const shortLabel = entry.patientName?.trim().split(/\s+/)[0] || "case";
  const back = () => {
    const state = returnState(entry);
    clearReturn();
    navigate(`${entry.path}${entry.search || ""}`, { state });
  };
  return (
    <button type="button" className="back-btn return-to-case" onClick={back} title={`Back to ${label}`} aria-label={`Back to ${label}`}>
      <ArrowLeft size={14} aria-hidden="true" />
      <span className="return-to-case-text is-full">Back to {label}</span>
      <span className="return-to-case-text is-short">{shortLabel}</span>
    </button>
  );
}
