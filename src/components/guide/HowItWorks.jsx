import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Clock, Compass, Link2, Lock, Pause, Play } from "lucide-react";
import { IDEAS, LANE_NAMES, STOPS, TOUR, stepsOf } from "./journey";
import { Envelope, ExchangeArt, HospitalArt, PayerArt } from "./JourneyArt";
import GuideTour from "./GuideTour";
import PmjayCases from "./PmjayCases";
import AppWalkthrough from "./AppWalkthrough";
import "./how-it-works.css";

const TECH_KEY = "nhcx_hw_tech";
const TOUR_KEY = "nhcx_hw_tour_seen";
const PLAY_MS = 2600;
const IDEA_ICON = { lock: Lock, clock: Clock, swap: ArrowLeftRight, link: Link2 };
const LANES = ["h", "n", "p"];
const LANE_ART = { h: HospitalArt, n: ExchangeArt, p: PayerArt };
const LANE_NOTE = { h: "Staff, in this app", n: "Checks and carries", p: "Decides and pays" };
const VIEWS = [
  { id: "journey", label: "The journey" },
  { id: "pmjay", label: "PMJAY cases" },
  { id: "app", label: "Using the app" },
];

const readFlag = (key) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const writeFlag = (key, on) => {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    return;
  }
};

const forward = (p) => {
  if (p.i < stepsOf(STOPS[p.s]).length - 1) return { s: p.s, i: p.i + 1 };
  if (p.s < STOPS.length - 1) return { s: p.s + 1, i: 0 };
  return p;
};
const backward = (p) => {
  if (p.i > 0) return { s: p.s, i: p.i - 1 };
  if (p.s > 0) return { s: p.s - 1, i: stepsOf(STOPS[p.s - 1]).length - 1 };
  return p;
};
const isTyping = (el) => !!el?.closest?.("input, textarea, select, [contenteditable=true]");

