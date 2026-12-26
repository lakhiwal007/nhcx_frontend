import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readFileAsAttachment } from "../../lib/files";
import { api } from "../../api";

const up = (v) => String(v || "").trim().toUpperCase();
const isAttached = (d) => !!(d?.url || d?.attachment);

const keyOf = (d) => (d.record_id ? `HR-${d.record_id}` : up(d.code));
const NO_RECORD = "The hospital system did not return this record.";

const merge = (seed, stored) => {
  const base = seed || [];
  if (!stored?.length) return base;
  const byCode = new Map(stored.filter((d) => d.code).map((d) => [keyOf(d), d]));
  const merged = base.map((d) => {
    const kept = d.code ? byCode.get(keyOf(d)) : null;
    return kept && isAttached(kept) ? { ...d, ...kept } : d;
  });
  const listed = new Set(merged.map(keyOf));
  const extra = stored.filter((d) => (d.custom || (isAttached(d) && !d.record_id)) && !listed.has(keyOf(d)));
  return [...merged, ...extra];
};

const EMPTY = [];
const documentsFor = (base, stored) => (base === EMPTY ? stored || EMPTY : merge(base, stored));

const sessionOf = (code) => {
  const match = /^SESSION-(\d+)$/i.exec(String(code || "").trim());
  return match ? Number(match[1]) : undefined;
};

const saved = (file) => {
  const a = file.attachment || {};
  const session = sessionOf(file.code);
  return { code: file.code, category: file.category || null, name: file.name || a.title, custom: !!file.custom, optional: !!file.custom, carried: !!file.carried, attachment: a, url: a.data ? `data:${a.contentType || "application/pdf"};base64,${a.data}` : undefined, ...(session ? { session } : {}) };
};

const withSaved = (docs, files) => {
  let out = docs;
  files.forEach((file) => {
    const doc = saved(file);
    const idx = out.findIndex((d) => !d.record_id && up(d.code) === up(doc.code));
    if (idx < 0) out = [...out, doc];
    else if (!isAttached(out[idx])) out = out.map((d, i) => (i === idx ? { ...d, ...doc, name: d.name || doc.name, optional: d.optional } : d));
  });
  return out;
};

const printOf = (d) => `${d.attachment?.title || ""}|${(d.attachment?.data || d.url || "").length}|${(d.attachment?.data || d.url || "").slice(-32)}`;

const persistable = (docs) => new Map(docs.filter((d) => !d.record_id && d.code && isAttached(d)).map((d) => [d.code, d]));

const toBody = (stage, d) => {
  const data = d.attachment?.data || /^data:.*?;base64,(.*)$/.exec(d.url || "")?.[1];
  if (!data) return null;
  const contentType = d.attachment?.contentType || d.content_type || /^data:(.*?);/.exec(d.url || "")?.[1] || "application/pdf";
  return { stage, code: d.code, category: d.category || undefined, name: d.name || undefined, custom: !!d.custom, attachment: { title: d.attachment?.title || d.title || d.name || d.code, contentType, data } };
};

