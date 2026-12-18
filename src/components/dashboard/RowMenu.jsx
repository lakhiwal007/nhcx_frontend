import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

const ITEM_HEIGHT = 34;
const GAP = 4;

export default function RowMenu({ items, label = "More actions", disabled = false }) {
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const [pos, setPos] = useState(null);
  const menuId = useId();
  const live = (items || []).filter(Boolean);

  useEffect(() => {
    if (!pos) return undefined;
    const onDown = (e) => {
      if (listRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setPos(null);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setPos(null);
      btnRef.current?.focus();
    };
    const dismiss = () => setPos(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [pos]);

  useEffect(() => {
    if (pos) listRef.current?.querySelector("button:not(:disabled)")?.focus();
  }, [pos]);

  if (!live.length) return <span className="cc-menu-slot" aria-hidden="true" />;

  const toggle = (e) => {
    e.stopPropagation();
    if (pos) {
      setPos(null);
      return;
    }
    const r = btnRef.current.getBoundingClientRect();
    const height = live.length * ITEM_HEIGHT + 10;
    const up = r.bottom + GAP + height > window.innerHeight && r.top - GAP - height > 0;
    setPos({ right: window.innerWidth - r.right, ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }) });
  };

  return (
    <span
      className="cc-menu"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== "Escape" || !pos) return;
        setPos(null);
        btnRef.current?.focus();
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className={`cc-menu-trigger${pos ? " is-open" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        aria-controls={pos ? menuId : undefined}
        disabled={disabled}
        onClick={toggle}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {pos &&
        createPortal(
          <div ref={listRef} id={menuId} className="cc-menu-list is-floating" role="menu" style={pos} onClick={(e) => e.stopPropagation()}>
            {live.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="cc-menu-item"
                disabled={disabled || item.disabled}
                onClick={() => {
                  setPos(null);
                  item.onClick?.();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  );
}
