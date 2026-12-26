import { formatDateTime, formatMoney, formatTime, humanize } from "../../../lib/format.js";
import { nextSession, sessionTally, shortPacks } from "./courseState";
import { asRecord } from "../step/useCasePane";
import { SUBJECTS } from "../step/checklistShared";
import { asPayer } from "../step/progress";

const GROUPS = SUBJECTS;
export const SEND_ROWS = ["discharge", "final", "decision"];

const LEFT_LABELS = { DTH: "Home", DTM: "Death", LAMA: "LAMA", DAMA: "DAMA" };

function afterDischarge(cycle, dischargedAt) {
  if (!dischargedAt || !String(dischargedAt).includes("T")) return null;
  const left = new Date(dischargedAt).getTime();
  return (cycle.packages || [cycle]).flatMap((p) => p.sessions).find((s) => s.ended_at && new Date(s.ended_at).getTime() > left) || null;
}

function opensAt(next) {
  return next.toDateString() === new Date().toDateString() ? `today ${formatTime(next)}` : formatDateTime(next);
}

function sessionsRow(cycle, dischargedAt, locked) {
  const count = cycle.sessions.length;
  const row = { id: "sessions", group: "patient", name: "Sessions" };
  if (!count) return { ...row, tone: "bad", blocks: true, fact: "0 recorded" };
  const late = afterDischarge(cycle, dischargedAt);
  if (late) return { ...row, tone: "bad", blocks: true, fact: `Session ${late.number} is after the discharge time`, act: "Fix", open: "left" };
  const short = shortPacks(cycle);
  if (short.length) {
    const { done, approved } = sessionTally(short);
    const next = locked ? null : nextSession(cycle);
    if (next) return { ...row, tone: "wait", blocks: true, fact: `${done} of ${approved} done, next one opens ${opensAt(next)}` };
    return { ...row, tone: "warn", blocks: true, fact: `${done} of ${approved} done` };
  }
  if (cycle.ended) return { ...row, tone: "ok", fact: `${count} recorded, ended early` };
  const fact = cycle.approved_sessions ? `${count} of ${cycle.approved_sessions} approved` : cycle.max_sessions ? `${count} of ${cycle.max_sessions} recorded` : `${count} recorded`;
  return { ...row, tone: "ok", fact };
}

function verifyRow(biometric, dischargedAt, locked) {
  if (biometric?.waived) return { id: "verify", group: "patient", name: "Verify the patient", tone: "ok", fact: "Not needed for a newborn", act: "View" };
  if (biometric?.sessions) return sessionsRow(biometric.sessions, dischargedAt, locked);
  if (!biometric?.required) return null;
  const row = { id: "verify", group: "patient", name: "Verify the patient", act: "Verify" };
  if (biometric.current) return { ...row, tone: "ok", fact: "Verified" };
  return { ...row, tone: "warn", fact: biometric.latest?.status === "verified" ? "Lapsed" : "Not verified" };
}

function patientRows(f) {
  const details = f.patientMissing > 0 && { id: "details", group: "patient", name: "Patient details", tone: "bad", fact: `${f.patientMissing} missing`, blocks: true };
  const newborn = f.newbornMissing?.includes("newborn.proof_of_birth") && { id: "newborn", group: "patient", name: "Newborn details", tone: "bad", fact: "Attach the proof of birth", blocks: true, act: "Attach", open: "files" };
  const left = f.dischargeRequired && {
    id: "left",
    group: "patient",
    name: "How they left",
    ...(f.dischargeMissing ? { tone: "bad", fact: `${f.dischargeMissing} missing`, blocks: true } : { tone: "ok", fact: LEFT_LABELS[f.dischargeType] || "Recorded" }),
  };
  return [verifyRow(f.biometric, f.dischargedAt, f.locked), details, newborn, left];
}

function stayRow(f) {
  const row = { id: "stay", group: "treatment", name: "Stay & pre-auth" };
  if (!f.hasPreauthRef) return { ...row, tone: "bad", fact: "No pre-auth", blocks: true, his: true };
  if (!f.dischargeDate && !f.dischargeRequired) return { ...row, tone: "warn", fact: "Not discharged", his: true };
  return { ...row, tone: "ok", fact: f.preauthRef };
}

function billRow(f) {
  const row = { id: "bill", group: "treatment", name: "Final bill" };
  if (f.hisBlocked) return { ...row, tone: "bad", fact: "Records incomplete", blocks: true, his: true };
  if (f.ceilingExcess > 0) return { ...row, tone: "warn", fact: `${formatMoney(f.ceilingExcess)} over`, blocks: !f.ackOverCeiling };
  return { ...row, tone: "ok", fact: f.authorised != null ? "Within authorised" : formatMoney(f.total) };
}

