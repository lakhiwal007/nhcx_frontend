import { useLayoutEffect } from "react";

export function useRailScroll(railRef, key) {
  useLayoutEffect(() => {
    const rail = railRef.current;
    const on = rail?.querySelector('[aria-selected="true"]');
    if (rail && on && rail.scrollWidth > rail.clientWidth) rail.scrollLeft = on.offsetLeft - rail.offsetLeft - 12;
  }, [railRef, key]);
}
