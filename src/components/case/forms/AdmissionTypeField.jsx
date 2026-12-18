import { api } from "../../../api";
import { useSend } from "../../../hooks/util/useSend";

const OPTIONS = [
  { value: "planned", label: "Planned" },
  { value: "emergency", label: "Emergency" },
];

export default function AdmissionTypeField({ caseId, value, locked, onSaved }) {
  const save = useSend(
    async (admission_type) => {
      const res = await api.patchCashlessPatientContext(caseId, { patient_context: { admission_type } });
      onSaved?.();
      return res;
    },
    { success: "Admission type saved" },
  );
  if (locked || !caseId) return <span>{OPTIONS.find((o) => o.value === value)?.label || "Not set"}</span>;
  return (
    <div className="pf-choice cv-admit-type" role="radiogroup" aria-label="Admission type">
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={`pf-choice-btn${value === o.value ? " is-on" : ""}`} disabled={save.busy} onClick={() => o.value !== value && save.run(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
