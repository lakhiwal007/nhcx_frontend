import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import { useReadOnly, READ_ONLY_TITLE } from "../../../lib/readOnly";
import { LoadingBlock } from "../../ui/Common";
import RefreshButton from "../../ui/RefreshButton";
import CaseChecklist from "./CaseChecklist";
import StageBar from "./StageBar";
import { checklistProgress } from "./progress";
import FhirBundleModal from "../../ui/FhirBundleModal";
import { useFhirFields } from "./useFhirFields";
import { commPreview } from "../../../domain/communications";

const ShowTodo = createContext(null);
const FhirLines = createContext(null);

const chipAct = (row) => {
  if (row.note) return row.act || null;
  if (row.tone === "refused") return row.act || "See why";
  if (row.tone === "bad" || row.tone === "warn") return row.act || "View";
  return null;
};

const pulse = (el) =>
  el?.animate?.(
    [{ boxShadow: "0 0 0 2px var(--primary)", borderRadius: "12px" }, { boxShadow: "0 0 0 2px transparent", borderRadius: "12px" }],
    { duration: 700, easing: "ease-out" },
  );

function ActionButton({ action, primary = false }) {
  const readOnly = useReadOnly();
  const showTodo = useContext(ShowTodo);
  if (!action) return null;
  const { label, disabled = false, reason, busy = false, busyLabel, write = true, danger = false, icon: Icon, toTodo = false } = action;
  const blocked = write && readOnly;
  const routed = toTodo && !!showTodo && !blocked && !busy;
  const off = routed ? false : disabled || blocked;
  const onClick = busy ? undefined : routed ? showTodo : action.onClick;
  const title = blocked ? READ_ONLY_TITLE : (off || routed) && reason ? reason : undefined;
  const cls = ["cv-btn", primary && "is-primary", routed && "is-held", danger && "is-danger", busy && "is-sending"].filter(Boolean).join(" ");
  return (
    <button type="button" className={cls} onClick={onClick} disabled={off && !busy} title={title} aria-disabled={off || busy || undefined}>
      {Icon && <Icon size={14} aria-hidden="true" />}
      {busy ? busyLabel || "Working…" : label}
    </button>
  );
}

