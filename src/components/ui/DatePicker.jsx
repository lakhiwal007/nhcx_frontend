import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDateTime, formatTime } from "../../lib/format.js";
import { addDays, addMonths, dayIn, daysIn, dateOf, minuteOf, monthOf, quickRanges, showDay, showRange, today } from "../../lib/days.js";
import "../../styles/date-picker.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const STEPS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const GAP = 8;

const later = (a, b) => (a > b ? a : b);
const earlier = (a, b) => (a < b ? a : b);
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function Popup({ anchorRef, label, alignEnd, onClose, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const place = () => {
      const pop = ref.current;
      const box = anchorRef.current?.getBoundingClientRect();
      if (!pop || !box) return;
      const { offsetWidth: w, offsetHeight: h } = pop;
      const above = box.top - GAP - h;
      const below = box.bottom + GAP;
      const top = below + h <= window.innerHeight - GAP ? below : above >= GAP ? above : Math.max(GAP, window.innerHeight - h - GAP);
      pop.style.top = `${top}px`;
      pop.style.left = `${clamp(alignEnd && box.right - w >= GAP ? box.right - w : box.left, GAP, Math.max(GAP, window.innerWidth - w - GAP))}px`;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const pop = ref.current;
    const find = (selector) => pop.querySelector(`${selector}:not(:disabled)`);
    (find(".dp-day.is-end") || find(".dp-day.is-today") || find(".dp-day") || pop).focus({ preventScroll: true });
    return () => {
      if (pop.contains(document.activeElement) || document.activeElement === document.body) anchor?.focus({ preventScroll: true });
    };
  }, [anchorRef]);

  useEffect(() => {
    const onDown = (e) => {
      if (!ref.current?.contains(e.target) && !anchorRef.current?.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchorRef, onClose]);

  return createPortal(
    <>
      <div className="dp-backdrop" />
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className="dp-pop"
      >
        <div className="dp-head">
          <strong>{label}</strong>
          <button type="button" className="dp-text-btn" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}

function QuickList({ items }) {
  return (
    <div className="dp-quick">
      {items.map((item) => (
        <button key={item.label} type="button" aria-pressed={item.on} className={`dp-quick-btn${item.on ? " is-on" : ""}`} onClick={item.onPick}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

function Month({ view, onView, from, to, min, max, why, onPick, onHover }) {
  const ref = useRef(null);
  const nextFocus = useRef(null);
  const [low, high] = [monthOf(min), monthOf(max)];
  const go = (month) => onView(clamp(month, low, high));
  const years = Array.from({ length: Math.floor(high / 12) - Math.floor(low / 12) + 1 }, (_, i) => Math.floor(high / 12) - i);
  const blanks = (dateOf(dayIn(view, 1)).getDay() + 6) % 7;
  const now = today();

  useEffect(() => {
    if (!nextFocus.current) return;
    ref.current.querySelector(`[data-day="${nextFocus.current}"]`)?.focus();
    nextFocus.current = null;
  });

  const onKeyDown = (e) => {
    const { day } = e.target.dataset;
    if (!day || !STEPS[e.key]) return;
    e.preventDefault();
    const next = addDays(day, STEPS[e.key]);
    if (next < min || next > max) return;
    if (monthOf(next) === view) ref.current.querySelector(`[data-day="${next}"]`)?.focus();
    else {
      nextFocus.current = next;
      go(monthOf(next));
    }
  };

  return (
    <div className="dp-month" ref={ref}>
      <div className="dp-bar">
        <button type="button" className="dp-arrow" aria-label="Month before" disabled={view <= low} onClick={() => go(view - 1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        {high - low > 24 ? (
          <span className="dp-jump">
            <select aria-label="Month" value={view % 12} onChange={(e) => go(view - (view % 12) + Number(e.target.value))}>
              {MONTHS.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <select aria-label="Year" value={Math.floor(view / 12)} onChange={(e) => go(Number(e.target.value) * 12 + (view % 12))}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </span>
        ) : (
          <strong aria-live="polite">{`${MONTHS[view % 12]} ${Math.floor(view / 12)}`}</strong>
        )}
        <button type="button" className="dp-arrow" aria-label="Month after" disabled={view >= high} onClick={() => go(view + 1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dp-grid" onKeyDown={onKeyDown} onMouseLeave={() => onHover?.(null)}>
        {WEEK.map((d) => (
          <span key={d} className="dp-week" aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: daysIn(view) }, (_, i) => {
          const day = dayIn(view, i + 1);
          const off = day < min || day > max;
          const end = day === from || day === to;
          const inside = !!from && day >= from && day <= to;
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              style={i ? undefined : { gridColumnStart: blanks + 1 }}
              className={`dp-day${inside ? " is-in" : ""}${end ? " is-end" : ""}${day === from ? " is-first" : ""}${day === to ? " is-last" : ""}${day === now ? " is-today" : ""}`}
              disabled={off}
              title={off ? why(day) : undefined}
              aria-label={showDay(day)}
              aria-pressed={inside}
              onClick={() => onPick(day)}
              onMouseEnter={() => onHover?.(day)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DateRange({ label, kinds, kind, onKind, value, onChange, required = false }) {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(0);
  const [start, setStart] = useState(null);
  const [over, setOver] = useState(null);

  const now = today();
  const oldest = addMonths(now, -24);
  const quick = quickRanges(required);
  const named = quick.find(([, r]) => r.from === value.from && r.to === value.to);
  const word = kinds?.find((k) => k.value === kind)?.label || label;
  const dates = named ? named[0] : showRange(value);
  const other = over || start;
  const shown = start ? { from: earlier(start, other), to: later(start, other) } : value;
  const min = start ? later(oldest, addDays(addMonths(start, -12), 1)) : oldest;
  const max = start ? earlier(now, addDays(addMonths(start, 12), -1)) : now;

  const close = () => {
    setOpen(false);
    setStart(null);
    setOver(null);
  };
  const choose = (range) => {
    close();
    onChange(range);
  };
  const toggle = () => {
    if (open) return close();
    setView(monthOf(value.to || now));
    setOpen(true);
  };

  return (
    <div className="dp-root">
      <button ref={anchorRef} type="button" className="input-modern dd-trigger dd-compact dp-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        <Calendar size={15} aria-hidden="true" />
        <span className="dd-label" title={`${word}: ${dates}`}>
          <strong>{word}</strong> {dates}
        </span>
        <span className="dd-chevron" aria-hidden="true" />
      </button>
      {open && (
        <Popup anchorRef={anchorRef} label={`${word} dates`} alignEnd onClose={close}>
          {kinds && (
            <div className="dp-kinds" role="group" aria-label="Which date">
              {kinds.map((k) => (
                <button key={k.value} type="button" aria-pressed={k.value === kind} className={`wq-chip${k.value === kind ? " is-on" : ""}`} onClick={() => onKind(k.value)}>
                  {k.label}
                </button>
              ))}
            </div>
          )}
          <div className="dp-body">
            <QuickList items={quick.map((item) => ({ label: item[0], on: !start && item === named, onPick: () => choose(item[1]) }))} />
            <div className="dp-side">
              <Month
                view={view}
                onView={setView}
                from={shown.from}
                to={shown.to}
                min={min}
                max={max}
                why={(day) => (day > now ? "This day has not come yet" : start ? "Choose up to 12 months" : "Too long ago")}
                onPick={(day) => (start ? choose({ from: earlier(start, day), to: later(start, day) }) : setStart(day))}
                onHover={start ? setOver : undefined}
              />
              <p className="dp-hint">{start ? "Now choose the last day." : "Or choose the first day. Up to 12 months."}</p>
            </div>
          </div>
        </Popup>
      )}
    </div>
  );
}

export function DateField({ id, label, value, onChange, time = false, min, max, minWord, maxWord, disabled }) {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(0);
  const [draft, setDraft] = useState({ day: "", time: "" });

  const now = today();
  const year = Number(now.slice(0, 4));
  const first = min ? min.slice(0, 10) : `${year - 100}-01-01`;
  const last = max ? max.slice(0, 10) : `${year + 2}-12-31`;
  const saved = value ? { day: value.slice(0, 10), time: value.slice(11, 16) } : { day: "", time: "" };
  const at = `${draft.day}T${draft.time}`;
  const complete = draft.day && draft.time;
  const early = complete && min?.length > 10 && at < min;
  const late = complete && max?.length > 10 && at > max;

  const close = () => setOpen(false);
  const toggle = () => {
    if (open) return close();
    setDraft(saved);
    setView(clamp(monthOf(saved.day || (now > last ? last : now)), monthOf(first), Math.max(monthOf(first), monthOf(last))));
    setOpen(true);
  };
  const set = (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (next.day && next.time) onChange(`${next.day}T${next.time}`);
  };
  const pick = (day) => {
    if (time) return set({ day });
    onChange(day);
    close();
  };
  const clear = () => {
    onChange("");
    close();
  };

  const why = (day) => {
    if (day < first) return minWord ? `Before ${minWord} on ${showDay(first)}` : "Too long ago";
    if (maxWord) return `After ${maxWord} on ${showDay(last)}`;
    return max ? "This day has not come yet" : "Too far ahead";
  };
  const quick = [
    ["Now", now, minuteOf(new Date()).slice(11)],
    ["Today", now],
    ["Yesterday", addDays(now, -1)],
    minWord && [`${minWord[0].toUpperCase()}${minWord.slice(1)} day`, first],
  ].filter((k) => k && k[1] >= first && k[1] <= last && !(k[2] && maxWord));

  let note = null;
  if (early) note = `Before ${minWord || "the first time allowed"} at ${formatTime(min)}. Choose a later time.`;
  else if (late) note = maxWord ? `After ${maxWord} at ${formatTime(max)}. Choose an earlier time.` : "This time has not come yet. Choose an earlier time.";
  else if (time && draft.day && !draft.time) note = "Now enter the time.";

  return (
    <>
      <button ref={anchorRef} id={id} type="button" className="cv-ctl dp-field" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={toggle}>
        <span className={value ? undefined : "dp-empty"}>{value ? (time ? formatDateTime(value) : showDay(value)) : "Choose the day"}</span>
        <Calendar size={16} aria-hidden="true" />
      </button>
      {open && (
        <Popup anchorRef={anchorRef} label={label || "Choose the day"} onClose={close}>
          <div className="dp-body">
            {time && <QuickList items={quick.map(([name, day, clock]) => ({ label: name, on: !clock && draft.day === day, onPick: () => (monthOf(day) !== view && setView(monthOf(day)), set(clock ? { day, time: clock } : { day })) }))} />}
            <div className="dp-side">
              <Month view={view} onView={setView} from={draft.day} to={draft.day} min={first} max={last} why={why} onPick={pick} />
              {note && (
                <p className={`dp-hint${early || late ? " is-bad" : ""}`} role={early || late ? "alert" : undefined}>
                  {note}
                </p>
              )}
              {(time || value) && (
                <div className="dp-foot">
                  {time && (
                    <label className="dp-time">
                      Time
                      <input type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} />
                    </label>
                  )}
                  {value && (
                    <button type="button" className="dp-text-btn" onClick={clear}>
                      Clear
                    </button>
                  )}
                  {time && (
                    <button type="button" className="cv-btn is-primary" disabled={!complete || early || late} onClick={close}>
                      Done
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </Popup>
      )}
    </>
  );
}

