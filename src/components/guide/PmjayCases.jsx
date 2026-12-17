import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PMJAY_CASES } from "./pmjay";
import { STOPS } from "./journey";
import { useRailScroll } from "./useRailScroll";

export default function PmjayCases({ tech, onJourney }) {
  const [params, setParams] = useSearchParams();
  const picked = PMJAY_CASES.find((c) => c.id === params.get("case")) || PMJAY_CASES[0];
  const stop = STOPS.find((s) => s.id === picked.journey);
  const railRef = useRef(null);
  useRailScroll(railRef, picked.id);

  const choose = (id) => {
    const next = new URLSearchParams(params);
    next.set("case", id);
    setParams(next, { replace: true });
  };

  return (
    <section className="hw-split" aria-label="PMJAY cases">
      <ul className="hw-rail" ref={railRef} role="tablist" aria-label="PMJAY cases" data-tour="pmjay-list">
        {PMJAY_CASES.map((c) => (
          <li key={c.id}>
            <button type="button" role="tab" aria-selected={c.id === picked.id} title={c.what} onClick={() => choose(c.id)}>
              <b>{c.name}</b>
              <span>{c.what}</span>
            </button>
          </li>
        ))}
      </ul>

      <article className="hw-panel hw-detail" role="tabpanel" aria-label={picked.name}>
        <div className="hw-panel-head">
          <h2>{picked.name}</h2>
          <p>{picked.what}</p>
        </div>
        <div className="hw-body">
          <div className="hw-card">
            <span className="hw-who">In this app</span>
            <ol className="hw-steps">
              {picked.app.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            {tech && (
              <p className="hw-tech-line">
                <b>Technical side</b>
                {picked.tech}
              </p>
            )}
            {stop && (
              <button type="button" className="btn-modern btn-outline-modern hw-link-btn" onClick={() => onJourney(stop.id)}>
                See {stop.name} in the journey
                <ArrowRight size={16} />
              </button>
            )}
          </div>
          <dl className="hw-facts">
            <div>
              <dt>When</dt>
              <dd>{picked.when}</dd>
            </div>
            <div>
              <dt>What PMJAY does</dt>
              <dd>{picked.payer}</dd>
            </div>
          </dl>
        </div>
      </article>
    </section>
  );
}
