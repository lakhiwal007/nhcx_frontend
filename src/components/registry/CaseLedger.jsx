import { useEffect, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { api, markHandled } from "../../api";
import { Button, LoadingBlock } from "../ui/Common";
import { Drawer } from "../ui/Overlay";
import ConfirmModal from "../ui/ConfirmModal";
import PayerName from "../ui/PayerName";
import TechnicalDetails from "../case/step/TechnicalDetails";
import { wholeTotals } from "../case/step/verdict";
import { CaseStatusChip, StageTrack } from "../ui/caseJourney";
import { formatDate, formatMoney, formatCaseRef, formatRelative, formatSittings, humanize, priorityLabel, utrText } from "../../lib/format.js";
import { taskLabel } from "../../domain/tasks";
import { isPaymentPending } from "../../domain/caseStatus.js";
import { awaitsAnswer, commHeadline, commPreview, hospitalParts } from "../../domain/communications";
import DiagnosisList from "../ui/DiagnosisList";
import { STANDING_LABELS, admissionLabel, admissionMoney, amountOf, billingLabel, casesOfVisit, isOpd, isOpenCase, latestVisitOfKind, money, lateAdmissionNote, stayDates, visitDiagnoses, visitLabel, visitStanding } from "./registryUtil";

function Ledger({ columns, rows, label, empty }) {
  if (!rows.length) return <p className="pt-empty">{empty}</p>;
  return (
    <div className="wq-table-scroll">
      <table className="pt-ledger" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.num ? "pt-num" : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              className={`pt-row${row.flag ? " is-flagged" : ""}${row.past ? " is-past" : ""}${row.latest ? " is-latest" : ""}`}
              tabIndex={0}
              onClick={row.onOpen}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  row.onOpen();
                }
              }}
            >
              {columns.map((c) => (
                <td key={c.key} className={c.num ? "pt-num" : undefined}>
                  {row.cells[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MoneyRows({ rows }) {
  return (
    <div className="pt-money-rows">
      {rows.filter(Boolean).map((r, i) => (
        <div key={`${r.label}-${i}`} className={`cv-kv${r.total ? " is-total" : ""}`}>
          <span>
            {r.label}
            {r.sub && <div className="pt-sub">{r.sub}</div>}
          </span>
          <span className={`money${r.total && r.tone ? ` pt-${r.tone}` : ""}`}>{money(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

const visitAge = (v, all) => {
  const standing = visitStanding(v, all);
  return { label: STANDING_LABELS[standing], latest: standing === "latest", past: standing !== "latest" && !casesOfVisit(v).some(isOpenCase) };
};

const OFF_LATEST = {
  older: {
    note: (latest) => `Older visit. Cases normally start on the latest visit${latest ? ` (${latest})` : ""}.`,
    button: "Start on this older visit",
    body: (latest) => `This is an older visit.${latest ? ` The latest is ${latest}.` : ""} Start here only if this stay is the one to claim.`,
  },
  upcoming: {
    note: () => "Upcoming visit. It hasn't happened yet.",
    button: "Start on this upcoming visit",
    body: () => "This visit hasn't happened yet. Start here only if the payer must approve it before the visit.",
  },
};

function VisitCases({ visit }) {
  const cases = casesOfVisit(visit).filter((c) => c.cashless_case_id);
  if (!cases.length) return <span className="pt-sub">No case</span>;
  return cases.map((c) => (
    <div key={c.cashless_case_id} className="pt-visit-case">
      <div className="pt-stage-line">
        <span className="mono pt-strong">{formatCaseRef(c.cashless_case_id)}</span>
        <CaseStatusChip claim={c} />
      </div>
      <div className="pt-sub">
        <PayerName id={c.payer_id} name={c.payer_name} fallback="Payer not chosen yet" />
      </div>
    </div>
  ));
}

export function AdmissionsLedger({ visits, allVisits = visits, onOpen }) {
  const columns = [
    { key: "admission", label: "Admission" },
    { key: "case", label: "Cashless case" },
    { key: "stay", label: "Stay" },
    { key: "care", label: "Diagnosis · doctor" },
    { key: "bill", label: "Final bill · to collect", num: true },
  ];
  const rows = visits.map((v, i) => {
    const m = admissionMoney(v);
    const age = visitAge(v, allVisits);
    const stay = stayDates(v);
    return {
      key: v.admission_id ?? `v${i}`,
      past: age.past,
      latest: age.latest,
      onOpen: () => onOpen(v),
      cells: {
        admission: (
          <>
            <span className="pt-strong">{v.admission_no ? <>Adm. no. <span className="mono">{v.admission_no}</span></> : `Admission ${i + 1}`}</span>
            <div className="pt-sub">{age.label}</div>
          </>
        ),
        case: <VisitCases visit={v} />,
        stay: (
          <>
            {stay?.dates ?? "—"}
            {stay && <div className="pt-sub">{stay.inHospital ? <span className="pt-strong">{stay.length}</span> : stay.length}</div>}
          </>
        ),
        care: (
          <>
            <div><DiagnosisList names={visitDiagnoses(v)} /></div>
            <div className="pt-sub">{[v.primary_doctor?.name, v.primary_doctor?.specialization].filter(Boolean).join(" · ") || "—"}</div>
          </>
        ),
        bill: (
          <>
            <span className="mono">{m.invoices.length ? formatMoney(m.finalBill) : "—"}</span>
            <div className={`pt-sub mono${m.outstanding > 0 ? " pt-warn" : ""}`}>{m.invoices.length ? (m.outstanding < 0 ? `${formatMoney(-m.outstanding)} to refund` : `${formatMoney(m.outstanding)} to collect`) : "No bill yet"}</div>
          </>
        ),
      },
    };
  });
  return <Ledger columns={columns} rows={rows} label="Admissions" empty="No admissions yet." />;
}

export function OpdLedger({ visits, allVisits = visits, onOpen }) {
  const columns = [
    { key: "visit", label: "OPD visit" },
    { key: "case", label: "Cashless case" },
    { key: "care", label: "Diagnosis · doctor" },
    { key: "bill", label: "Bill", num: true },
  ];
  const rows = visits.map((v, i) => {
    const m = admissionMoney(v);
    const age = visitAge(v, allVisits);
    return {
      key: `opd${v.appointment_id ?? i}`,
      past: age.past,
      latest: age.latest,
      onOpen: () => onOpen(v),
      cells: {
        visit: (
          <>
            <span className="pt-strong">{formatDate(v.started_at)}</span>
            <div className="pt-sub">{[v.reason, age.label].filter(Boolean).join(" · ")}</div>
          </>
        ),
        case: <VisitCases visit={v} />,
        care: (
          <>
            <div><DiagnosisList names={visitDiagnoses(v)} empty="No diagnosis yet" /></div>
            <div className="pt-sub">{[v.primary_doctor?.name, v.primary_doctor?.specialization].filter(Boolean).join(" · ") || "—"}</div>
          </>
        ),
        bill: <span className="mono">{m.invoices.length ? formatMoney(m.finalBill) : "—"}</span>,
      },
    };
  });
  return <Ledger columns={columns} rows={rows} label="OPD visits" empty="No OPD visits yet." />;
}

export function CasesLedger({ cases, tasksFor, onOpen }) {
  const columns = [
    { key: "case", label: "Case" },
    { key: "payer", label: "Payer · policy" },
    { key: "stage", label: "Stage" },
    { key: "billed", label: "Billed", num: true },
  ];
  const rows = cases.map((c, i) => {
    const caseTasks = tasksFor(c);
    return {
      key: c.cashless_case_id ?? c.claim_id ?? `c${i}`,
      flag: caseTasks.length > 0,
      onOpen: () => onOpen(c),
      cells: {
        case: (
          <>
            <span className="mono pt-strong">{c.cashless_case_id ? formatCaseRef(c.cashless_case_id) : `Claim #${c.claim_id}`}</span>
            <div className="pt-sub">{[c.admission_no, c.created_at && `opened ${formatDate(c.created_at)}`].filter(Boolean).join(" · ") || "—"}</div>
          </>
        ),
        payer: (
          <>
            <PayerName id={c.payer_id} name={c.payer_name} fallback="Not chosen yet" />
            {c.policy_number && <div className="pt-sub mono">{c.policy_number}</div>}
          </>
        ),
        stage: (
          <>
            <StageTrack claim={c} />
            <div className="pt-stage-line">
              <CaseStatusChip claim={c} />
              {caseTasks.length > 0 && <span className="pt-sub pt-warn">{caseTasks.length === 1 ? "1 task waiting" : `${caseTasks.length} tasks waiting`}</span>}
            </div>
          </>
        ),
        billed: <span className="mono">{c.billed_amount != null ? formatMoney(c.billed_amount) : "—"}</span>,
      },
    };
  });
  return <Ledger columns={columns} rows={rows} label="Cashless cases" empty="No case yet. Press Start case." />;
}

const messageState = (c) => {
  if (c.direction === "outbound") return ["Sent by us", "pt-sub"];
  if (awaitsAnswer(c)) return ["Needs answer", "pt-bad"];
  if (hospitalParts(c).length) return ["Answered", "pt-sub"];
  if (!c.provider_read) return ["Unread", "pt-warn"];
  if (c.priority === "urgent" || c.priority === "stat") return [priorityLabel(c.priority), "pt-bad"];
  return ["Seen", "pt-sub"];
};

export function MessagesLedger({ communications, onOpen, empty = "No messages from payers." }) {
  const columns = [
    { key: "message", label: "Message" },
    { key: "payer", label: "Payer · case" },
    { key: "received", label: "When" },
    { key: "flag", label: "" },
  ];
  const rows = communications.map((c) => {
    const flag = messageState(c);
    return {
      key: c.correlation_id,
      flag: awaitsAnswer(c) || !c.provider_read,
      onOpen: () => onOpen(c),
      cells: {
        message: (
          <>
            <div className={c.provider_read ? undefined : "pt-strong"}>{commHeadline(c)}</div>
            {commPreview(c) && <div className="pt-sub pt-clip">{commPreview(c)}</div>}
          </>
        ),
        payer: (
          <>
            <PayerName id={c.payer_id} name={c.payer_name} />
            <div className="pt-sub mono">{c.cashless_case_id ? formatCaseRef(c.cashless_case_id) : "—"}</div>
          </>
        ),
        received: <span title={c.received_at ? formatDate(c.received_at) : undefined}>{formatRelative(c.received_at || c.sent_at)}</span>,
        flag: flag ? <span className={flag[1]}>{flag[0]}</span> : "",
      },
    };
  });
  return <Ledger columns={columns} rows={rows} label="Payer messages" empty={empty} />;
}

export function AdmissionDrawer({ visit, allVisits = [], onClose, onStart, onResume, readOnly }) {
  const [confirmOlder, setConfirmOlder] = useState(null);
  const open = !!visit;
  const v = visit || {};
  const { invoices, paid, billed, discount, outstanding } = admissionMoney(v);
  const lines = invoices.flatMap((inv) => (inv.line_items || []).map((li) => ({ ...li, invoice_no: inv.invoice_no })));
  const sponsors = [...new Set(invoices.map((i) => i.sponsor).filter(Boolean))];
  const procedures = v.procedures || [];
  const cases = casesOfVisit(v);
  const openCase = cases.find(isOpenCase) || null;
  const opd = isOpd(v);
  const stay = stayDates(v);
  const stayLine = stay ? `${stay.dates} · ${stay.length.charAt(0).toLowerCase()}${stay.length.slice(1)}` : null;
  const dx = visitDiagnoses(v);
  const standing = open && !openCase ? visitStanding(v, allVisits) : null;
  const offLatest = OFF_LATEST[standing] || null;
  const lateNote = lateAdmissionNote(v);
  const latestLabel = visitLabel(latestVisitOfKind(v, allVisits));
  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={opd ? "OPD visit" : admissionLabel(v) || "Admission"}
        subtitle={opd ? formatDate(v.started_at) : stayLine}
        width={720}
        footer={
          !readOnly && (
            <div className="cv-drawer-actions">
              {openCase ? (
                <Button variant={isPaymentPending(openCase) ? "outline" : "primary"} write icon={ArrowRight} onClick={() => onResume(openCase)}>
                  {isPaymentPending(openCase) ? "View" : "Resume"} {formatCaseRef(openCase.cashless_case_id)}
                </Button>
              ) : offLatest ? (
                <Button variant="outline" write icon={Plus} onClick={() => setConfirmOlder({ visit: v, copy: offLatest })}>
                  {offLatest.button}
                </Button>
              ) : (
                <Button variant="primary" write icon={Plus} onClick={() => onStart(v)}>
                  {opd ? "Start a case for this visit" : "Start case for this admission"}
                </Button>
              )}
            </div>
          )
        }
      >
        {offLatest && (
          <div className="cv-notice is-info cv-drawer-note">
            <div className="cv-notice-body">{offLatest.note(latestLabel)}</div>
          </div>
        )}
        {!openCase && lateNote && (
          <div className="cv-notice is-warn cv-drawer-note">
            <div className="cv-notice-body">{lateNote}</div>
          </div>
        )}
        <div className="cv-card-body pt-drawer-facts">
          <div className="cv-kv"><span>Diagnos{dx.length > 1 ? "es" : "is"}</span><span>{dx.length ? dx.join(", ") : "—"}</span></div>
          <div className="cv-kv"><span>Doctor</span><span>{[v.primary_doctor?.name, v.primary_doctor?.specialization].filter(Boolean).join(" · ") || "—"}</span></div>
          {v.reason && <div className="cv-kv"><span>Reason</span><span>{v.reason}</span></div>}
          {procedures.length > 0 && (
            <div className="cv-kv">
              <span>Procedure{procedures.length > 1 ? "s" : ""}</span>
              <span>{procedures.map((p) => [p.code, p.name].filter(Boolean).join(" ")).join(", ")}</span>
            </div>
          )}
          {sponsors.length > 0 && <div className="cv-kv"><span>Sponsor tag</span><span>{sponsors.join(", ")}</span></div>}
          {cases.length > 0 && <div className="cv-kv"><span>Cases</span><span className="mono">{cases.map((c) => formatCaseRef(c.cashless_case_id)).join(", ")}</span></div>}
        </div>
        {invoices.length === 0 ? (
          <p className="pt-empty">{opd ? "No bill for this visit yet." : "No bill for this admission yet."}</p>
        ) : (
          <>
            <section className="cv-card">
              <div className="cv-card-head">
                <h3 className="cv-card-title">Bill</h3>
                <span className="cv-card-meta">{invoices.map((inv) => [inv.invoice_no, billingLabel(inv.billing_status), inv.payment_mode].filter(Boolean).join(" · ")).join(" | ")}</span>
              </div>
              <div className="cv-tw cv-in-card">
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Category</th>
                      <th className="is-num">Qty</th>
                      <th className="is-num">Rate</th>
                      <th className="is-num">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((li, n) => (
                      <tr key={li.line_item_id ?? n}>
                        <td>
                          {li.name}
                          <div className="cv-card-meta">{[li.code, invoices.length > 1 && li.invoice_no, formatSittings(li.package_items)].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td>{li.category ? humanize(li.category) : "—"}</td>
                        <td className="is-num">{li.quantity ?? "—"}</td>
                        <td className="is-num">{li.unit_price != null ? formatMoney(li.unit_price) : "—"}</td>
                        <td className="is-num">{li.net_amount != null ? formatMoney(li.net_amount) : "—"}</td>
                      </tr>
                    ))}
                    <tr className="is-total">
                      <td colSpan={4}>Billed</td>
                      <td className="is-num">{formatMoney(billed)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
            <section className="cv-card">
              <div className="cv-card-head">
                <h3 className="cv-card-title">Money</h3>
              </div>
              <div className="cv-card-body">
                <MoneyRows
                  rows={[
                    { label: "Billed", value: billed },
                    discount > 0 && { label: "Discount", value: -discount },
                    ...paid.map((p) => ({ label: p.kind, sub: [p.mode, p.ref, p.date && formatDate(p.date)].filter(Boolean).join(" · ") || null, value: -(Number(p.amount) || 0) })),
                    outstanding < 0 ? { label: "To refund", value: -outstanding, total: true, tone: "warn" } : { label: "To collect", value: outstanding, total: true, tone: outstanding > 0 ? "warn" : null },
                  ]}
                />
              </div>
            </section>
          </>
        )}
      </Drawer>
      <ConfirmModal
        open={!!confirmOlder}
        title={`Start a case on ${visitLabel(confirmOlder?.visit) || "this visit"}?`}
        confirmLabel="Start anyway"
        onCancel={() => setConfirmOlder(null)}
        onConfirm={() => {
          const picked = confirmOlder.visit;
          setConfirmOlder(null);
          onStart(picked);
        }}
      >
        <p className="cv-card-meta">{confirmOlder?.copy.body(latestLabel)}</p>
      </ConfirmModal>
    </>
  );
}

const decisionLabel = (v) => (v ? humanize(String(v).toLowerCase()) : null);

const CLAIM_LEG_LABELS = {
  draft: "Not sent",
  error: "Not sent, the last send failed",
  submitting: "With the payer",
  approved: "Approved",
  partial: "Partly approved",
  rejected: "Rejected",
  queried: "Queried by the payer",
  unclear: "The payer's answer is unclear",
};

const DISCHARGE_LEG_LABELS = {
  submitting: "With the payer",
  decision: "Answered by the payer",
  error: "Not sent, the last send failed",
  done: "Done",
};

export function CaseDrawer({ summary, tasks = [], onClose, onOpenCase, onOpenTask, readOnly }) {
  const open = !!summary;
  const caseId = summary?.cashless_case_id || null;
  const [state, setState] = useState({ key: null, full: null, error: null });
  useEffect(() => {
    if (!caseId) return undefined;
    let live = true;
    api
      .getCashlessStatus(caseId)
      .then((full) => live && setState({ key: caseId, full, error: null }))
      .catch((err) => {
        markHandled(err);
        if (live) setState({ key: caseId, full: null, error: err?.message || "The case could not be read." });
      });
    return () => {
      live = false;
    };
  }, [caseId]);
  const loading = !!caseId && state.key !== caseId;
  const full = state.key === caseId ? state.full : null;
  const preauth = full?.preauth;
  const preauthTotals = wholeTotals(preauth?.totals, preauth?.items, full?.package_money);
  const claim = full?.claim;
  const payment = full?.payment;
  const caseTasks = full?.pending_tasks?.length ? full.pending_tasks : tasks;
  const s = summary || {};
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={caseId ? formatCaseRef(caseId) : `Claim #${s.claim_id}`}
      subtitle={[s.admission_no, s.created_at && `opened ${formatDate(s.created_at)}`].filter(Boolean).join(" · ") || null}
      width={680}
      footer={
        <div className="cv-drawer-actions">
          <Button variant="primary" icon={ArrowRight} onClick={() => onOpenCase(s)}>
            Open the case
          </Button>
        </div>
      }
    >
      {loading ? (
        <LoadingBlock compact text="Reading the case…" />
      ) : (
        <>
          {state.key === caseId && state.error && (
            <div className="cv-notice is-warn cv-drawer-note">
              <div className="cv-notice-body">The full case could not be loaded, so only a summary is shown: {state.error}</div>
            </div>
          )}
          <div className="cv-card-body pt-drawer-facts">
            <div className="cv-kv"><span>Payer</span><span><PayerName id={s.payer_id} name={s.payer_name} fallback="Not chosen yet" /></span></div>
            <div className="cv-kv"><span>Policy</span><span className="mono">{s.policy_number || "—"}</span></div>
            <div className="cv-kv"><span>Stage</span><span><CaseStatusChip claim={s} /></span></div>
            <div className="cv-kv">
              <span>Pre-auth</span>
              <span>
                {decisionLabel(preauth?.decision) || decisionLabel(s.preauth_status) || "Not sent"}
                {preauth?.preauth_ref && <span className="mono cv-card-meta"> · {preauth.preauth_ref}</span>}
              </span>
            </div>
            {full?.legs?.discharge && full.legs.discharge !== "none" && (
              <div className="cv-kv"><span>Discharge</span><span>{DISCHARGE_LEG_LABELS[full.legs.discharge] || humanize(full.legs.discharge)}</span></div>
            )}
            <div className="cv-kv"><span>Claim</span><span>{CLAIM_LEG_LABELS[full?.legs?.claim] || decisionLabel(claim?.decision) || (claim ? "With the payer" : "Not sent")}</span></div>
            <div className="cv-kv">
              <span>Payment</span>
              <span>
                {payment?.settled ? "Settled" : payment?.latest_stage ? humanize(payment.latest_stage) : "None yet"}
                {payment?.utr && <span className="mono cv-card-meta"> · {utrText(payment.utr)}</span>}
              </span>
            </div>
          </div>
          <section className="cv-card">
            <div className="cv-card-head">
              <h3 className="cv-card-title">Money</h3>
            </div>
            <div className="cv-card-body">
              <MoneyRows
                rows={[
                  { label: "Billed", value: s.billed_amount ?? preauthTotals?.submitted?.value ?? null },
                  preauth && { label: "Pre-auth approved", value: amountOf(preauthTotals) },
                  claim && { label: "Claim approved", value: amountOf(claim.totals) },
                  { label: "Paid by the payer", value: payment?.net ?? null, total: true },
                ]}
              />
            </div>
          </section>
          <section className="cv-card">
            <div className="cv-card-head">
              <h3 className="cv-card-title">To do on this case</h3>
            </div>
            {caseTasks.length === 0 ? (
              <p className="cv-card-intro">Nothing to do on this case right now.</p>
            ) : (
              <div className="cv-card-body">
                {caseTasks.map((t, ti) => (
                  <div key={t.id ?? t.task_id ?? ti} className="cv-kv pt-task-row">
                    <span>
                      <div className="pt-strong">{taskLabel(t.task_type) || t.title}</div>
                      <div className="pt-sub">
                        {[t.created_at && `raised ${formatRelative(t.created_at)}`, (t.priority === "urgent" || t.priority === "high") && priorityLabel(t.priority)].filter(Boolean).join(" · ")}
                      </div>
                    </span>
                    {!readOnly && (
                      <button type="button" className="cc-act" onClick={() => onOpenTask(t)}>
                        Do this
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          <div className="cv-card-body">
            <TechnicalDetails ids={[{ label: "Case id", value: caseId }, { label: "Claim id", value: s.claim_id ?? claim?.claim_id }, { label: "Pre-auth request", value: preauth?.correlation_id }, { label: "Claim request", value: claim?.correlation_id }]} />
          </div>
        </>
      )}
    </Drawer>
  );
}
