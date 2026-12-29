const isCancel = (e) => /cancel/.test(e.type || "");

export function lastCancelRefusal(events) {
  const all = events || [];
  const sent = all.findLast(isCancel);
  if (!sent) return null;

  const same = all.filter((e) => e === sent || (!!sent.correlation_id && e.correlation_id === sent.correlation_id));
  const answer = same.find((e) => e.error?.phase === "payer");
  if (!answer) return null;
  return { at: answer.ts || sent.ts || null, code: answer.error.code || null, reason: (answer.error.message || "").trim() || null };
}
