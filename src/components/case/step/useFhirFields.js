import { useEffect, useMemo, useState } from "react";
import { api } from "../../../api";
import { fhirLine } from "./fhirFields";

const KEY = "nhcx_show_fhir";
export const LATEST_SENT = "latest";

export function bundleLoader(caseId) {
  const held = new Map();
  const read = (type, id) => {
    const reply = api.getCaseBundle(caseId, type, { correlation_id: id });
    held.set(id, reply);
    return reply;
  };
  return (type, id, side) => held.get(id)?.then((data) => (data?.[side] ? data : read(type, id))) || read(type, id);
}

export function useShowFhir() {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) === "true");
  const toggle = () => {
    localStorage.setItem(KEY, String(!on));
    setOn(!on);
  };
  return { on, action: { label: on ? "Hide FHIR fields" : "Show FHIR fields", write: false, onClick: toggle } };
}

export function useFhirFields(fhir) {
  const { on, action } = useShowFhir();
  const [held, setHeld] = useState({});
  const [opened, setOpened] = useState(null);
  const { caseId, type, sentId, rowIds, asks, answer } = fhir || {};
  const wanted = on && caseId ? [...new Set([sentId, ...Object.values(rowIds || {})].filter(Boolean))].join(",") : "";

  useEffect(() => {
    if (!wanted) return undefined;
    const stop = new AbortController();
    const keep = (id, value) => !stop.signal.aborted && setHeld((prev) => ({ ...prev, [id]: value }));
    wanted.split(",").forEach((id) =>
      api
        .getCaseBundle(caseId, type, id === LATEST_SENT ? {} : { correlation_id: id }, stop.signal)
        .then((data) => keep(id, { data }))
        .catch(() => keep(id, { error: true })),
    );
    return () => stop.abort();
  }, [wanted, caseId, type, answer]);

  const asked = useMemo(() => (asks || []).filter((a) => a.kind === "document").map((a) => String(a.code)), [asks]);
  const lineFor = (row) => {
    const id = rowIds && row.id in rowIds ? rowIds[row.id] : sentId;
    const line = fhirLine(row, { type, asked, held: id ? held[id] || { loading: true } : null });
    return line?.parts ? { ...line, onOpen: () => setOpened({ data: held[id].data, side: line.side, parts: line.parts }) } : line;
  };

  return { action, lineFor: on && fhir ? lineFor : null, opened, close: () => setOpened(null) };
}
