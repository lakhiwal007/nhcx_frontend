import { useState } from "react";
import { api } from "../../../api";
import { useSend } from "../../../hooks/util/useSend";
import { DateField } from "../../ui/DatePicker";
import { minuteOf } from "../../../lib/days.js";
import { formatMoney } from "../../../lib/format.js";

const DISCHARGE_TYPES = [
  { value: "DTH", label: "Home (normal discharge)" },
  { value: "DTM", label: "Death" },
  { value: "LAMA", label: "Left against medical advice (LAMA)" },
  { value: "DAMA", label: "Discharged against medical advice (DAMA)" },
];
const DISCHARGE_STAGES = ["Before Surgery", "During Surgery", "After Surgery"];
const LM100_STAGES = ["Before Surgery", "During Surgery"];
const FUTURE_SLACK_MS = 10 * 60 * 1000;

const toLocalInput = (iso) => (iso ? String(iso).slice(0, 16) : "");
const fromLocalInput = (value) => (value ? `${value}:00+05:30` : null);
const instant = (value) => {
  if (!value) return null;
  const text = String(value);
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00+05:30` : /[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text}+05:30`);
  return Number.isNaN(ms) ? null : ms;
};

const latestMinute = () => minuteOf(new Date(Date.now() + FUTURE_SLACK_MS));

function timeProblem(values, admittedAt) {
  const admitted = instant(admittedAt);
  const left = instant(values.discharged_at);
  const surgery = instant(values.surgery_at);
  const death = values.type === "DTM" ? instant(values.death_at) : null;
  if (admitted && left && left < admitted) return "Discharge is before admission. Correct the dates.";
  if (admitted && surgery && surgery < admitted) return "Surgery is before admission. Correct the dates.";
  if (left && surgery && surgery > left) return "Surgery is after discharge. Correct the dates.";
  if (admitted && death && death < admitted) return "Death is before admission. Correct the dates.";
  const latest = Date.now() + FUTURE_SLACK_MS;
  if (left && left > latest) return "Discharge date is in the future. Correct it.";
  if (surgery && surgery > latest) return "Surgery date is in the future. Correct it.";
  if (death && death > latest) return "Date of death is in the future. Correct it.";
  return null;
}