export function useCaseDocuments(ctx, { key, seed, records, fetchRecord, maxBytes, persist } = {}) {
  const base = useMemo(() => (records?.length ? [...(seed || EMPTY), ...records.map((r) => ({ ...r, optional: true }))] : seed || EMPTY), [seed, records]);
  const stored = ctx?.draftFiles?.[key];
  const [state, setState] = useState(() => ({ seed: base, documents: documentsFor(base, stored) }));
  const [error, setError] = useState(null);
  const counter = useRef(0);

  if (state.seed !== base && base !== EMPTY) setState({ seed: base, documents: merge(base, stored) });

  const documents = state.documents;
  const setDocuments = useCallback((updater) => {
    setState((prev) => ({ ...prev, documents: typeof updater === "function" ? updater(prev.documents) : updater }));
  }, []);

  const persistCase = persist?.caseId;
  const persistStage = persist?.stage || "preauth";
  const synced = useRef(null);
  const [loaded, setLoaded] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const loadKey = persistCase ? `${persistCase}:${persistStage}` : null;

  useEffect(() => {
    if (!loadKey) return undefined;
    let live = true;
    synced.current = null;
    api
      .getDraftFiles(persistCase, persistStage)
      .then((res) => {
        if (!live) return;
        const files = res?.files || [];
        synced.current = new Map(files.map((f) => [f.code, printOf(saved(f))]));
        setDocuments((docs) => withSaved(docs, files));
        setLoaded({ key: loadKey, files });
      })
      .catch((err) => {
        if (err) err.handled = true;
        if (live) setLoaded({ key: loadKey, files: [] });
      });
    return () => {
      live = false;
    };
  }, [loadKey, persistCase, persistStage, setDocuments]);

  if (loaded && loadKey === loaded.key && state.seed === base && loaded.applied !== base) {
    setLoaded({ ...loaded, applied: base });
    if (loaded.files.length) setState((prev) => ({ ...prev, documents: withSaved(prev.documents, loaded.files) }));
  }

  useEffect(() => {
    if (!loadKey || !synced.current || loaded?.key !== loadKey) return;
    const now = persistable(documents);
    const before = synced.current;
    const next = new Map(before);
    now.forEach((d, code) => {
      const print = printOf(d);
      if (before.get(code) === print) return;
      const body = toBody(persistStage, d);
      if (!body) return;
      next.set(code, print);
      api.saveDraftFile(persistCase, body).then(
        () => setSaveError(null),
        (err) => {
          if (err) err.handled = true;
          next.delete(code);
          setSaveError(err?.message || "The file was not saved. Attach it again.");
        },
      );
    });
    synced.current = next;
  }, [documents, loadKey, loaded, persistCase, persistStage]);

  const setDraftFiles = ctx?.setDraftFiles;
  useEffect(() => {
    if (key && setDraftFiles) setDraftFiles(key, documents);
  }, [key, documents, setDraftFiles]);

  const attach = useCallback(
    (index, uploaded) => {
      setDocuments((docs) => docs.map((d, i) => (i === index ? { ...d, ...uploaded } : d)));
    },
    [setDocuments],
  );

  const attachRecord = useCallback(
    async (index) => {
      const recordId = documents[index]?.record_id;
      if (!recordId || !fetchRecord) return;
      const patch = (changes) => setDocuments((docs) => docs.map((d) => (d.record_id === recordId ? { ...d, ...changes } : d)));
      patch({ fetching: true, error: null });
      try {
        const row = await fetchRecord(recordId);
        const data = row?.attachment?.data;
        if (data) patch({ fetching: false, attachment: row.attachment, url: `data:${row.attachment.contentType};base64,${data}` });
        else patch({ fetching: false, error: row?.error || NO_RECORD });
      } catch (err) {
        if (err) err.handled = true;
        patch({ fetching: false, error: err?.message || NO_RECORD });
      }
    },
    [documents, fetchRecord, setDocuments],
  );

  const detachRecord = useCallback(
    (index) => setDocuments((docs) => docs.map((d, i) => (i === index ? { ...d, attachment: undefined, url: undefined, error: null } : d))),
    [setDocuments],
  );

  const attachAsk = useCallback(
    (row, uploaded) => {
      setDocuments((docs) => {
        const idx = docs.findIndex((d) => !d.record_id && up(d.code) === up(row.code));
        const entry = { code: row.code, category: row.category || null, name: row.display || row.name, optional: false, ...uploaded };
        return idx >= 0 ? docs.map((d, i) => (i === idx ? { ...d, ...entry } : d)) : [...docs, entry];
      });
    },
    [setDocuments],
  );

  const addRow = useCallback(
    (fields) => {
      counter.current += 1;
      const code = `CUSTOM-${Date.now()}-${counter.current}`;
      setDocuments((docs) => [...docs, { code, name: "", category: "attachment", optional: true, custom: true, ...fields }]);
      return code;
    },
    [setDocuments],
  );

  const addCustom = useCallback(() => addRow(), [addRow]);

  const removeByCode = useCallback(
    (code) => {
      setDocuments((docs) => docs.filter((d) => d.code !== code));
      if (!loadKey || !code) return;
      synced.current?.delete(code);
      setLoaded((prev) => (prev ? { ...prev, files: prev.files.filter((f) => f.code !== code) } : prev));
      api.removeDraftFile(persistCase, { stage: persistStage, code }).catch((err) => {
        if (err) err.handled = true;
      });
    },
    [loadKey, persistCase, persistStage, setDocuments],
  );

  const attachDropped = useCallback(
    async (file) => {
      try {
        const uploaded = await readFileAsAttachment(file, maxBytes ? { maxBytes } : {});
        const code = addRow({ name: file.name, ...uploaded });
        return () => removeByCode(code);
      } catch {
        return null;
      }
    },
    [maxBytes, addRow, removeByCode],
  );

  const rename = useCallback((index, name) => setDocuments((docs) => docs.map((d, i) => (i === index ? { ...d, name } : d))), [setDocuments]);

  const remove = useCallback(
    (index) => {
      const doc = documents[index];
      if (doc?.code) removeByCode(doc.code);
      else setDocuments((docs) => docs.filter((_, i) => i !== index));
    },
    [documents, removeByCode, setDocuments],
  );

  const partition = useCallback(
    (askCodes = []) => {
      const codes = new Set(askCodes.map(up));
      return {
        askDocs: documents.filter((d) => codes.has(up(d.code))),
        otherDocs: documents.filter((d) => !codes.has(up(d.code))),
      };
    },
    [documents],
  );

  const attached = useMemo(() => documents.filter(isAttached), [documents]);
  const missingRequired = useMemo(() => documents.filter((d) => !d.optional && !isAttached(d)), [documents]);

  return {
    documents,
    saveError,
    attach,
    attachDropped,
    attachAsk,
    attachRecord,
    detachRecord,
    addCustom,
    rename,
    remove,
    partition,
    attached,
    attachedCount: attached.length,
    missingRequired,
    error,
    clearError: () => setError(null),
  };
}
