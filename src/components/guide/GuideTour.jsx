import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const PAD = 8;
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function GuideTour({ steps, onClose }) {
  const [k, setK] = useState(0);
  const holeRef = useRef(null);
  const tipRef = useRef(null);
  const step = steps[k];
  const last = k === steps.length - 1;

  const aim = useCallback(() => {
    const target = document.querySelector(`[data-tour="${step.target}"]`);
    const hole = holeRef.current;
    const tip = tipRef.current;
    if (!target || !hole || !tip) return;
    const r = target.getBoundingClientRect();
    Object.assign(hole.style, { left: `${r.left - PAD}px`, top: `${r.top - PAD}px`, width: `${r.width + PAD * 2}px`, height: `${r.height + PAD * 2}px` });
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const below = r.bottom + PAD + 14;
    const above = r.top - PAD - 14 - th;
    const top = below + th < window.innerHeight ? below : above > 8 ? above : Math.max(8, window.innerHeight - th - 12);
    tip.style.top = `${top}px`;
    tip.style.left = `${Math.min(Math.max(12, r.left), window.innerWidth - tw - 12)}px`;
  }, [step]);

  useLayoutEffect(() => {
    document.querySelector(`[data-tour="${step.target}"]`)?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    aim();
    tipRef.current?.focus({ preventScroll: true });
    const later = setTimeout(aim, 420);
    window.addEventListener("resize", aim);
    window.addEventListener("scroll", aim, true);
    return () => {
      clearTimeout(later);
      window.removeEventListener("resize", aim);
      window.removeEventListener("scroll", aim, true);
    };
  }, [aim, step]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") (last ? onClose() : setK((n) => n + 1));
      else if (e.key === "ArrowLeft") setK((n) => Math.max(0, n - 1));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [last, onClose]);

  return createPortal(
    <div className="gt-root" role="dialog" aria-modal="true" aria-labelledby="gt-title">
      <div className="gt-hole" ref={holeRef} />
      <div className="gt-tip" ref={tipRef} tabIndex={-1}>
        <h2 id="gt-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="gt-row">
          <span className="gt-count">
            {k + 1} of {steps.length}
          </span>
          <button type="button" className="gt-skip" onClick={onClose}>
            Skip
          </button>
          <button type="button" className="btn-modern btn-outline-modern" disabled={k === 0} onClick={() => setK((n) => n - 1)}>
            Back
          </button>
          <button type="button" className="btn-modern btn-primary-modern" onClick={() => (last ? onClose() : setK((n) => n + 1))}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