function JourneyView({ tech, touring }) {
  const [params, setParams] = useSearchParams();
  const [pos, setPos] = useState(() => ({ s: Math.max(0, STOPS.findIndex((o) => o.id === params.get("part"))), i: 0 }));
  const [playing, setPlaying] = useState(false);
  const lanesRef = useRef(null);
  const artRefs = useRef({});
  const envRef = useRef(null);
  const tagRef = useRef(null);
  const trackRef = useRef(null);
  const stripRef = useRef(null);
  const posRef = useRef(pos);
  const shownStop = useRef(pos.s);

  const stop = STOPS[pos.s];
  const steps = stepsOf(stop);
  const step = steps[pos.i];
  const split = stop.ask.length;
  const answering = pos.i >= split;
  const atStart = pos.s === 0 && pos.i === 0;
  const atEnd = pos.s === STOPS.length - 1 && pos.i === steps.length - 1;

  const place = useCallback(() => {
    const box = lanesRef.current;
    const env = envRef.current;
    const tag = tagRef.current;
    const track = trackRef.current;
    if (!box || !env || !tag || !track) return;
    const stacked = window.matchMedia("(max-width: 640px)").matches;
    const b = box.getBoundingClientRect();
    const w = env.getBoundingClientRect().width;
    const h = (w * 42) / 56;
    const spot = (at) => {
      const r = artRefs.current[at]?.getBoundingClientRect();
      if (!r) return [0, 0];
      return stacked ? [r.left - b.left - w / 2 - 24, r.top - b.top + r.height / 2] : [r.left - b.left + r.width / 2, r.top - b.top - w * 0.42];
    };
    const at = stepsOf(STOPS[posRef.current.s])[posRef.current.i].at;
    const [x, y] = spot(at);
    env.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
    const tw = tag.offsetWidth;
    const th = tag.offsetHeight;
    tag.style.transform = stacked ? `translate(${x - tw / 2}px, ${y + h / 2 + 4}px)` : `translate(${x - tw / 2}px, ${y - h / 2 - th - 6}px)`;
    const a = spot("h");
    const c = spot("p");
    track.className = `hw-track ${stacked ? "is-v" : "is-h"}`;
    Object.assign(track.style, stacked ? { left: `${a[0]}px`, top: `${a[1]}px`, height: `${c[1] - a[1]}px`, width: "0px" } : { left: `${a[0]}px`, top: `${a[1]}px`, width: `${c[0] - a[0]}px`, height: "0px" });
  }, []);

  useLayoutEffect(() => {
    posRef.current = pos;
    const box = lanesRef.current;
    const jump = shownStop.current !== pos.s;
    shownStop.current = pos.s;
    if (jump) box?.classList.add("is-jump");
    place();
    const strip = stripRef.current;
    const chip = strip?.children[pos.s];
    if (strip && chip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = chip.offsetLeft - strip.offsetLeft - 24;
    if (!jump) return undefined;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => box?.classList.remove("is-jump"));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
      box?.classList.remove("is-jump");
    };
  }, [pos, place]);

  useEffect(() => {
    const box = lanesRef.current;
    if (!box) return undefined;
    const ro = new ResizeObserver(place);
    ro.observe(box);
    return () => ro.disconnect();
  }, [place]);

  useEffect(() => {
    if (params.get("part") === stop.id) return;
    const next = new URLSearchParams(params);
    next.set("part", stop.id);
    setParams(next, { replace: true });
  }, [stop.id, params, setParams]);

  useEffect(() => {
    if (!playing || touring) return undefined;
    const timer = setInterval(() => {
      const p = posRef.current;
      const q = forward(p);
      if (q === p) setPlaying(false);
      else setPos(q);
    }, PLAY_MS);
    return () => clearInterval(timer);
  }, [playing, touring]);

  useEffect(() => {
    if (touring) return undefined;
    const onKey = (e) => {
      if (isTyping(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight") {
        setPlaying(false);
        setPos(forward);
      } else if (e.key === "ArrowLeft") {
        setPlaying(false);
        setPos(backward);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [touring]);

  const goTo = (s, i) => {
    setPlaying(false);
    setPos({ s, i });
  };
  const togglePlay = () => {
    if (playing) return setPlaying(false);
    if (atEnd) setPos({ s: 0, i: 0 });
    setPlaying(true);
  };

  const facts = [
    ["When", stop.when],
    ["What goes in", stop.ins],
    ["Possible answers", stop.outs],
  ];
  const techFacts = [
    ["Endpoints", stop.api],
    ["FHIR resources", stop.fhir],
    ["Workflow id", stop.wf],
  ];

  return (
    <>
      <ol className="hw-strip" ref={stripRef} aria-label="Exchanges in a cashless case" data-tour="strip">
        {STOPS.map((o, k) => (
          <li key={o.id} className={`${k < pos.s ? "is-done" : ""}${o.optional ? " is-optional" : ""}`}>
            <button type="button" aria-current={k === pos.s ? "step" : undefined} onClick={() => goTo(k, 0)}>
              {o.name}
            </button>
          </li>
        ))}
      </ol>
      <p className="hw-sample">
        Sample case: a child admitted with pneumonia, estimate ₹40,000. <span className="hw-optional-key">Only when needed</span>
      </p>

      <section className="hw-panel" aria-label="Transaction journey">
        <div className="hw-panel-head">
          <h2>{stop.name}</h2>
          <p>{stop.what}</p>
        </div>

        <div className="hw-lanes" ref={lanesRef} data-tour="lanes">
          <div className="hw-track" ref={trackRef} />
          {LANES.map((at) => {
            const Art = LANE_ART[at];
            return (
              <div key={at} className={`hw-lane${step.at === at ? " is-on" : ""}`}>
                <div className="hw-art" ref={(el) => (artRefs.current[at] = el)}>
                  <Art />
                </div>
                <div className="hw-lane-text">
                  <b>{LANE_NAMES[at]}</b>
                  <span>{LANE_NOTE[at]}</span>
                </div>
              </div>
            );
          })}
          <span className="hw-tag" ref={tagRef}>
            {stop.msg[answering ? 1 : 0]}
          </span>
          <Envelope sealed={!!step.seal} envRef={envRef} />
          {step.later && (
            <span className="hw-later">
              <Clock size={14} aria-hidden="true" />
              Later, as a new message
            </span>
          )}
        </div>

        <div className="hw-bar">
          <div className="hw-legs" role="group" aria-label="Leg" data-tour="legs">
            {stop.legs.map((label, k) => (
              <button key={label} type="button" aria-pressed={answering === (k === 1)} onClick={() => goTo(pos.s, k === 1 ? split : 0)}>
                {label}
              </button>
            ))}
          </div>
          <div className="hw-dots" aria-label="Steps">
            {steps.map((_, k) => (
              <span key={k} className="hw-dot-wrap">
                {k === split && <i aria-hidden="true" />}
                <button type="button" aria-label={`Step ${k + 1}`} className={k < pos.i ? "is-past" : ""} aria-current={k === pos.i ? "step" : undefined} onClick={() => goTo(pos.s, k)} />
              </span>
            ))}
          </div>
          <div className="hw-controls">
            <button type="button" className="btn-modern btn-outline-modern hw-icon-btn" aria-label="Back" disabled={atStart} onClick={() => (setPlaying(false), setPos(backward))}>
              <ChevronLeft size={18} />
            </button>
            <span className="hw-count wq-num" aria-live="polite">
              Step {pos.i + 1} of {steps.length}
            </span>
            <button type="button" className="btn-modern btn-outline-modern hw-icon-btn" aria-label="Next" disabled={atEnd} onClick={() => (setPlaying(false), setPos(forward))}>
              <ChevronRight size={18} />
            </button>
            <button type="button" className="btn-modern btn-primary-modern hw-play" onClick={togglePlay} data-tour="play">
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? "Pause" : "Play"}
            </button>
          </div>
        </div>

        <div className="hw-body">
          <div className="hw-card" aria-live="polite" data-tour="card">
            <span className="hw-who">{LANE_NAMES[step.at]}</span>
            <p className="hw-text">{step.text}</p>
            {step.more && <p className="hw-more">{step.more}</p>}
            <div className="hw-chips">
              <span className="hw-chip is-see">
                Staff see: <b>{step.see}</b>
              </span>
              {step.wait && <span className="hw-chip is-q">&quot;Received&quot; only</span>}
              {(step.out || []).map(([kind, label]) => (
                <span key={label} className={`hw-chip is-${kind}`}>
                  {label}
                </span>
              ))}
            </div>
            {tech && step.tech && (
              <p className="hw-tech-line">
                <b>Technical side</b>
                {step.tech}
              </p>
            )}
          </div>
          <dl className="hw-facts" data-tour="facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            {tech &&
              techFacts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <code>{v}</code>
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      </section>

      <div className="hw-ideas">
        {IDEAS.map(({ kind, title, text }) => {
          const Icon = IDEA_ICON[kind];
          return (
            <div key={kind} className={`hw-idea is-${kind}`}>
              <Icon size={22} aria-hidden="true" />
              <div>
                <b>{title}</b>
                <span>{text}</span>
              </div>
            </div>
          );
        })}
      </div>

    </>
  );
}

export default function HowItWorks() {
  const [params, setParams] = useSearchParams();
  const [tech, setTech] = useState(() => readFlag(TECH_KEY));
  const [touring, setTouring] = useState(() => !readFlag(TOUR_KEY));
  const view = VIEWS.some((v) => v.id === params.get("view")) ? params.get("view") : "journey";

  const showView = (id, extra = {}) => {
    const next = new URLSearchParams(params);
    if (id === "journey") next.delete("view");
    else next.set("view", id);
    Object.entries(extra).forEach(([k, v]) => next.set(k, v));
    setParams(next, { replace: true });
  };
  const toJourney = (stopId) => showView("journey", { part: stopId });
  const toggleTech = () => {
    writeFlag(TECH_KEY, !tech);
    setTech(!tech);
  };
  const openTour = () => {
    if (view !== "journey") showView("journey");
    setTouring(true);
  };
  const closeTour = useCallback(() => {
    writeFlag(TOUR_KEY, true);
    setTouring(false);
  }, []);

  return (
    <div className={`hw-screen${tech ? " is-tech" : ""}`}>
      <div className="hw-intro">
        <div>
          <h1>How NHCX works</h1>
          <p>The hospital asks. NHCX carries the message. The payer answers. See the journey, the PMJAY rules and how to use this app.</p>
        </div>
        <div className="hw-intro-actions">
          <button type="button" className="btn-modern btn-outline-modern hw-tech-btn" aria-pressed={tech} onClick={toggleTech} data-tour="tech">
            <span className="hw-switch" aria-hidden="true" />
            Technical side
          </button>
          <button type="button" className="btn-modern btn-outline-modern" onClick={openTour}>
            <Compass size={16} />
            Take the tour
          </button>
        </div>
      </div>

      <div className="hw-views" role="tablist" aria-label="Views" data-tour="views">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => showView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>

      {view === "journey" && <JourneyView tech={tech} touring={touring} />}
      {view === "pmjay" && <PmjayCases tech={tech} onJourney={toJourney} />}
      {view === "app" && <AppWalkthrough onJourney={toJourney} />}

      {touring && view === "journey" && <GuideTour steps={TOUR} onClose={closeTour} />}
    </div>
  );
}
