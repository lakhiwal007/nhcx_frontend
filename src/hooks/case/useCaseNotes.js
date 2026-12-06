import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../../api";

export function useCaseNotes(cashlessCaseId) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [shownFor, setShownFor] = useState(cashlessCaseId);
  const current = useRef(cashlessCaseId);
  useEffect(() => {
    current.current = cashlessCaseId;
  }, [cashlessCaseId]);

  if (shownFor !== cashlessCaseId) {
    setShownFor(cashlessCaseId);
    setNotes([]);
    setLoaded(false);
    setError(null);
  }

  const refresh = useCallback(async () => {
    if (!cashlessCaseId) return;
    try {
      const res = await api.listCaseNotes(cashlessCaseId);
      if (current.current !== cashlessCaseId) return;
      setNotes(res?.notes || []);
      setError(null);
    } catch (err) {
      if (current.current !== cashlessCaseId) return;
      setError(err.message || "Could not load notes.");
    } finally {
      if (current.current === cashlessCaseId) setLoaded(true);
    }
  }, [cashlessCaseId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { notes, loaded, error, refresh };
}
