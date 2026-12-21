export function shortPacks(cycle) {
  if (!cycle || cycle.ended) return [];
  return (cycle.packages || [cycle]).filter((p) => p.approved_sessions && p.sessions.length < p.approved_sessions);
}
