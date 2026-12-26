import { useEffect, useState } from "react";
import { api, markHandled } from "../../api";
import { useSend } from "../../hooks/util/useSend";
import { Drawer } from "../ui/Overlay";
import Dropdown from "../ui/Dropdown";
import PayerName from "../ui/PayerName";
import { payerLabel, usePayerNames } from "../../lib/payerNames";
import { formatCaseRef, formatDate, formatMoney } from "../../lib/format.js";

const OTHER = "__other__";

const payerCode = (id) => String(id || "").split("@")[0].toLowerCase();
const caseKey = (c) => String(c.cashless_case_id ?? c.id);

function likelyCases(payment, list) {
  if (!payment) return [];
  const paid = Number(payment.total_payment_amount ?? payment.net_payment_amount) || 0;
  return list
    .filter((c) => c.claim_id != null && String(c.payer_id || "") === String(payment.payer_id || "") && !/SETTLED/i.test(c.payment_status || ""))
    .map((c) => {
      const approved = Number(c.approved_amount);
      const gap = approved > 0 && paid > 0 ? Math.abs(approved - paid) / approved : null;
      const reason = gap == null ? "Same payer, not paid yet" : gap <= 0.02 ? `Approved ${formatMoney(approved)}, matches the payment` : gap <= 0.15 ? `Approved ${formatMoney(approved)}, close to the payment` : null;
      return reason && { c, reason, score: gap == null ? 0.5 : 1 - gap };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export default function LinkPaymentDrawer({ payment, onClose, onLinked }) {
  const open = !!payment;
  const [cases, setCases] = useState({ loaded: false, list: [] });
  const [choice, setChoice] = useState("");
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(false);
  const [otherPayerOk, setOtherPayerOk] = useState(null);

  const [openedFor, setOpenedFor] = useState(null);
  if ((payment?.id ?? null) !== openedFor) {
    setOpenedFor(payment?.id ?? null);
    setChoice("");
    setTyped("");
    setDone(false);
    if (payment) setCases({ loaded: false, list: [] });
  }

  useEffect(() => {
    if (!open || cases.loaded) return undefined;
    let live = true;
    api
      .getDashboardClaims({ limit: 200 })
      .then((res) => live && setCases({ loaded: true, list: res?.claims || [] }))
      .catch((err) => {
        markHandled(err);
        if (live) setCases({ loaded: true, list: [] });
      });
    return () => {
      live = false;
    };
  }, [open, cases.loaded]);

  usePayerNames(cases.list);
  const options = [
    ...cases.list.map((c) => ({ value: String(c.cashless_case_id ?? c.id), label: `${formatCaseRef(c.cashless_case_id ?? c.id)} · ${c.patient_name || c.child_name || "—"} · ${payerLabel(c.payer_id, c.payer_name) || "no payer"}` })),
    { value: OTHER, label: "Another case number…" },
  ];
  const caseId = choice && choice !== OTHER ? Number(choice) : Number(typed.trim().replace(/^case-/i, ""));
  const valid = caseId > 0;
  const chosen = cases.list.find((c) => caseKey(c) === String(caseId || ""));
  const otherPayer = !!chosen?.payer_id && !!payment?.payer_id && payerCode(chosen.payer_id) !== payerCode(payment.payer_id);
  const confirmed = !otherPayer || otherPayerOk === caseKey(chosen);
  const likely = cases.loaded ? likelyCases(payment, cases.list) : [];

  const link = useSend(
    async () => {
      const res = await api.linkPayment(payment.id, { cashless_case_id: caseId });
      setDone(true);
      await new Promise((r) => setTimeout(r, 700));
      onLinked?.(res);
      onClose();
      return res;
    },
    { success: `Payment linked to ${formatCaseRef(caseId)}` },
  );
  const close = () => {
    link.reset();
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={link.busy ? undefined : close}
      title="Link this payment to a case"
      subtitle="Choose the case this payment is for."
      width={560}
      footer={
        <div className="cv-drawer-actions">
          <button type="button" className="cv-btn" onClick={close} disabled={link.busy}>
            Cancel
          </button>
          <button type="button" className="cv-btn is-primary" disabled={!valid || !confirmed || link.busy} aria-busy={link.busy && !done} onClick={link.run}>
            {done ? (
              <>
                <svg className="cv-btn-tick" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> Linked
              </>
            ) : link.busy ? "Linking…" : valid ? `Link to ${formatCaseRef(caseId)}` : "Link"}
          </button>
        </div>
      }
    >
      {payment && (
        <div className="cm-form">
          <div className="cm-facts">
            <div className="cv-kv"><span>Payment</span><span className="cv-mono">{payment.payment_reference || payment.notice_identifier || "—"}</span></div>
            <div className="cv-kv"><span>Payer</span><span><PayerName id={payment.payer_id} name={payment.payer_name} /></span></div>
            <div className="cv-kv"><span>Payer named</span><span className="cv-mono">{payment.claim_reference || "nothing"}</span></div>
            <div className="cv-kv"><span>Net credited</span><span className="money">{formatMoney(payment.net_payment_amount)}</span></div>
            <div className="cv-kv"><span>Paid on</span><span>{payment.payment_date ? formatDate(payment.payment_date) : "—"}</span></div>
          </div>
          {likely.length > 0 && (
            <div className="cv-field-stack">
              <span className="cv-field-key">Cases this may pay for</span>
              <ul className="cc-close-list" role="radiogroup" aria-label="Cases this may pay for">
                {likely.map(({ c, reason }) => (
                  <li key={caseKey(c)} className="cc-close-row">
                    <label className="cv-radio-label">
                      <input type="radio" name="likely-case" checked={choice === caseKey(c)} onChange={() => setChoice(caseKey(c))} />
                      <span className="cc-close-ref">{formatCaseRef(c.cashless_case_id ?? c.id)} · {c.patient_name || c.child_name || "—"}</span>
                    </label>
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="cv-field-stack">
            <span className="cv-field-key">{likely.length ? "Or choose another case" : "Case"}</span>
            {cases.loaded ? <Dropdown ariaLabel="Case" value={choice} options={options} placeholder="Choose the case this pays for" onChange={setChoice} /> : <span className="cv-card-meta">Loading the cases…</span>}
            {choice === OTHER && <input className="cv-ctl cv-ctl-fill" aria-label="Case number" placeholder="Case number, e.g. CASE-41" value={typed} onChange={(e) => setTyped(e.target.value)} />}
          </div>
          {chosen && (
            <div className="cv-notice is-info">
              <div className="cv-notice-body">
                {formatCaseRef(chosen.cashless_case_id ?? chosen.id)} · {chosen.patient_name || chosen.child_name} · {chosen.policy_number || "no policy on record"}
                {chosen.approved_amount != null ? ` · approved ${formatMoney(chosen.approved_amount)}` : ""}
              </div>
            </div>
          )}
          {otherPayer && (
            <div className="cv-notice is-warn">
              <label className="cv-radio-label cv-notice-body">
                <input type="checkbox" checked={confirmed} onChange={(e) => setOtherPayerOk(e.target.checked ? caseKey(chosen) : null)} />
                <span>This case is with a different payer, {payerLabel(chosen.payer_id, chosen.payer_name)}. Link it anyway.</span>
              </label>
            </div>
          )}
          {link.error && (
            <div className="cv-notice is-bad" role="alert">
              <div className="cv-notice-body">{link.error}</div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
