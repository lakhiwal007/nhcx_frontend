import { useId, useRef, useState } from "react";
import { CheckCircle2, FileText, Trash2 } from "lucide-react";
import { Button, ViewFile } from "../../ui/Common";
import { formatDateTime } from "../../../lib/format";
import { NO_FILES } from "../../../domain/queryResponse";
import { attachmentLimitText, readFileAsAttachment } from "../../../lib/files";


function FileActions({ file, label, onRemove }) {
  return (
    <div className="aq-file-actions">
      <ViewFile file={file} name={label} />
      <button type="button" className="cv-icon-btn doc-remove" aria-label={`Remove ${label}`} onClick={onRemove}>
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function AskedFile({ doc, file, onPick, onRemove }) {
  const inputRef = useRef(null);
  const label = doc.name || doc.code;
  const done = !!(file || doc.sent_at);
  const Icon = done ? CheckCircle2 : FileText;
  return (
    <li className={`aq-file${done ? " is-attached" : ""}`}>
      <Icon size={16} className="aq-file-icon" aria-hidden="true" />
      <div className="aq-file-main">
        <span className="aq-file-name">{label}</span>
        <span className="aq-file-meta">{file ? file.title : doc.sent_at ? `Already sent on ${formatDateTime(doc.sent_at)}` : "The payer's plan asks for this"}</span>
      </div>
      {file ? (
        <FileActions file={file} label={label} onRemove={onRemove} />
      ) : (
        <>
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label={`File for ${label}`}
            onChange={(e) => {
              onPick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button variant="outline" size="small" onClick={() => inputRef.current?.click()}>
            {doc.sent_at ? "Send again" : "Attach"}<span className="sr-only"> {label}</span>
          </Button>
        </>
      )}
    </li>
  );
}

function ExtraFile({ file, onRename, onRemove }) {
  return (
    <li className="aq-file is-attached">
      <CheckCircle2 size={16} className="aq-file-icon" aria-hidden="true" />
      <div className="aq-file-main">
        <input className="cv-ctl aq-file-rename" aria-label="File name the payer sees" value={file.name} onChange={(e) => onRename(e.target.value)} />
      </div>
      <FileActions file={file} label={file.name || file.title} onRemove={onRemove} />
    </li>
  );
}

export default function AnswerFiles({ label = "Files", documents = [], files = NO_FILES, onChange }) {
  const id = useId();
  const [over, setOver] = useState(false);
  const [error, setError] = useState(null);

  const read = async (picked, place) => {
    const chosen = [...(picked || [])].filter(Boolean);
    if (!chosen.length) return;
    const results = await Promise.allSettled(chosen.map((file) => readFileAsAttachment(file)));
    const done = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
    setError(results.filter((r) => r.status === "rejected").map((r) => r.reason.message).join(" ") || null);
    if (done.length) onChange((now = NO_FILES) => place(now, done));
  };

  const addExtra = (picked) => read(picked, (now, done) => ({ ...now, extra: [...now.extra, ...done.map((file) => ({ ...file, name: file.title }))] }));
  const setAsked = (code, file) => onChange((now = NO_FILES) => ({ ...now, byCode: { ...now.byCode, [code]: file } }));
  const changeExtra = (change) => onChange((now = NO_FILES) => ({ ...now, extra: change(now.extra) }));
  const drag = (e, on) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(on);
  };
  const attached = documents.filter((doc) => files.byCode[doc.code]).length;
  const wanted = documents.filter((doc) => files.byCode[doc.code] || !doc.sent_at).length;

  return (
    <div className="aq-field">
      <span className="aq-label">
        {label}
        {wanted > 0 && <span className="aq-label-note">{attached} of {wanted} attached</span>}
      </span>
      {(documents.length > 0 || files.extra.length > 0) && (
        <ul className="aq-files">
          {documents.map((doc) => (
            <AskedFile key={doc.code} doc={doc} file={files.byCode[doc.code]} onPick={(file) => read([file], (now, [done]) => ({ ...now, byCode: { ...now.byCode, [doc.code]: done } }))} onRemove={() => setAsked(doc.code, undefined)} />
          ))}
          {files.extra.map((file, i) => (
            <ExtraFile key={i} file={file} onRename={(name) => changeExtra((rows) => rows.map((row, at) => (at === i ? { ...row, name } : row)))} onRemove={() => changeExtra((rows) => rows.filter((_, at) => at !== i))} />
          ))}
        </ul>
      )}
      <label
        htmlFor={id}
        className={`pf-drop aq-drop${over ? " is-over" : ""}`}
        onDragEnter={(e) => drag(e, true)}
        onDragOver={(e) => drag(e, true)}
        onDragLeave={(e) => drag(e, false)}
        onDrop={(e) => {
          drag(e, false);
          addExtra(e.dataTransfer.files);
        }}
      >
        <strong>{documents.length > 0 || files.extra.length > 0 ? "Drop other files here or browse" : "Drop files here or browse"}</strong>
        <span>Up to {attachmentLimitText()} each</span>
        <input
          id={id}
          className="pf-file-input"
          type="file"
          multiple
          onChange={(e) => {
            addExtra(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {error && <div className="ep-notice is-bad" role="alert">{error}</div>}
    </div>
  );
}
