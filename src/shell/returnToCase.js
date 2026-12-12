import { loadWorkflow } from "../lib/workflowStorage";

const KEY = "nhcx_return_to_case";
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

const currentProvider = () => {
  try {
    return window.localStorage.getItem("nhcx_default_provider_id") || "";
  } catch {
    return "";
  }
};

export function rememberCase({ path, search, state, patientName, stageLabel }) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ path, search, state, patientName, stageLabel, provider: currentProvider(), at: Date.now() }));
  } catch {
    return;
  }
}

export function readReturn(now = Date.now()) {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const entry = raw ? JSON.parse(raw) : null;
    if (!entry?.path?.startsWith("/case/")) return null;
    if (entry.provider !== currentProvider()) return null;
    if (!(now - Number(entry.at) < MAX_AGE_MS)) return null;
    return entry;
  } catch {
    return null;
  }
}

export function clearReturn() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
}

export function returnState(entry) {
  const state = { ...(entry?.state || {}) };
  if (!state.newCase) return state;
  const caseId = new URLSearchParams(entry.search || "").get("case");
  const saved = loadWorkflow(entry.path.split("/")[2]);
  if (caseId || (saved && !saved.cashless_case_id)) delete state.newCase;
  return state;
}

export function touchReturn() {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const entry = raw ? JSON.parse(raw) : null;
    if (entry) window.sessionStorage.setItem(KEY, JSON.stringify({ ...entry, at: Date.now() }));
  } catch {
    return;
  }
}
