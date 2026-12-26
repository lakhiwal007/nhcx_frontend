import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Check, RefreshCw } from "lucide-react";
import { Modal } from "./Overlay";
import { api } from "../../api";
import { Button, LoadingBlock } from "./Common";
import { formatDateTime } from "../../lib/format.js";

const TRANSACTION_LABELS = {
  preauth: "Pre-auth",
  preauth_cancellation: "Pre-auth cancellation",
  preauth_release: "Pre-auth release",
  preauth_nullification: "Pre-auth nullification",
  coverage_eligibility: "Coverage eligibility",
  insurance_plan: "Insurance plan",
  claim: "Claim",
  claim_search: "Claim search",
  reprocess: "Reprocess",
  communication: "Communication",
  payment: "Payment",
};

function CopyButton({ value }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      className="ep-action"
      onClick={() => {
        navigator.clipboard?.writeText(JSON.stringify(value, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
    </button>
  );
}

const LONG_TEXT = 600;

function splitAtParts(bundle, parts) {
  const shorten = (value) => (typeof value === "string" && value.length > LONG_TEXT ? `${value.slice(0, 40)}… (${Math.round(value.length / 1024)} KB, use Copy for all of it)` : value);
  const text = JSON.stringify(bundle, (key, value) => (parts.includes(value) ? `@part-${parts.indexOf(value)}@` : shorten(value)), 2);
  return text.split(/"@part-(\d+)@"/).map((piece, i, all) => {
    if (i % 2 === 0) return { text: piece };
    const indent = all[i - 1].split("\n").pop().match(/^ */)[0];
    return { mark: true, text: JSON.stringify(parts[Number(piece)], (key, value) => shorten(value), 2).replace(/\n/g, `\n${indent}`) };
  });
}

function MarkedJson({ bundle, parts }) {
  const first = useRef(null);
  const pieces = useMemo(() => splitAtParts(bundle, parts), [bundle, parts]);
  const firstMark = pieces.findIndex((p) => p.mark);
  useEffect(() => {
    first.current?.scrollIntoView({ block: "start" });
  }, [pieces]);
  return (
    <pre className="fb-json">
      {pieces.map((p, i) => (p.mark ? <mark key={i} className="fb-mark" ref={i === firstMark ? first : undefined}>{p.text}</mark> : p.text))}
    </pre>
  );
}

function BundleSide({ label, emptyText, side, parts }) {
  return (
    <section className="fb-side">
      <header className="fb-head">
        <span className="ep-strong">{label}</span>
        {side?.captured_at && <span className="ep-muted">{formatDateTime(side.captured_at)}</span>}
        <span className="fb-copy">
          <CopyButton value={side?.bundle} />
        </span>
      </header>
      {side?.bundle && parts ? <MarkedJson bundle={side.bundle} parts={parts} /> : side?.bundle ? <pre className="fb-json">{JSON.stringify(side.bundle, null, 2)}</pre> : <p className="ds-empty fb-empty">{emptyText}</p>}
    </section>
  );
}

// Shows exactly what was sent to and received from the payer for one
// transaction — the real bundle captured at dispatch time (outbound) and the
// decrypted callback payload (inbound), not a reconstruction.
export default function FhirBundleModal({ open, onClose, cashlessCaseId, transactionType, correlationId, loaded = null }) {
  const [fetched, setData] = useState(null);
  const [fetching, setLoading] = useState(true);
  const data = loaded ? loaded.data : fetched;
  const loading = !loaded && fetching;
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const res = await api.getCaseBundle(cashlessCaseId, transactionType, correlationId ? { correlation_id: correlationId } : {});
      setData(res);
    } catch (err) {
      setError(err.message || "Could not load the bundle for this transaction.");
    } finally {
      setLoading(false);
    }
  }, [cashlessCaseId, transactionType, correlationId]);

  useEffect(() => { if (open && !loaded) load(); }, [open, load, loaded]);

  return (
    <Modal open={open} onClose={onClose} title={`FHIR bundle · ${TRANSACTION_LABELS[transactionType] || transactionType || ""}`} subtitle={data?.correlation_id ? `Correlation ${data.correlation_id}` : null} width={820}>

      {loading ? (
        <LoadingBlock compact text="Loading bundle…" />
      ) : error ? (
        <div className="fb-state">
          <div className="ep-notice is-bad">{error}</div>
          <div>
            <Button variant="outline" size="small" icon={RefreshCw} onClick={load}>
              Retry
            </Button>
          </div>
        </div>
      ) : !data ? (
        <p className="ds-empty fb-empty">No transaction of this type has been recorded yet.</p>
      ) : (
        <div className="fb-sides">
          <BundleSide label="Sent to payer" emptyText="Not submitted yet." side={data.outbound} parts={loaded?.side === "outbound" ? loaded.parts : null} />
          <BundleSide label="Received from payer" emptyText="No response yet." side={data.inbound} parts={loaded?.side === "inbound" ? loaded.parts : null} />
        </div>
      )}
    </Modal>
  );
}
