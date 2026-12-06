import { useEffect, useRef, useState } from "react";
import { formatMoney } from "../../lib/format.js";

export default function CountUp({ value, text, format = formatMoney }) {
  const [shown, setShown] = useState(() => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    const start = from.current;
    if (start === value) return undefined;
    const t0 = performance.now();
    let raf = 0;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 600);
      const v = start + (value - start) * (1 - Math.pow(1 - p, 3));
      from.current = v;
      setShown(p < 1 ? Math.round(v) : value);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown === value ? (text ?? format(value)) : format(shown);
}
