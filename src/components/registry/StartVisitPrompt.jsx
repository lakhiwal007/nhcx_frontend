import { useEffect, useState } from "react";
import { api, markHandled } from "../../api";
import ConfirmModal from "../ui/ConfirmModal";
import VisitKindToggle from "../ui/VisitKindToggle";
import { formatDate } from "../../lib/format.js";
import { STANDING_LABELS, admissionsOf, currentAdmission, latestOpdVisit, opdVisitsOf, patientCases, sortedVisits, visitDiagnoses, visitKey, visitStanding } from "./registryUtil";
import "../case/frame/case-v2.css";

const openingKind = (visits) => {
  const stay = currentAdmission(visits);
  if (stay && !stay.ended_at) return "ipd";
  return opdVisitsOf(visits).length && !stay ? "opd" : "ipd";
};

export default function StartVisitPrompt({ child, onCancel, onStart }) {
  const [state, setState] = useState({ id: null, visits: [], cases: [], error: null });
  const [kind, setKind] = useState("ipd");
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
        const first = openingKind(visits);
        setState({ id: child.child_id, visits, cases: full ? patientCases(full) : [], error: null });
        setKind(first);
        const latest = first === "ipd" ? admissionsOf(visits)[0] : latestOpdVisit(visits) || opdVisitsOf(visits).at(-1);
        setPicked(latest ? visitKey(latest) : null);
      })
      .catch((err) => {
        markHandled(err);
        if (live) setState({ id: child.child_id, visits: [], cases: [], error: err?.message || "The visits could not be read." });
      });
    return () => {
      live = false;
    };
  }, [child]);

  const ready = !!child && state.id === child.child_id;
  const all = ready ? state.visits : [];
  const visits = kind === "opd" ? opdVisitsOf(all) : admissionsOf(all);
  const chosen = visits.find((v) => visitKey(v) === picked) || null;
  const pickedStanding = chosen ? visitStanding(chosen, all) : null;
  const offPick = pickedStanding && pickedStanding !== "latest" ? pickedStanding : null;
  const switchKind = (next) => {
    setKind(next);
    const first = next === "opd" ? latestOpdVisit(all) || opdVisitsOf(all).at(-1) : admissionsOf(all)[0];
    setPicked(first ? visitKey(first) : null);
  };

  return (
    <ConfirmModal
      open={!!child}
      title="Start case for which visit?"
      subtitle={visits.length ? "The latest visit is picked. Change it if needed." : undefined}
      confirmLabel={offPick === "upcoming" ? "Start on upcoming visit" : offPick ? "Start on older visit" : "Start case"}
      disabled={ready && kind === "opd" && !chosen}
      busy={!!child && !ready}
      error={ready ? state.error : null}
      onCancel={onCancel}
      onConfirm={() => onStart(child, chosen, state.cases, all)}
    >
      {!ready ? (
        <p className="cv-card-meta">Reading the visits…</p>
      ) : (
        <>
          <VisitKindToggle value={kind} onChange={switchKind} counts={{ ipd: admissionsOf(all).length, opd: opdVisitsOf(all).length }} />
          {!visits.length ? (
            <p className="cv-card-meta">{kind === "opd" ? "No OPD visit found. Book one in the hospital system first." : "No admission found. The case starts without one."}</p>
          ) : (
            <ul className="cc-close-list" role="radiogroup" aria-label="Visit">
              {visits.map((v) => (
                <li key={visitKey(v)} className={`cc-close-row${visitStanding(v, all) !== "latest" ? " is-past" : ""}`}>
                  <label className="cv-radio-label">
                    <input type="radio" name="start-visit" checked={picked === visitKey(v)} onChange={() => setPicked(visitKey(v))} />
                    <span className="cc-close-ref">{kind === "opd" ? `OPD visit · ${formatDate(v.started_at)}` : v.admission_no || `Visit ${v.admission_id}`}</span>
                  </label>
                  {kind === "opd" ? (
                    <span>{[v.primary_doctor?.name, visitDiagnoses(v).join(", ")].filter(Boolean).join(" · ") || "No diagnosis yet"}</span>
                  ) : (
                    <>
                      <span>{v.ended_at ? `Discharged ${formatDate(v.ended_at)}` : `Admitted ${formatDate(v.started_at)}`}</span>
                      {v.ended_at && v.started_at && <span className="cc-close-when">admitted {formatDate(v.started_at)}</span>}
                    </>
                  )}
                  {v.ward && <span className="cc-close-when">{v.ward}</span>}
                  {visitStanding(v, all) !== "latest" && <span className="cc-close-when">{STANDING_LABELS[visitStanding(v, all)]}</span>}
                </li>
              ))}
            </ul>
          )}
          {offPick && (
            <div className="cv-notice is-warn" role="status">
              <div className="cv-notice-body">{offPick === "upcoming" ? "Upcoming visit. It hasn't happened yet." : "Older visit. Cases normally start on the latest visit."}</div>
            </div>
          )}
        </>
      )}
    </ConfirmModal>
  );
}
