import { useLayoutEffect, useRef } from "react";

export default function useGlass(navRef, glassRef, { selector, vertical = false, reduceMotion, watch }) {
  const last = useRef(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const glass = glassRef.current;
    if (!nav || !glass) return undefined;
    const [start, size, offStart, offSize] = vertical ? ["top", "height", "offsetTop", "offsetHeight"] : ["left", "width", "offsetLeft", "offsetWidth"];
    const place = (animate) => {
      const item = nav.querySelector(selector);
      if (!item) {
        glass.style.opacity = "0";
        last.current = null;
        return;
      }
      const next = { at: item[offStart], len: item[offSize] };
      const prev = last.current;
      glass.style.opacity = "1";
      glass.style[start] = `${next.at}px`;
      glass.style[size] = `${next.len}px`;
      last.current = next;
      if (!animate || reduceMotion || !prev || (prev.at === next.at && prev.len === next.len)) return;
      const from = Math.min(prev.at, next.at);
      const to = Math.max(prev.at + prev.len, next.at + next.len);
      glass.animate(
        [
          { [start]: `${prev.at}px`, [size]: `${prev.len}px` },
          { [start]: `${from}px`, [size]: `${to - from}px`, offset: 0.45 },
          { [start]: `${next.at}px`, [size]: `${next.len}px` },
        ],
        { duration: 620, easing: "cubic-bezier(.5,0,.2,1)" },
      );
      glass.classList.remove("is-shining");
      void glass.offsetWidth;
      glass.classList.add("is-shining");
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(nav);
    Array.from(nav.children).forEach((child) => child !== glass && observer.observe(child));
    let live = true;
    document.fonts?.ready.then(() => live && place(false));
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [navRef, glassRef, selector, vertical, reduceMotion, watch]);
}
