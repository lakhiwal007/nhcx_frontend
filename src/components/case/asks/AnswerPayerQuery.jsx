import { useId, useState } from "react";
import { Drawer } from "../../ui/Overlay";
import { answerRows, documentFromFile, lineDocuments } from "../../../domain/queryResponse";
import { useSend } from "../../../hooks/util/useSend";
import AnswerFiles from "./AnswerFiles";

const messageText = (comm) =>
  (comm?.payload || [])
    .map((p) => p?.content_string || p?.contentString || p?.text)
    .filter(Boolean)
    .join("\n") || comm?.subject || comm?.headline || "";

const noteText = (note) => (typeof note === "string" ? note : note?.text || note?.display || "");

const GENERAL = "";

export default function AnswerPayerQuery({
  open,
  onClose,
  title = "Answer the payer's question",
  question = {},
  send,
  onSent,
  sendLabel = "Send answer",
  successMessage = "Answer sent to the payer",
  answerLabel = "Your answer",
  children,
}) {
  const ids = useId();
  const [answer, setAnswer] = useState("");
  const [remarks, setRemarks] = useState({});
  const [files, setFiles] = useState({});
  const lines = (question.lines || []).filter((line) => line.code);
  const rowsOf = (line) => answerRows(line.documents || [], files[line.code]);
  const generalFiles = answerRows([], files[GENERAL]);
  const remarkOf = (line) => (remarks[line.code] || "").trim();
  const isAnswered = (line) => !!remarkOf(line) || rowsOf(line).length > 0;
  const changeFiles = (key) => (change) => setFiles((prev) => ({ ...prev, [key]: change(prev[key]) }));

  const payload = () => ({
    answer: answer.trim(),
    docs: [...generalFiles.map((file) => documentFromFile({ ...file, title: file.name?.trim() || file.title })), ...lines.flatMap((line) => lineDocuments(line.code, rowsOf(line)))],
    lines: lines.filter(remarkOf).map((line) => ({ code: line.code, remarks: remarkOf(line) })),
  });
  const { run, busy, error, reset } = useSend(() => send(payload()), {
    success: successMessage,
    onDone: (res) => {
      setAnswer("");
      setRemarks({});
      setFiles({});
      onSent?.(res);
      onClose?.();
    },
  });

  const close = () => {
    reset();
    onClose?.();
  };

  const words = [...new Set([...(question.notes || []).map(noteText), ...(question.communications || []).map(messageText), question.description].map((text) => String(text || "").trim()).filter(Boolean))];
  const requested = (question.requestedDocuments || []).map((doc) => (typeof doc === "string" ? doc : doc.name || doc.display || doc.code)).filter((name) => name && !words.includes(name.trim()));
  const fileCount = generalFiles.length + lines.reduce((sum, line) => sum + rowsOf(line).length, 0);
  const answeredCount = lines.filter(isAnswered).length;
  const progress = [
    lines.length > 0 && `${answeredCount} of ${lines.length} ${lines.length === 1 ? "item" : "items"} answered`,
    fileCount > 0 && `${fileCount} ${fileCount === 1 ? "file" : "files"}`,
  ].filter(Boolean).join(" · ");

  return (
    <Drawer
      open={open}
      onClose={busy ? undefined : close}
      title={title}
      width={720}
      footer={
        <>
          <span className="pf-count" aria-live="polite">{answer.trim() ? progress : `Fill “${answerLabel}” to send`}</span>
          <button type="button" className="cv-btn" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cv-btn is-primary" onClick={run} aria-busy={busy} disabled={busy || !answer.trim()}>
            {busy ? "Sending…" : sendLabel}
          </button>
        </>
      }
    >
      <div className="pf-form">
        <section className="pf-question" aria-labelledby={`${ids}-asked`}>
          <h4 id={`${ids}-asked`} className="pf-label aq-title">The payer asked</h4>
          {words.map((text) => (
            <p key={text} className="aq-said">{text}</p>
          ))}
          {requested.length > 0 && (
            <ul className="aq-wanted">
              {requested.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
          {words.length === 0 && requested.length === 0 && <p className="pf-hint aq-title">The payer sent no text with this. Check the Work Queue task or call the payer.</p>}
        </section>

        <section className="pf-question">
          <label className="pf-label" htmlFor={`${ids}-answer`}>
            {answerLabel} <span className="pf-req">Required</span>
          </label>
          <textarea id={`${ids}-answer`} className="cv-ctl" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <AnswerFiles label={lines.length > 0 ? "Files for the whole request" : "Files"} files={files[GENERAL]} onChange={changeFiles(GENERAL)} />
        </section>

        {lines.length > 0 && <div className="pf-group aq-group">Answer each item</div>}
        {lines.map((line, i) => (
          <section key={line.code} className="pf-question" aria-labelledby={`${ids}-${line.code}-name`}>
            <div className="pf-label">
              <span className="pf-num">{i + 1}</span>
              <span id={`${ids}-${line.code}-name`}>{line.name || line.code}</span>
              {line.name && <span className="cv-mono aq-code">{line.code}</span>}
              {isAnswered(line) && <span className="cv-chip is-ok aq-state">Answered</span>}
            </div>
            {line.asked && <p className="aq-said">{line.asked}</p>}
            <div className="aq-field">
              <label className="aq-label" htmlFor={`${ids}-${line.code}`}>Remark</label>
              <textarea id={`${ids}-${line.code}`} className="cv-ctl" rows={2} value={remarks[line.code] || ""} onChange={(e) => setRemarks((prev) => ({ ...prev, [line.code]: e.target.value }))} />
            </div>
            <AnswerFiles documents={line.documents} files={files[line.code]} onChange={changeFiles(line.code)} />
          </section>
        ))}
        {children}
        {error && <div className="ep-notice is-bad" role="alert">{error}</div>}
      </div>
    </Drawer>
  );
}
