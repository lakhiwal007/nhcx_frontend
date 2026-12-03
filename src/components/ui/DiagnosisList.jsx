export default function DiagnosisList({ names, max = 2, empty = "—" }) {
  const list = (names || []).filter(Boolean);
  if (!list.length) return <>{empty}</>;
  const shown = list.slice(0, max);
  const rest = list.length - shown.length;
  return (
    <span className="pt-clip" title={list.join("\n")}>
      {shown.join(", ")}
      {rest > 0 && <span className="pt-count">+{rest}</span>}
    </span>
  );
}
