import { useEffect, useMemo, useState } from "react";
import { api } from "../../../api";
import { fhirLine } from "./fhirFields";

const KEY = "nhcx_show_fhir";
export const LATEST_SENT = "latest";

export function useFhirFields(fhir) {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) === "true");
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
  const toggle = () => {
    localStorage.setItem(KEY, String(!on));
    setOn(!on);
  };
  const lineFor = (row) => {
    const id = rowIds && row.id in rowIds ? rowIds[row.id] : sentId;
    const line = fhirLine(row, { type, asked, held: id ? held[id] || { loading: true } : null });
    return line?.parts ? { ...line, onOpen: () => setOpened({ data: held[id].data, side: line.side, parts: line.parts }) } : line;
  };

  return { on, toggle, lineFor: on && fhir ? lineFor : null, opened, close: () => setOpened(null) };
}
