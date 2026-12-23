export const sessionTally = (packs) => ({
  done: packs.reduce((n, p) => n + p.sessions.length, 0),
  approved: packs.reduce((n, p) => n + p.approved_sessions, 0),
});

export function nextSession(cycle, now = Date.now()) {
  const times = shortPacks(cycle).map((p) => (p.next_allowed_at ? new Date(p.next_allowed_at).getTime() : 0));
  if (!times.length) return null;
  const first = Math.min(...times);
  return first > now ? new Date(first) : null;
}

export function shortPacks(cycle) {
  if (!cycle || cycle.ended) return [];
  return (cycle.packages || [cycle]).filter((p) => p.approved_sessions && p.sessions.length < p.approved_sessions);
}
