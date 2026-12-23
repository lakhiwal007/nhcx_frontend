import { useLayoutEffect, useRef, useState } from "react";
import CountUp from "../../ui/CountUp";
import { MessageSquare, NotebookPen } from "lucide-react";
import { Modal } from "../../ui/Overlay";
import BackButton from "../../ui/BackButton";
import PayerName from "../../ui/PayerName";
import CopyButton from "../../ui/CopyButton";
import { InfoTip } from "../../ui/Common";
import { formatAge, formatDateTime, formatMoney, humanize, formatCaseRef, photoSrc } from "../../../lib/format.js";

function Fact({ label, term, value, count, note, copy, due, money }) {
  const title = [label, value, note].filter(Boolean).join(" · ");
  return (
    <div className={`cv-fact${due ? " is-due" : ""}${money ? " is-money" : ""}`} title={title}>
      <span className="cv-fact-key">
        {label}
        {term && <InfoTip term={term} />}
      </span>
      <span className="cv-fact-val">
        <span className={`cv-fact-text${copy ? " is-code" : ""}`}>{count != null ? <CountUp value={count} text={value} /> : value}</span>
        {copy && <CopyButton value={String(value)} label={`Copy ${label}`} iconOnly className="cv-idcell-copy" />}
      </span>
      {note && <span className="cv-fact-note">{note}</span>}
    </div>
  );
}