function asksRow(f) {
  const row = { id: "asks", group: "documents", name: "What the payer needs", act: "Open the list" };
  const open = f.asks.filter((a) => a.status !== "attached" && a.status !== "answered").length;
  if (f.blockingAsks) return { ...row, tone: "bad", fact: f.locked ? `${open} open` : `${f.blockingAsks} needed before you can send`, blocks: true };
  if (open) return { ...row, tone: "warn", fact: `${open} open` };
  return { ...row, tone: "ok", fact: f.asks.length ? "All in" : "Nothing extra" };
}

function filesRow(f) {
  const row = { id: "files", group: "documents", name: "Other files", act: "Attach" };
  if (f.hasMissingDocs) return { ...row, tone: "bad", fact: "A file is missing", blocks: true };
  return { ...row, tone: "ok", fact: `${f.attachedFiles} attached` };
}

function dischargeRow(f) {
  if (!f.dischargeIntimation) return null;
  const row = { id: "discharge", group: "payer", name: "Discharge claim" };
  if (f.dischargeRejected) return { ...row, tone: "refused", fact: "Rejected" };
  if (f.dischargeFailed) return { ...row, tone: "refused", fact: "Not delivered" };
  if (f.dischargePolling) return { ...row, tone: "wait", fact: "Waiting" };
  if (f.dischargeNoAnswer) return { ...row, tone: "warn", fact: "No answer yet" };
  if (f.dischargeDecision) return { ...row, tone: f.dischargeDecision === "APPROVED" ? "ok" : "warn", fact: humanize(f.dischargeDecision) };
  return f.dischargeSent ? { ...row, tone: "ok", fact: "Sent" } : { ...row, tone: "idle", fact: "Not sent" };
}

function finalRow(f) {
  const row = { id: "final", group: "payer", name: "Final claim" };
  if (f.finalFailed) return { ...row, tone: "refused", fact: "Not delivered" };
  if (!f.finalSent && f.dischargeIntimation && f.dischargeSent && !f.dischargeFailed && !f.dischargeDecision) return { ...row, tone: "wait", fact: "After the discharge decision" };
  return f.finalSent ? { ...row, tone: "ok", fact: "Sent" } : { ...row, tone: "idle", fact: "Not sent" };
}

function decisionRow(f) {
  const row = { id: "decision", group: "payer", name: "Decision" };
  if (f.decision === "APPROVED") return { ...row, tone: "ok", fact: "Approved" };
  if (f.decision === "PARTIALLY_APPROVED") return { ...row, tone: "warn", fact: "Part approved" };
  if (f.decision === "QUERIED") return { ...row, tone: "warn", fact: "Queried" };
  if (f.decision === "REJECTED") return { ...row, tone: "refused", fact: "Rejected" };
  if (f.notFound) return { ...row, tone: "warn", fact: "No record" };
  if (f.decision) return { ...row, tone: "warn", fact: "Unclear" };
  return f.finalSent ? { ...row, tone: "wait", fact: "Waiting" } : { ...row, tone: "idle", fact: "Not yet" };
}

export function buildClaimChecklist(f) {
  const yours = [
    ...patientRows(f),
    stayRow(f),
    { id: "justification", group: "treatment", name: "Reason for treatment", act: "View", ...(f.justified ? { tone: "ok", fact: "Doctor's notes attached" } : { tone: "warn", fact: "Add more notes in the HIS", his: true }) },
    billRow(f),
    asksRow(f),
    filesRow(f),
  ].filter(Boolean);
  const rows = [...(f.locked ? yours.map((r) => ({ ...asRecord(r), blocks: false })) : yours), asPayer(dischargeRow(f)), asPayer(finalRow(f)), asPayer(decisionRow(f))].filter(Boolean);
  return GROUPS.map(([id, title]) => ({ id, title, rows: rows.filter((r) => r.group === id) })).filter((g) => g.rows.length > 0);
}

export function firstClaimItem(groups, { finalSent, locked, blockers }) {
  const rows = groups.flatMap((g) => g.rows);
  if (finalSent) return "decision";
  const blocker = !locked && (blockers ? blockers.find((r) => r.tone !== "wait") || blockers[0] : rows.find((r) => r.blocks));
  const attention = rows.find((r) => SEND_ROWS.includes(r.id) && ["bad", "refused", "warn"].includes(r.tone));
  const look = rows.find((r) => r.group === "patient" && r.tone === "warn");
  return (blocker || attention || look || { id: "bill" }).id;
}
