const VISIT_KINDS = [
  { value: "ipd", label: "Admissions" },
  { value: "opd", label: "OPD visits" },
];

export default function VisitKindToggle({ value, onChange, counts }) {
  return (
    <div className="wq-seg" role="radiogroup" aria-label="Visit type">
      {VISIT_KINDS.map((k) => (
        <button key={k.value} type="button" role="radio" aria-checked={value === k.value} className={`wq-seg-btn${value === k.value ? " is-on" : ""}`} onClick={() => onChange(k.value)}>
          {k.label}
          {counts && <span className="wq-chip-count">{counts[k.value] ?? 0}</span>}
        </button>
      ))}
    </div>
  );
}