export default function DischargeDetailsPane({ claimId, discharge, rules, locked, onSaved, admittedAt }) {
  const rates = rules?.lm100_rates || [];
  const tiers = rules?.preauth_tiers || [];
  const sameTier = (a, b) => String(a || "").toUpperCase() === String(b || "").toUpperCase();
  const approvedRate = rates.find((r) => tiers.some((t) => sameTier(t.code, r.code)));
  const initial = {
    type: discharge?.type || "",
    stage: discharge?.stage || rules?.default_stage || "",
    surgery_at: toLocalInput(discharge?.surgery_at),
    death_at: toLocalInput(discharge?.death_at),
    discharged_at: toLocalInput(discharge?.discharged_at),
    stratification: discharge?.stratification || approvedRate?.code || "",
  };
  const [values, setValues] = useState(initial);
  const put = (key) => (value) => setValues((p) => ({ ...p, [key]: value }));
  const set = (key) => (e) => put(key)(e.target.value);
  const admitted = instant(admittedAt);
  const from = admitted ? { min: minuteOf(new Date(admitted)), minWord: "admission" } : {};
  const latest = latestMinute();
  const untilLeft = values.discharged_at && values.discharged_at < latest ? { max: values.discharged_at, maxWord: "discharge" } : { max: latest };
  const lm100 = ["LAMA", "DAMA"].includes(values.type) && (rules?.lm100_stages || LM100_STAGES).includes(values.stage);
  const tierChanged = lm100 && tiers.length > 0 && !!values.stratification && !tiers.some((t) => sameTier(t.code, values.stratification));
  const changed = Object.keys(initial).some((k) => (values[k] || "") !== (initial[k] || ""));
  const problem = timeProblem(values, admittedAt);

  const save = useSend(
    async () => {
      const body = {
        type: values.type || null,
        stage: values.stage || null,
        surgery_at: fromLocalInput(values.surgery_at),
        death_at: values.type === "DTM" ? fromLocalInput(values.death_at) : null,
        discharged_at: fromLocalInput(values.discharged_at),
        stratification: lm100 ? values.stratification || null : null,
      };
      const clean = Object.fromEntries(Object.entries(body).filter(([, v]) => v));
      const res = await api.patchPatientContext(claimId, { patient_context: { discharge: clean } });
      return res?.missing_fields ?? [];
    },
    { success: "Discharge details saved", onDone: (remaining) => onSaved(remaining) },
  );

  return (
    <section className="cv-card" aria-label="How the patient left">
      <div className="cv-card-head">
        <h2 className="cv-card-title">How the patient left</h2>
        <span className="cv-card-meta">The payer needs this with the discharge papers.</span>
        {!locked && changed && (
          <span className="cv-card-tools">
            <button type="button" className="cv-link" onClick={() => setValues(initial)}>
              Reset to hospital record
            </button>
          </span>
        )}
      </div>
      {save.error && (
        <div className="cv-card-body">
          <div className="cv-notice is-bad" role="alert">
            <div className="cv-notice-body">{save.error}</div>
          </div>
        </div>
      )}
      <fieldset className="cv-plain cv-card-body cv-form-grid" disabled={locked}>
        <label className="cv-field-stack">
          <span className="cv-field-key">How the patient left</span>
          <select className="cv-ctl" value={values.type} onChange={set("type")}>
            <option value="">Choose…</option>
            {DISCHARGE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="cv-field-stack">
          <span className="cv-field-key">Stage</span>
          <select className="cv-ctl" value={values.stage} onChange={set("stage")}>
            <option value="">Choose…</option>
            {DISCHARGE_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="cv-field-stack">
          <span className="cv-field-key">Discharge date and time</span>
          <DateField time label="Discharge date and time" value={values.discharged_at} onChange={put("discharged_at")} {...from} max={latest} />
        </label>
        <label className="cv-field-stack">
          <span className="cv-field-key">Surgery date and time (if any)</span>
          <DateField time label="Surgery date and time" value={values.surgery_at} onChange={put("surgery_at")} {...from} {...untilLeft} />
        </label>
        {values.type === "DTM" && (
          <label className="cv-field-stack">
            <span className="cv-field-key">Date and time of death</span>
            <DateField time label="Date and time of death" value={values.death_at} onChange={put("death_at")} {...from} max={latest} />
          </label>
        )}
        {lm100 && (
          <label className="cv-field-stack">
            <span className="cv-field-key">Ward for the LM100 claim</span>
            <select className="cv-ctl" value={values.stratification} onChange={set("stratification")}>
              <option value="">Choose…</option>
              {rates.map((r) => (
                <option key={r.code} value={r.code}>{`${r.label || r.code} · ${formatMoney(r.rate)} a day`}</option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {problem && (
        <div className="cv-card-body">
          <div className="cv-notice is-bad" role="alert">
            <div className="cv-notice-body">{problem}</div>
          </div>
        </div>
      )}
      {lm100 && (
        <div className="cv-card-body">
          <div className="cv-notice is-warn">
            <div className="cv-notice-body">
              {rates.length
                ? "Claimed as LM100 at the ward rate. Other items drop out."
                : "No LM100 rates in the plan. Fetch it again."}
            </div>
          </div>
        </div>
      )}
      {tierChanged && (
        <div className="cv-card-body">
          <div className="cv-notice is-warn" role="status">
            <div className="cv-notice-body">
              {`The pre-auth was approved for ${tiers.map((t) => t.label || t.code).join(" or ")}. The payer may refuse another ward. Check the ward before sending.`}
            </div>
          </div>
        </div>
      )}
      {!locked && (
        <div className="cv-card-body cv-pane-action">
          <button type="button" className="cv-btn" disabled={save.busy || !!problem} onClick={save.run}>
            {save.busy ? "Saving…" : "Save discharge details"}
          </button>
        </div>
      )}
    </section>
  );
}
