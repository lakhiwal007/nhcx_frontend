import { useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import BrandMark from "../shell/BrandMark";
import { APP_STEPS, CASE_STEPS } from "./walkthrough";
import { STOPS } from "./journey";
import { useRailScroll } from "./useRailScroll";

const NAV = ["Work Queue", "Cashless Cases", "Patient Registry", "Communications", "Payments", "Analytics"];

function AppSketch({ item }) {
  const inCase = item.step != null;
  const active = inCase ? "Cashless Cases" : item.nav;
  return (
    <div className="hw-sketch" aria-hidden="true">
      <div className="hw-sk-side">
        <span className="hw-sk-brand">
          <BrandMark size={18} />
        </span>
        {NAV.map((label) => (
          <span key={label} className={`hw-sk-nav${label === active ? " is-on" : ""}`}>
            {label}
          </span>
        ))}
      </div>
      <div className="hw-sk-main">
        {inCase ? (
          <div className="hw-sk-steps">
            {CASE_STEPS.map((label, k) => (
              <span key={label} className={k < item.step ? "is-done" : k === item.step ? "is-on" : ""}>
                {label}
              </span>
            ))}
          </div>
        ) : (
          <div className="hw-sk-title">{item.nav}</div>
        )}
        <div className="hw-sk-body">
          <div className="hw-sk-list">
            {item.rows.map(([tone, label]) => (
              <span key={label} className={`hw-sk-row is-${tone}`}>
                <i />
                {label}
              </span>
            ))}
          </div>
          <div className="hw-sk-pane">
            <b>{item.pane}</b>
            <span className="hw-sk-line" />
            <span className="hw-sk-line is-short" />
            <span className="hw-sk-line" />
            <span className="hw-sk-btn">{item.button}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AppWalkthrough({ onJourney }) {
  const [params, setParams] = useSearchParams();
  const at = Math.max(0, APP_STEPS.findIndex((s) => s.id === params.get("screen")));
  const item = APP_STEPS[at];
  const stop = item.journey && STOPS.find((s) => s.id === item.journey);
  const railRef = useRef(null);
  useRailScroll(railRef, item.id);

  const go = (k) => {
    const next = new URLSearchParams(params);
    next.set("screen", APP_STEPS[k].id);
    setParams(next, { replace: true });
  };

  return (
    <section className="hw-split" aria-label="Using the app">
      <ol className="hw-rail is-numbered" ref={railRef} role="tablist" aria-label="Screens" data-tour="app-list">
        {APP_STEPS.map((s, k) => (
          <li key={s.id}>
            <button type="button" role="tab" aria-selected={k === at} className={k < at ? "is-past" : ""} title={s.goal} onClick={() => go(k)}>
              <em>{k + 1}</em>
              <b>{s.name}</b>
              <span>{s.goal}</span>
            </button>
          </li>
        ))}
      </ol>

      <article className="hw-panel hw-detail" role="tabpanel" aria-label={item.name}>
        <div className="hw-panel-head">
          <h2>{item.name}</h2>
          <p>{item.goal}</p>
        </div>
        <AppSketch item={item} />
        <div className="hw-body">
          <div className="hw-card">
            <span className="hw-who">What you do</span>
            <ol className="hw-steps">
              {item.do.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <div className="hw-walk-actions">
              {stop && (
                <button type="button" className="btn-modern btn-outline-modern hw-link-btn" onClick={() => onJourney(stop.id)}>
                  See {stop.name} in the journey
                  <ArrowRight size={16} />
                </button>
              )}
              {item.route && (
                <Link className="btn-modern btn-outline-modern hw-link-btn" to={item.route}>
                  Open {item.nav}
                  <ArrowRight size={16} />
                </Link>
              )}
            </div>
          </div>
          <dl className="hw-facts">
            <div>
              <dt>Where</dt>
              <dd>{item.step != null ? `Case, step ${item.step + 1}: ${CASE_STEPS[item.step]}` : item.nav}</dd>
            </div>
            <div>
              <dt>Before you move on</dt>
              <dd>{item.check}</dd>
            </div>
          </dl>
        </div>
        <div className="hw-bar">
          <span className="hw-count wq-num">
            Screen {at + 1} of {APP_STEPS.length}
          </span>
          <div className="hw-controls">
            <button type="button" className="btn-modern btn-outline-modern hw-icon-btn" aria-label="Back" disabled={at === 0} onClick={() => go(at - 1)}>
              <ChevronLeft size={18} />
            </button>
            <button type="button" className="btn-modern btn-primary-modern" disabled={at === APP_STEPS.length - 1} onClick={() => go(at + 1)}>
              Next screen
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </article>
    </section>
  );
}
