export const asPayer = (row) => row && { ...row, payer: true };

export function checklistProgress(rows, toFix, toCheck = 0) {
  const own = rows.filter((r) => !r.ref && !r.payer && !r.flag);
  if (own.length === 0) return null;
  const done = own.filter((r) => r.record || r.tone === "ok").length;
  const waiting = own.filter((r) => !r.record && r.tone === "wait").length;
  const notStarted = own.filter((r) => !r.record && r.tone === "idle").length;
  const total = done + toFix + toCheck + waiting + notStarted;
  const text =
    done === total
      ? done === 1 ? "Done" : `All ${done} done`
      : [done && `${done} done`, toFix && `${toFix} to fix`, toCheck && `${toCheck} to check`, waiting && `${waiting} waiting`, notStarted && `${notStarted} not started`].filter(Boolean).join(" · ");
  return { done, total, text };
}