function Avatar({ patient }) {
  const src = photoSrc(patient.profile_photo);
  if (src) return <img className="cv-rec-av" src={src} alt="" />;
  const initials = String(patient.name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className="cv-rec-av" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

const when = (value) => (value ? formatDateTime(value) : null);

function MoreDetails({ children, hidden }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cv-facts-more">
      <button type="button" className="cv-btn" aria-haspopup="dialog" onClick={() => setOpen(true)} title={hidden ? `${hidden} more` : undefined}>
        Details
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Case details" width={560}>
        <div className="cv-facts-pop">{children}</div>
        <div className="confirm-actions">
          <button type="button" className="cv-btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </Modal>
    </div>
  );
}

const MORE_WIDTH = 96;

function fitFacts(sizes, room) {
  const total = sizes.reduce((sum, size) => sum + size.width, 0);
  if (total <= room) return sizes.map(() => true);
  const shown = sizes.map(() => false);
  let used = MORE_WIDTH;
  [...sizes.keys()].sort((a, b) => sizes[a].rank - sizes[b].rank).forEach((i) => {
    if (used + sizes[i].width <= room) {
      shown[i] = true;
      used += sizes[i].width;
    }
  });
  return shown;
}

const GAP = 16;
const INLINE_FACTS = 2;

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function useFactFit(facts, { row, who, tools, ruler }) {
  const [fit, setFit] = useState(() => ({ stacked: false, shown: facts.map(() => true) }));
  const signature = facts.map((f) => `${f.label}:${f.value}:${f.note || ""}`).join("|");

  useLayoutEffect(() => {
    const measure = () => {
      if (!row.current || !ruler.current) return;
      const sizes = [...ruler.current.children].map((node) => ({ width: Math.ceil(node.getBoundingClientRect().width), rank: Number(node.dataset.rank) }));
      const width = row.current.clientWidth;
      const taken = (who.current?.offsetWidth || 0) + (tools.current?.offsetWidth || 0) + GAP * 2;
      const inline = fitFacts(sizes, width - taken);
      const enough = inline.filter(Boolean).length >= Math.min(INLINE_FACTS, sizes.length);
      const next = enough ? { stacked: false, shown: inline } : { stacked: true, shown: fitFacts(sizes, width) };
      setFit((prev) => (prev.stacked === next.stacked && same(prev.shown, next.shown) ? prev : next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    [row, who, tools].forEach((ref) => ref.current && watch.observe(ref.current));
    return () => watch.disconnect();
  }, [signature, row, who, tools, ruler]);

  return fit;
}

function FactStrip({ facts, extra, shown, ruler }) {
  const hidden = shown.filter((v) => !v).length + extra.length;
  return (
    <div className="cv-facts">
      <div className="cv-facts-ruler" ref={ruler} aria-hidden="true">
        {facts.map((f) => (
          <div key={f.label} data-rank={f.rank}>
            <Fact {...f} count={null} />
          </div>
        ))}
      </div>
      <div className="cv-facts-row">
        {facts.map((f, i) => (shown[i] ? <Fact key={f.label} {...f} /> : null))}
      </div>
      {hidden > 0 && (
        <MoreDetails hidden={hidden}>
          {[...facts, ...extra].map((f) => (
            <Fact key={f.label} {...f} count={null} />
          ))}
        </MoreDetails>
      )}
    </div>
  );
}

export default function CaseFileHeader({ patient, caseState, effectiveCase, preauthRef, statusPill, onBack, backLabel = "Back", money = {}, notesCount = 0, onOpenNotes, messagesCount = 0, questionsCount = 0, onOpenMessages }) {
  const policyNumber = caseState.policy?.policy_number || effectiveCase.policy_number;
  const payerId = effectiveCase.payer_id;
  const payerName = caseState.payer?.name;
  const stay = effectiveCase.stay || {};
  const meta = [patient.child_id != null ? `Patient #${patient.child_id}` : null, humanize(patient.gender, null), patient.dob ? formatAge(patient.dob) : null].filter(Boolean);
  const caseRef = caseState.cashless_case_id && formatCaseRef(caseState.cashless_case_id);
  const admittedNote = [stay.admission_no, stay.admission_type && humanize(stay.admission_type)].filter(Boolean).join(" · ");
  const amount = (value) => (value != null ? formatMoney(value) : null);
  const facts = [
    caseRef && { label: "Case", term: "cashless", value: caseRef, copy: true, rank: 3 },
    stay.visited_at && { label: "OPD visit", value: when(stay.visited_at), rank: 8 },
    (stay.admitted_at || stay.admission_no) && { label: "Admission", value: when(stay.admitted_at) || stay.admission_no, note: stay.admitted_at ? admittedNote : null, rank: 8 },
    preauthRef && { label: "Pre-auth ref", term: "preauth", value: preauthRef, copy: true, rank: 7 },
    caseState.claim_id && { label: "Claim", term: "claim", value: caseState.claim_id, copy: true, rank: 6 },
    stay.discharged_at && { label: "Discharge", value: when(stay.discharged_at), note: stay.discharge_how, rank: 9 },
    policyNumber && { label: "Policy", term: "policy_number", value: policyNumber, copy: true, rank: 4 },
    money.requested && { label: money.requested.label, value: amount(money.requested.value), count: Number(money.requested.value), money: true, rank: 5 },
    money.approved && { label: money.approved.label, value: amount(money.approved.value), count: Number(money.approved.value), money: true, rank: 2 },
    money.hisBill != null && { label: "HIS bill", value: amount(money.hisBill), count: Number(money.hisBill), money: true, rank: 5 },
    money.payable != null && { label: "Patient pays", value: amount(money.payable), count: Number(money.payable), note: money.estimate ? "estimate" : null, due: money.payable > 0, money: true, rank: 1 },
  ].filter(Boolean);
  const payerRef = caseState.payer_case_number || effectiveCase.payer_case_number;
  const extra = [
    payerRef && payerRef !== caseRef && { label: "Case number with payer", value: payerRef, note: "new after a cancelled pre-auth", copy: true },
    money.notCovered != null && { label: "Not covered by packages", value: amount(money.notCovered), note: "the hospital absorbs it unless marked for the patient", money: true },
  ].filter(Boolean);
  const row = useRef(null);
  const who = useRef(null);
  const tools = useRef(null);
  const ruler = useRef(null);
  const { stacked, shown } = useFactFit(facts, { row, who, tools, ruler });

  return (
    <section className="cv-head cv-rec" aria-label="Patient and ids">
      <div className={`cv-rec-row${stacked ? " is-stacked" : ""}`} ref={row}>
        <div className="cv-rec-id" ref={who}>
          {onBack && (
            <BackButton className="cv-head-back" onClick={onBack}>
              {backLabel}
            </BackButton>
          )}
          <Avatar patient={patient} />
          <div className="cv-rec-who">
            <div className="cv-rec-line">
              <h2 className="cv-head-name">{patient.name}</h2>
              {statusPill}
            </div>
            {meta.length > 0 && <div className="cv-head-meta">{meta.join(" · ")}</div>}
          </div>
        </div>
        {facts.length > 0 && <FactStrip facts={facts} extra={extra} shown={shown.length === facts.length ? shown : facts.map(() => true)} ruler={ruler} />}
        <div className="cv-rec-tools" ref={tools}>
        {(payerId || payerName) && (
          <div className="cv-rec-payer">
            <span className="cv-rec-payer-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6l8-3z" />
                <path d="M8 12.2l2.6 2.6L16 9.4" className="tick" />
              </svg>
            </span>
            <span className="cv-rec-payer-name">
              <PayerName id={payerId} name={payerName} showCode />
            </span>
          </div>
        )}
        {onOpenMessages && (
          <button
            type="button"
            className={`cv-btn cv-rec-notes${questionsCount ? " is-due" : ""}`}
            onClick={onOpenMessages}
            title={questionsCount ? `${questionsCount} waiting for your answer` : undefined}
            aria-label={`Messages${questionsCount || messagesCount ? `, ${questionsCount || messagesCount}` : ""}`}
          >
            <MessageSquare size={14} aria-hidden="true" />
            <span className="cv-rec-word">Messages</span>
            {questionsCount || messagesCount ? <span className="cv-rec-count">{questionsCount || messagesCount}</span> : null}
          </button>
        )}
        {onOpenNotes && (
          <button type="button" className="cv-btn cv-rec-notes" onClick={onOpenNotes} aria-label={`Notes${notesCount ? `, ${notesCount}` : ""}`}>
            <NotebookPen size={14} aria-hidden="true" />
            <span className="cv-rec-word">Notes</span>
            {notesCount ? <span className="cv-rec-count">{notesCount}</span> : null}
          </button>
        )}
        </div>
      </div>
    </section>
  );
}
