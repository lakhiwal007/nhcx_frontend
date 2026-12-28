import { useId, useState } from "react";
import { Drawer } from "../../ui/Overlay";
import { DocumentChecklist, QueryResponseFields } from "../../ui/Common";
import { documentFromFile, lineDocuments } from "../../../domain/queryResponse";
import { useSend } from "../../../hooks/util/useSend";
import PayerWords from "../step/PayerWords";

const messageText = (comm) =>
  (comm?.payload || [])
    .map((p) => p?.content_string || p?.contentString || p?.text)
    .filter(Boolean)
    .join("\n") || comm?.subject || comm?.headline || "";

const rowIndex = (rows, doc) => rows.findIndex((row) => row === doc || (!!doc.code && row.code === doc.code));

export default function AnswerPayerQuery({
  open,
  onClose,
  title = "Answer the payer's question",
  question = {},
  send,
  onSent,
  sendLabel = "Send answer",
  successMessage = "Answer sent to the payer",
  intro,
  answerLabel = "Your answer",
  children,
}) {
  const ids = useId();
  const [answer, setAnswer] = useState("");
  const [files, setFiles] = useState([]);
  const [lineAnswers, setLineAnswers] = useState({});
  const [lineFiles, setLineFiles] = useState({});
  const lines = (question.lines || []).filter((line) => line.code);
  const rowsFor = (line) => lineFiles[line.code] || (line.documents || []).map((doc) => ({ ...doc, optional: true }));
  const changeRows = (line, change) => setLineFiles((prev) => ({ ...prev, [line.code]: change(prev[line.code] || rowsFor(line)) }));
  const patchRow = (line, index, patch) => changeRows(line, (rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const answeredLines = lines.map((line) => ({ code: line.code, remarks: (lineAnswers[line.code] || "").trim() })).filter((line) => line.remarks);
  const { run, busy, error, reset } = useSend(() => send({ answer: answer.trim(), docs: [...files.map(documentFromFile), ...lines.flatMap((line) => lineDocuments(line.code, lineFiles[line.code]))], lines: answeredLines }), {
    success: successMessage,
    onDone: (res) => {
      setAnswer("");
      setFiles([]);
      setLineAnswers({});
      setLineFiles({});
      onSent?.(res);
      onClose?.();
    },
  });

  const close = () => {
    reset();
    onClose?.();
  };

  const notes = question.notes || [];
  const requested = question.requestedDocuments || [];
  const comms = (question.communications || []).map(messageText).filter(Boolean);
  const description = question.description || null;
  const hasQuestion = notes.length > 0 || requested.length > 0 || comms.length > 0 || !!description;

  return (
    <Drawer
      open={open}
      onClose={busy ? undefined : close}
      title={title}
      width={600}
      footer={
        <div className="cv-drawer-actions">
          <button type="button" className="cv-btn" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cv-btn is-primary" onClick={run} aria-busy={busy} disabled={busy || !answer.trim()}>
            {busy ? "Sending…" : sendLabel}
          </button>
        </div>
      }
    >
      {intro && <p className="cv-drawer-intro">{intro}</p>}
      <section className="cv-ask">
        <h4 className="cv-sub">The payer asked</h4>
        {hasQuestion ? (
          <>
            <PayerWords notes={[...notes, ...comms]} empty="" />
            {description && <p className="cv-ask-text">{description}</p>}
            {requested.length > 0 && (
              <ul className="cv-ask-docs">
                {requested.map((doc, i) => (
                  <li key={i}>{typeof doc === "string" ? doc : doc.name || doc.display || doc.code}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="cv-card-meta">The payer's question did not come with any text. Check the Work Queue task or call the payer desk.</p>
        )}
      </section>
      <QueryResponseFields label={answerLabel} answer={answer} onAnswerChange={setAnswer} documents={files} onDocumentsChange={setFiles} />
      {lines.length > 0 && (
        <section className="cv-ask">
          <h4 className="cv-sub">Answer and files by line</h4>
          {lines.map((line) => (
            <div key={line.code} className="cv-field-stack">
              <label className="cv-field-key" htmlFor={`${ids}-${line.code}`}>
                {line.name || line.code}
              </label>
              {line.asked && <span className="cv-card-meta">The payer said: {line.asked}</span>}
              <textarea
                id={`${ids}-${line.code}`}
                className="cv-ctl cv-textarea cv-ctl-fill"
                rows={2}
                placeholder="Leave blank if there is nothing to say about this line"
                value={lineAnswers[line.code] || ""}
                onChange={(e) => setLineAnswers((prev) => ({ ...prev, [line.code]: e.target.value }))}
              />
              <DocumentChecklist
                documents={rowsFor(line)}
                hideSummary
                addLabel="Add a file for this line"
                onUpload={(doc, uploaded) => patchRow(line, rowIndex(rowsFor(line), doc), uploaded)}
                onAddDocument={() => changeRows(line, (rows) => [...rows, { custom: true, optional: true, name: "" }])}
                onRenameDocument={(i, name) => patchRow(line, i, { name })}
                onRemoveDocument={(i) => changeRows(line, (rows) => rows.filter((_, at) => at !== i))}
                onClearDocument={(i) => patchRow(line, i, { url: undefined, attachment: undefined, content_type: undefined })}
              />
            </div>
          ))}
        </section>
      )}
      {children}
      {error && (
        <div className="cv-notice is-bad cv-drawer-note" role="alert">
          <div className="cv-notice-body">{error}</div>
        </div>
      )}
    </Drawer>
  );
}