function MoreMenu({ items }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const close = () => {
      el.open = false;
    };
    const onDown = (e) => {
      if (el.open && !el.contains(e.target)) close();
    };
    const onKey = (e) => {
      if (e.key === "Escape" && el.open) close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const live = (items || []).filter(Boolean);
  if (!live.length) return null;
  return (
    <details className="cv-more" ref={ref}>
      <summary className="cv-btn" aria-label="More actions">
        <MoreHorizontal size={16} aria-hidden="true" />
      </summary>
      <div className="cv-more-menu">
        {live.map((item) => (
          <ActionButton
            key={item.label}
            action={{
              ...item,
              onClick: (e) => {
                if (ref.current) ref.current.open = false;
                item.onClick?.(e);
              },
            }}
          />
        ))}
      </div>
    </details>
  );
}

export function Verdict({ ctx, chip, chipTone = "todo", summary, notes = [], primary, secondary = [], more = [], children }) {
  const liveNotes = (notes || []).filter(Boolean);
  const [shownSecondary, ...extraSecondary] = (secondary || []).filter(Boolean);
  const bar = ctx?.stageBar;
  const caseTools = (bar?.tools || []).map((tool) => ({ ...tool, write: tool.write ?? false }));
  const menu = [...extraSecondary, ...(more || []).filter(Boolean), ...caseTools];
  return (
    <>
      <div className="cv-verdict-row">
        <StageBar ctx={ctx} />
        {chip && <span className={`cv-chip is-${chipTone}`}>{chip}</span>}
        {summary && <span className="cv-verdict-summary">{summary}</span>}
        {(primary || shownSecondary || menu.length > 0 || bar?.refresh) && (
          <div className="cv-verdict-actions">
            {bar?.refresh && <RefreshButton iconOnly onClick={bar.refresh.onClick} busy={bar.refresh.busy} at={bar.refresh.at} />}
            {shownSecondary && <ActionButton action={shownSecondary} />}
            <ActionButton action={primary} primary />
            <MoreMenu items={menu} />
          </div>
        )}
      </div>
      {liveNotes.map((note, i) => (
        <div key={i} className={`cv-verdict-note is-${note.tone || "info"}`}>
          {note.text}
          {note.action && (
            <>
              {" "}
              <button type="button" className="cv-link" onClick={note.action.onClick}>
                {note.action.label}
              </button>
            </>
          )}
        </div>
      ))}
      {children}
    </>
  );
}

export function Pane({ id, hidden = false, children }) {
  return (
    <div hidden={hidden} data-pane={id}>
      {children}
    </div>
  );
}


function FhirLine({ line }) {
  if (!line) return null;
  const body = (
    <>
      {line.text} {line.path && <span className="cv-mono">{line.path}</span>}
    </>
  );
  if (!line.onOpen) return <span className="cv-bfhir">{body}</span>;
  return (
    <button type="button" className="cv-bfhir" title="Show this part of the bundle" onClick={line.onOpen}>
      {body}
    </button>
  );
}

function OpenLines({ rows, current = null, onOpen }) {
  const fhirFor = useContext(FhirLines);
  return (
    <ul className="cv-blist">
      {rows.map((row) => {
        const act = current === row.id ? null : chipAct(row);
        const label = (
          <>
            {row.name}
            {row.fact && <small> · {row.fact}</small>}
          </>
        );
        const go = () => (row.onClick ? row.onClick() : onOpen(row.open || row.id));
        return (
          <li key={row.id} className={`cv-bline is-${row.flag || row.tone}`} aria-current={current === row.id ? "true" : undefined}>
            <span className="cv-bdot" aria-hidden="true" />
            {row.note && !row.onClick ? (
              <span className="cv-btext is-plain">{label}</span>
            ) : (
              <button type="button" className="cv-btext" onClick={go}>
                {label}
              </button>
            )}
            {act && (
              <button type="button" className="cv-link cv-bact" onClick={go}>
                {act}
              </button>
            )}
            {fhirFor && <FhirLine line={fhirFor(row)} />}
          </li>
        );
      })}
    </ul>
  );
}

const isDone = (row) => !row.flag && (row.tone === "ok" || row.tone === "idle");

function ItemList({ rows, current = null, onOpen }) {
  const open = rows.filter((r) => !isDone(r));
  const done = rows.filter(isDone);
  return (
    <div className="cv-bbody">
      {open.length > 0 && <OpenLines rows={open} current={current} onOpen={onOpen} />}
      {done.length > 0 && <OpenLines rows={done} current={current} onOpen={onOpen} />}
    </div>
  );
}

function CompactTodo({ asks, need, good, waiting, done, label, onOpen }) {
  return (
    <div className="cv-bbody">
      {asks.length + need.length + waiting.length + good.length > 0 ? (
        <>
          {asks.length > 0 && (
            <>
              <div className="cv-bgrp">
                The payer is waiting <span className="cv-bcount is-warn">{asks.length}</span>
              </div>
              <OpenLines rows={asks} onOpen={onOpen} />
            </>
          )}
          {need.length > 0 && (
            <>
              <div className="cv-bgrp">
                {label} <span className="cv-bcount is-warn">{need.length}</span>
              </div>
              <OpenLines rows={need} onOpen={onOpen} />
            </>
          )}
          {waiting.length > 0 && (
            <>
              <div className="cv-bgrp">
                Waiting <span className="cv-bcount">{waiting.length}</span>
              </div>
              <OpenLines rows={waiting} onOpen={onOpen} />
            </>
          )}
          {good.length > 0 && (
            <>
              <div className="cv-bgrp">
                Good to check <span className="cv-bcount">{good.length}</span>
              </div>
              <OpenLines rows={good} onOpen={onOpen} />
            </>
          )}
        </>
      ) : (
        <div className="cv-todo-none">
          <Check size={16} aria-hidden="true" /> Nothing left to do here.
        </div>
      )}
      {done.length > 0 && (
        <>
          <div className="cv-bgrp">
            Done <span className="cv-bcount">{done.length}</span>
          </div>
          <OpenLines rows={done} onOpen={onOpen} />
        </>
      )}
    </div>
  );
}

const paneIdsOf = (children) =>
  Children.toArray(children)
    .filter((child) => isValidElement(child) && child.props?.id != null)
    .map((child) => child.props.id);

export default function CaseStep({
  ctx,
  verdict,
  checklist = [],
  open,
  onOpen,
  checklistLabel = "Checklist",
  loading = false,
  loadingText = "Loading…",
  error = null,
  onRetry,
  paneRef,
  tabs = true,
  sendStep = false,
  extraTodo = [],
  moves = 0,
  fhir = null,
  children,
}) {
  const [picked, setPickedMode] = useState({ mode: null, moves: 0 });
  const mode = picked.moves === moves ? picked.mode : "group";
  const setMode = (next, at = moves) => setPickedMode({ mode: next, moves: at });
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const showTodo = () => {
    setMode("todo");
    if (onTodo) pulse(cardRef.current);
    rootRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const barRef = useRef(null);
  const fields = useFhirFields(fhir);

  useEffect(() => {
    const bar = barRef.current;
    const root = rootRef.current;
    if (!bar || !root || typeof ResizeObserver === "undefined") return undefined;
    const update = () => root.style.setProperty("--cv-verdict-h", `${bar.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    update();
    return () => observer.disconnect();
  }, []);

  const paneIds = paneIdsOf(children);
  const rowIds = checklist.flatMap((g) => g.rows.map((r) => r.id));
  const shown = paneIds.includes(open) ? open : rowIds.find((id) => paneIds.includes(id)) ?? paneIds[0] ?? null;

  const allRows = checklist.flatMap((g) => g.rows.map((r) => ({ ...r, tab: g.id })));
  const withTabs = !loading && !error && tabs && checklist.length > 0;
  const verdictNotes = withTabs && isValidElement(verdict) ? (verdict.props.notes || []).filter(Boolean) : [];
  const noteRows = verdictNotes
    .filter((n) => n.tone === "warn")
    .map((n, i) => ({ id: `note-${i}`, note: true, tone: "warn", name: n.text, act: n.action?.label, onClick: n.action?.onClick }));
  const shownVerdict = withTabs && isValidElement(verdict) ? cloneElement(verdict, { notes: verdictNotes.filter((n) => n.tone !== "warn"), children: null, ...(fhir && { more: [...(verdict.props.more || []), { label: fields.on ? "Hide FHIR fields" : "Show FHIR fields", write: false, onClick: fields.toggle }] }) }) : verdict;
  const questionRows = withTabs
    ? (ctx?.openQuestions || []).map((m) => ({ id: `ask-${m.correlation_id}`, tone: "refused", name: "Payer asks", fact: commPreview(m) || "Open the message", act: "Answer", ask: true, onClick: () => ctx.openMessage?.(m.correlation_id) }))
    : [];
  const extras = [...questionRows, ...noteRows, ...(extraTodo || []).filter(Boolean)];
  const waiting = [...extras, ...allRows].filter((r) => r.tone === "wait");
  const todo = [...extras, ...allRows].filter((r) => r.tone === "bad" || r.tone === "warn" || r.tone === "refused");
  const asks = todo.filter((r) => r.ask);
  const need = todo.filter((r) => !r.ask && (r.blocks || r.failed || r.tone === "refused"));
  const good = todo.filter((r) => !r.ask && !r.blocks && !r.failed && r.tone !== "refused");
  const done = allRows.filter((r) => r.tone === "ok" && !r.flag);
  const single = checklist.length === 1 && extras.length === 0;
  const hasTodoTab = !single && todo.length + waiting.length + done.length > 0;
  const onlyTab = checklist.length === 1 && !hasTodoTab;
  const progress = checklistProgress(allRows, asks.length + need.length, good.length);
  const firstTab = (waiting[0] || allRows.find((r) => paneIds.includes(r.id)))?.tab ?? checklist[0]?.id;
  const openTab = allRows.find((r) => r.id === shown)?.tab ?? firstTab;
  const onTodo = hasTodoTab && (mode === "todo" || (mode === null && todo.length > 0));
  const activeTab = onTodo ? "todo" : mode === null && !paneIds.includes(open) ? firstTab : openTab;
  const tabRows = allRows.filter((r) => r.tab === activeTab);
  const tabShown = activeTab === "todo" ? null : tabRows.some((r) => r.id === shown) ? shown : tabRows.find((r) => paneIds.includes(r.id))?.id ?? null;
  const tabsRef = useRef(null);
  useLayoutEffect(() => {
    const bar = tabsRef.current;
    const tab = bar?.querySelector('.cv-tab[aria-selected="true"]');
    if (!bar || !tab || onlyTab) return;
    bar.style.setProperty("--slide-x", `${tab.offsetLeft + 8}px`);
    bar.style.setProperty("--slide-w", `${tab.offsetWidth - 16}px`);
    bar.classList.add("is-measured");
  });
  const paneOf = () => rootRef.current?.querySelector(".cv-work-pane");
  const openRow = (id) => {
    if (id === tabShown) pulse(paneOf());
    setMode("group");
    onOpen(id);
  };
  const holdTab = () => {
    if (mode !== null || onTodo) return;
    setMode("group");
    if (tabShown && tabShown !== open) onOpen(tabShown);
  };
  const againOn = (tab) => {
    holdTab();
    pulse(tab === "todo" || !tabShown ? cardRef.current : paneOf());
  };
  const openGroup = (group) => openRow((group.rows.find((r) => r.flag && paneIds.includes(r.id)) || group.rows.find((r) => paneIds.includes(r.id)) || group.rows[0]).id);

  return (
    <ShowTodo.Provider value={hasTodoTab ? showTodo : null}>
    <FhirLines.Provider value={ctx?.caseLoading && !ctx?.caseRecord ? null : fields.lineFor}>
    <div className="cv-elig" ref={rootRef}>
      <div className="cv-notice cv-verdict" ref={barRef}>
        {shownVerdict || <Verdict ctx={ctx} />}
      </div>
      {loading ? (
        <LoadingBlock compact text={loadingText} />
      ) : error ? (
        <div className="cv-notice is-bad is-row" role="alert">
          <div className="cv-notice-body">{error}</div>
          {onRetry && (
            <div className="cv-notice-actions">
              <button type="button" className="cv-btn" onClick={onRetry}>
                Retry
              </button>
            </div>
          )}
        </div>
      ) : tabs && checklist.length > 0 ? (
        <div className="cv-tabwork">
          <div className="cv-tabbed" ref={cardRef}>
            <div className="cv-tabsbar has-slider" role={onlyTab ? undefined : "tablist"} aria-label={onlyTab ? undefined : checklistLabel} ref={tabsRef}>
              {hasTodoTab && (
                <button type="button" role="tab" className="cv-tab" aria-selected={activeTab === "todo"} onClick={() => (activeTab === "todo" ? againOn("todo") : setMode("todo"))}>
                  To do {todo.length > 0 && <span className="cv-tab-count">{todo.length}</span>}
                </button>
              )}
              {onlyTab && <h2 className="cv-tab is-only">{checklist[0].title}</h2>}
              {!onlyTab && checklist.map((g) => (
                <button key={g.id} type="button" role="tab" className="cv-tab" aria-selected={activeTab === g.id} onClick={() => (activeTab === g.id ? againOn(g.id) : openGroup(g))}>
                  {g.title}
                  {g.rows.some((r) => r.flag || r.tone === "bad" || r.tone === "warn" || r.tone === "refused") && <span className="cv-tab-dot" aria-label="has open items" />}
                </button>
              ))}
              {!onlyTab && <span className="cv-tab-slider" aria-hidden="true" />}
              {progress && (
                <span className="cv-tab-ring" title={progress.text}>
                  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
                    <circle cx="15" cy="15" r="12" className="cv-ring-track" />
                    <circle cx="15" cy="15" r="12" className="cv-ring-fill" transform="rotate(-90 15 15)" style={{ strokeDashoffset: 75.4 * (1 - progress.done / progress.total) }} />
                  </svg>
                  {progress.text}
                </span>
              )}
            </div>
            {activeTab === "todo" ? (
              <CompactTodo asks={asks} need={need} good={good} waiting={waiting} done={done} label={sendStep && need.some((r) => r.blocks) ? "Before you can send" : "Needs attention"} onOpen={openRow} />
            ) : (
              tabRows.length > 0 && (
                <ItemList rows={tabRows} current={tabShown} onOpen={openRow} />
              )
            )}
          </div>
          <div className="cv-work-pane" ref={paneRef} onFocusCapture={holdTab} onPointerDownCapture={holdTab}>
            {Children.map(children, (child) =>
              isValidElement(child) && child.props?.id != null ? cloneElement(child, { hidden: child.props.id !== tabShown }) : child,
            )}
          </div>
        </div>
      ) : (
        <div className={`cv-work${checklist.length ? "" : " is-solo"}`}>
          {checklist.length > 0 && <CaseChecklist groups={checklist} open={shown} onOpen={onOpen} label={checklistLabel} />}
          <div className="cv-work-pane" ref={paneRef}>
            {Children.map(children, (child) =>
              isValidElement(child) && child.props?.id != null ? cloneElement(child, { hidden: child.props.id !== shown }) : child,
            )}
          </div>
        </div>
      )}
    </div>
    </FhirLines.Provider>
    {fhir && <FhirBundleModal open={!!fields.opened} onClose={fields.close} transactionType={fhir.type} loaded={fields.opened} />}
    </ShowTodo.Provider>
  );
}
