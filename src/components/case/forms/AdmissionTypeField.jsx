import { api } from "../../../api";
import { useSend } from "../../../hooks/util/useSend";
import Dropdown from "../../ui/Dropdown";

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
  return <Dropdown compact ariaLabel="Admission type" value={value || ""} placeholder="Choose" options={OPTIONS} onChange={(next) => next !== value && save.run(next)} />;
}
