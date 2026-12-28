import { MessageSquare, Paperclip, Send } from "lucide-react";
import { api } from "../../../api";
import { Drawer } from "../../ui/Overlay";
import { ViewFile } from "../../ui/Common";
import { useReadOnly } from "../../../lib/readOnly";
import { formatDateTime } from "../../../lib/format.js";

const statusOf = (entry) => {
  if (entry.failed) return ["Not sent", "is-bad"];
  if (entry.open) return ["Needs an answer", "is-warn"];
  if (entry.kind === "query" && entry.answeredAt) return ["Answered", "is-ok"];
  if (entry.unread) return ["New", "is-info"];
  return null;
};

function Entry({ entry, caseId, payerName, locked, onAnswer, onOpenMessage }) {
  const status = statusOf(entry);
  const ours = entry.from === "us";
  const empty = !entry.words?.length && !entry.items?.length && !entry.files?.length;
  return (
    <li className={`cn-note cm-entry${ours ? " is-ours" : ""}${entry.open ? " is-open" : ""}`}>
      <div className="cn-note-head">
        <strong className="cm-who">{ours ? "You" : payerName || "Payer"}</strong>
        <span className="cn-chip">{entry.kind === "query" ? `${entry.step} query` : entry.kind === "answer" ? `${entry.step} answer` : entry.step}</span>
        {status && <span className={`cv-chip ${status[1]}`}>{status[0]}</span>}
        <span className="cn-note-meta">{entry.at ? formatDateTime(entry.at) : ""}</span>
      </div>
      {(entry.words || []).map((text, i) => (
        <p key={i} className="cn-note-body">{text}</p>
      ))}
      {entry.items?.length > 0 && (
        <dl className="cm-items">
          {entry.items.map((item, i) => (
            <div key={`${item.code}-${i}`}>
              <dt>{item.name || item.code}</dt>
              <dd>{item.remark}</dd>
            </div>
          ))}
        </dl>
      )}
      {entry.files?.length > 0 && (
        <ul className="cm-files" aria-label="Files">
          {entry.files.map((file, i) => (
            <li key={`${file.name}-${i}`}>
              <Paperclip size={12} aria-hidden="true" /> <span>{file.name}</span>
              <ViewFile
                name={file.name}
                file={file.held}
                load={file.sequence ? () => api.getCaseFile(caseId, { stage: entry.stage, sequence: file.sequence, correlation_id: entry.correlationId }) : undefined}
              />
            </li>
          ))}
        </ul>
      )}
      {empty && <p className="cn-note-body cv-card-meta">{ours ? "Sent without a remark." : "The payer gave no text."}</p>}
      {entry.action && !locked && (
        <button type="button" className="cv-btn is-primary cm-answer" onClick={() => onAnswer(entry.action)}>
          <Send size={14} aria-hidden="true" /> Answer the query
        </button>
      )}
      {entry.messageId && (
        <div className="cn-note-actions">
          <button type="button" className="cn-action" onClick={() => onOpenMessage(entry.messageId)}>
            {entry.open && !locked ? "Answer the message" : "Open message"}
          </button>
        </div>
      )}
    </li>
  );
}

export default function CaseMessagesDrawer({ open, onClose, conversation = [], caseId, payerName, locked = false, loadErrors = [], onAnswer, onOpenMessage }) {
  const readOnly = useReadOnly();
  const waiting = conversation.filter((entry) => entry.open).length;
  const subtitle = waiting ? `${waiting} waiting for your answer · ${conversation.length} in all` : "Payer queries, messages and your answers. Newest first.";
  return (
    <Drawer open={open} onClose={onClose} title="Messages" subtitle={subtitle} width={640}>
      {loadErrors.filter(Boolean).map((text) => (
        <div key={text} className="cv-notice is-bad cn-error" role="alert">
          <div className="cv-notice-body">{text}</div>
        </div>
      ))}
      {conversation.length === 0 ? (
        <div className="cn-empty">
          <MessageSquare size={18} aria-hidden="true" />
          <span>No messages on this case yet.</span>
        </div>
      ) : (
        <ul className="cn-list">
          {conversation.map((entry) => (
            <Entry key={entry.id} entry={entry} caseId={caseId} payerName={payerName} locked={locked || readOnly} onAnswer={onAnswer} onOpenMessage={onOpenMessage} />
          ))}
        </ul>
      )}
    </Drawer>
  );
}
