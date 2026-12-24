import { plainText } from "../../../lib/format.js";

const upper = (code) => String(code ?? "").trim().toUpperCase();

const isNote = (c) => c.kind === "cyclic_package" || (c.kind === "implant_missing" && c.level === "warn");

export const isPackageCheck = (c) => !!(c.code || c.codes?.length);

export const openChecks = (checks) => (checks || []).filter((c) => c.level === "block" || c.level === "warn");

export const checksToFix = (checks) => openChecks(checks).filter((c) => !isNote(c));

export const blockingChecks = (checks) => checksToFix(checks).filter((c) => c.level === "block");

export function splitChecks(checks, codes) {
  const held = new Set([...codes].map(upper));
  const byCode = new Map();
  const shared = [];
  for (const c of openChecks(checks)) {
    if (c.kind === "cyclic_package" || !isPackageCheck(c)) continue;
    const code = upper(c.code);
    if (code && held.has(code)) byCode.set(code, [...(byCode.get(code) || []), c]);
    else shared.push(c);
  }
  return { of: (code) => byCode.get(upper(code)) || [], shared };
}

export function packageFlag(checks) {
  const mine = checksToFix(checks).filter(isPackageCheck);
  if (!mine.length) return undefined;
  return mine.some((c) => c.level === "block") ? "bad" : "warn";
}

export const checkRows = (checks, fixOf, { blocks = true } = {}) =>
  checksToFix(checks).map((c, i) => ({
    id: `rule-${i}-${c.kind}`,
    tone: c.level === "block" ? "bad" : "warn",
    blocks: blocks && c.level === "block",
    name: plainText(c.message),
    ...fixOf(c),
  }));
