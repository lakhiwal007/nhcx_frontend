import { plainText } from "../../../lib/format.js";

export default function CheckNotes({ checks }) {
  if (!checks?.length) return null;
  return checks.map((c, i) => (
    <div key={`${c.kind}-${i}`} className={`cv-notice ${c.level === "block" ? "is-bad" : "is-warn"} cv-check-note`} role="status">
      <div className="cv-notice-body">{plainText(c.message)}</div>
    </div>
  ));
}

export function LineNotes({ checks }) {
  if (!checks?.length) return null;
  return checks.map((c, i) => (
    <div key={`${c.kind}-${i}`} className={`cv-line-note is-${c.level}`}>
      {plainText(c.message)}
    </div>
  ));
}
