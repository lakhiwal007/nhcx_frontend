import { useEffect, useState } from "react";
import { api, markHandled } from "../../api";
import ConfirmModal from "../ui/ConfirmModal";
import { formatDate } from "../../lib/format.js";
import { currentAdmission, sortedVisits } from "./registryUtil";
import "../case/frame/case-v2.css";

const visitKey = (v) => String(v.admission_id ?? v.admission_no ?? v.started_at);

export default function StartVisitPrompt({ child, onCancel, onStart }) {
  const [state, setState] = useState({ id: null, visits: [], error: null });
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (!child) return undefined;
    let live = true;
    api
      .searchChildren({ child_id: Number(child.child_id) })
      .then((res) => {
        if (!live) return;
        const full = res?.children?.find((c) => String(c.child_id) === String(child.child_id));
        const visits = sortedVisits(full);
        setState({ id: child.child_id, visits, error: null });
        const latest = currentAdmission(visits);
        setPicked(latest ? visitKey(latest) : null);
      })
      .catch((err) => {
        markHandled(err);
        if (live) setState({ id: child.child_id, visits: [], error: err?.message || "The visits could not be read." });
      });
    return () => {
      live = false;
    };
  }, [child]);

  const ready = !!child && state.id === child.child_id;
  const visits = ready ? state.visits : [];
  const chosen = visits.find((v) => visitKey(v) === picked) || null;

  return (
    <ConfirmModal
      open={!!child}
      title="Start case for which visit?"
      subtitle={visits.length ? "The latest visit is picked. Change it if needed." : undefined}
      confirmLabel="Start case"
      busy={!!child && !ready}
      error={ready ? state.error : null}
      onCancel={onCancel}
      onConfirm={() => onStart(child, chosen)}
    >
      {!ready ? (
        <p className="cv-card-meta">Reading the visits…</p>
      ) : !visits.length ? (
        <p className="cv-card-meta">No visit found. The case starts without one.</p>
      ) : (
        <ul className="cc-close-list" role="radiogroup" aria-label="Visit">
          {visits.map((v) => (
            <li key={visitKey(v)} className="cc-close-row">
              <label className="cv-radio-label">
                <input type="radio" name="start-visit" checked={picked === visitKey(v)} onChange={() => setPicked(visitKey(v))} />
                <span className="cc-close-ref">{v.admission_no || `Visit ${v.admission_id}`}</span>
              </label>
              <span>{v.ended_at ? `Discharged ${formatDate(v.ended_at)}` : `Admitted ${formatDate(v.started_at)}`}</span>
              {v.ended_at && v.started_at && <span className="cc-close-when">admitted {formatDate(v.started_at)}</span>}
              {v.ward && <span className="cc-close-when">{v.ward}</span>}
            </li>
          ))}
        </ul>
      )}
    </ConfirmModal>
  );
}
