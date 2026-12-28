import CopyButton from "../../ui/CopyButton";
import { formatDateTime } from "../../../lib/format.js";

const refused = (call) => call.http_status == null || call.http_status >= 400;
const statusText = (call) => (call.http_status == null ? "No HTTP response" : ["HTTP", call.http_status, call.http_status_text].filter(Boolean).join(" "));
const seconds = (ms) => (ms == null ? null : `${(ms / 1000).toFixed(1)} s`);

export function GatewayCallLines({ calls = [], missing }) {
  if (!calls.length) return missing ? <div className="tl-line cv-card-meta">No call to NHCX was recorded for this request.</div> : null;
  return calls.map((call, i) => (
    <div key={i} className="tl-line tl-call">
      <strong className={refused(call) ? "is-bad" : undefined}>{statusText(call)}</strong>
      {call.duration_ms != null && <span className="cv-card-meta">{seconds(call.duration_ms)}</span>}
      <span className="cv-mono">
        {call.method} {call.url}
      </span>
    </div>
  ));
}

export function GatewayCallDetails({ calls = [] }) {
  return calls.map((call, i) => {
    const rows = [
      ["Sent at", formatDateTime(call.at)],
      ["HTTP status", statusText(call)],
      ["Method", call.method],
      ["URL", call.url],
      ["Time taken", seconds(call.duration_ms)],
      ["NHCX status", call.protocol_status],
      ["Error code", call.error_code],
      ["Error", call.error_message],
      ["API call id", call.api_call_id],
    ].filter(([, value]) => value != null && value !== "");
    return (
      <section key={i} className="tl-call-detail" aria-label={calls.length > 1 ? `NHCX call ${i + 1}` : "NHCX call"}>
        <div className="tl-call-head">{calls.length > 1 ? `NHCX call ${i + 1} of ${calls.length}` : "NHCX call"}</div>
        {rows.map(([label, value]) => (
          <div key={label} className="cv-kv">
            <span>{label}</span>
            <span className="cv-tech-val">
              <span className="cv-mono">{String(value)}</span>
              <CopyButton value={String(value)} iconOnly />
            </span>
          </div>
        ))}
        <div className="cv-card-meta">{call.reply ? "Reply from NHCX" : "NHCX sent no reply text."}</div>
        {call.reply && <pre className="cv-tech-raw cv-mono">{call.reply}</pre>}
      </section>
    );
  });
}
