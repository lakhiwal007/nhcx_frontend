import { useId, useState } from "react";
import { ChevronDown, FileText, MessageSquare, Send } from "lucide-react";
import { api } from "../../../api";
import { Drawer } from "../../ui/Overlay";
import { ViewFile } from "../../ui/Common";
import { threadFileCount } from "../../../domain/conversation";
import { useReadOnly } from "../../../lib/readOnly";
import { formatDate, formatDateTime, formatDuration, formatTime, plainName } from "../../../lib/format.js";

const CHIPS = {
  open: ["Needs your answer", "is-warn"],
  waiting: ["Waiting for the payer", "is-info"],
  again: ["Asked again", ""],
  approved: ["Approved", "is-ok"],
  partial: ["Partly approved", "is-ok"],
  rejected: ["Rejected", "is-bad"],
  cancelled: ["Cancelled", ""],
  answered: ["Answered", "is-ok"],
  new: ["New", "is-info"],
};

const OUTCOMES = {
  again: ["asked again", ""],
  approved: ["approved it", "is-ok"],
  partial: ["approved part of it", "is-ok"],
  rejected: ["rejected it", "is-bad"],
  cancelled: ["confirmed the cancellation", ""],
};

const filesText = (count) => `${count} ${count === 1 ? "file" : "files"}`;

const minutesBetween = (from, to) => Math.round((Date.parse(to || "") - Date.parse(from || "")) / 60000);

const timeText = (at, day) => (!at ? "" : formatDate(at) === formatDate(day) ? formatTime(at) : formatDateTime(at));

const laterText = (at, asked) => {
  const minutes = minutesBetween(asked, at);
  const later = minutes > 0 ? `, ${formatDuration(minutes)} later` : "";
  return `${timeText(at, asked)}${later}`;
};

function Files({ files, load }) {
  if (!files?.length) return null;
  return (
    <ul className="cm-files" aria-label="Files">
      {files.map((file, i) => (
        <li key={`${file.sequence || file.name}-${i}`}>
          <ViewFile name={file.name} file={file.held} load={file.sequence && load ? () => load(file.sequence) : undefined} className="cm-file">
            <FileText size={14} aria-hidden="true" />
            <span className="cm-file-name">{file.name}</span>
          </ViewFile>
        </li>
      ))}
    </ul>
  );
}

function Step({ who, when, tone = "", children }) {
  return (
    <li className={`cm-step ${tone}`}>
      <div className="cm-line">
        <strong>{who}</strong>
        {when && <span>{when}</span>}
      </div>
      {children}
    </li>
  );
}

const Said = ({ words }) => (words || []).map((text, i) => <p key={i} className="cm-said">{text}</p>);

function AnswerStep({ answer, asked, caseId }) {
  const load = answer.stage ? (sequence) => api.getCaseFile(caseId, { stage: answer.stage, sequence, correlation_id: answer.correlationId }) : null;
  const empty = !answer.words.length && !answer.packages.length && !answer.files.length;
  return (
    <Step who={answer.failed ? "Your answer was not sent" : "You answered"} when={laterText(answer.at, asked)} tone={answer.failed ? "is-bad" : "is-ours"}>
      {empty ? (
        <p className="cm-said is-none">Sent without a remark.</p>
      ) : (
        <div className="cm-ours">
          {answer.words.length > 0 && <div><Said words={answer.words} /></div>}
          {answer.packages.map((row) => (
            <div key={row.code} className="cm-package">
              <span className="cm-package-name">{row.name ? `${plainName(row.name)} · ` : ""}<span className="cv-mono">{row.code}</span></span>
              {row.remark && <p className="cm-said">{row.remark}</p>}
              <Files files={row.files} load={load} />
            </div>
          ))}
          {answer.files.length > 0 && (
            <div className="cm-package">
              {answer.packages.length > 0 && <span className="cm-package-name">Other files</span>}
              <Files files={answer.files} load={load} />
            </div>
          )}
        </div>
      )}
    </Step>
  );
}

function Thread({ thread, expanded, onToggle, caseId, payer, locked, onAnswer, onOpenMessage }) {
  const id = useId();
  const chip = thread.open && locked ? ["Not answered", ""] : CHIPS[thread.status];
  const count = threadFileCount(thread);
  const outcome = thread.outcome && OUTCOMES[thread.outcome.kind];
  const answered = thread.answers.some((answer) => !answer.failed);
  return (
    <li className={`cm-card${thread.open && !locked ? " is-open" : ""}`}>
      <h3 className="cm-title">
        <button type="button" className="cm-head" aria-expanded={expanded} aria-controls={id} onClick={onToggle}>
          <span className="cm-name">
            {thread.title} <time dateTime={thread.at || undefined}>{thread.at ? formatDate(thread.at) : ""}</time>
          </span>
          {chip && <span className={`cv-chip ${chip[1]}`}>{chip[0]}</span>}
          <ChevronDown size={16} className="cm-chevron" aria-hidden="true" />
          {!expanded && (
            <span className="cm-peek">
              <span>{thread.words[0] || "No text"}</span>
              {count > 0 && <span>{filesText(count)}</span>}
            </span>
          )}
        </button>
      </h3>
      <div id={id} className="cm-body" hidden={!expanded}>
        <ol className="cm-steps">
          <Step who={thread.ours ? "You wrote" : `${payer} ${thread.kind === "query" ? "asked" : "wrote"}`} when={timeText(thread.at, thread.at)} tone={thread.ours ? "is-ours" : ""}>
            {thread.words.length ? <Said words={thread.words} /> : <p className="cm-said is-none">{thread.ours ? "No text." : "The payer gave no text."}</p>}
            <Files files={thread.files} />
          </Step>
          {thread.answers.map((answer) => (
            <AnswerStep key={answer.id} answer={answer} asked={thread.at} caseId={caseId} />
          ))}
          {!answered && thread.sentAt && <Step who="You sent it again" when={laterText(thread.sentAt, thread.at)} tone="is-ours" />}
          {outcome && (
            <Step who={`${payer} ${outcome[0]}`} when={timeText(thread.outcome.at, thread.at)} tone={outcome[1]}>
              <Said words={thread.outcome.words} />
            </Step>
          )}
          {thread.status === "waiting" && <Step who={`Waiting for ${payer}`} />}
        </ol>
        {thread.action && !locked && (
          <button type="button" className="cv-btn is-primary cm-foot" onClick={() => onAnswer(thread.action)}>
            <Send size={14} aria-hidden="true" /> Answer the query
          </button>
        )}
        {thread.messageId && (
          <button type="button" className={`cv-btn cm-foot${thread.open && !locked ? " is-primary" : ""}`} onClick={() => onOpenMessage(thread.messageId)}>
            {thread.open && !locked ? "Answer the message" : "Open message"}
          </button>
        )}
      </div>
    </li>
  );
}

const summaryOf = (threads, locked) => {
  const queries = threads.filter((thread) => thread.kind === "query").length;
  const messages = threads.length - queries;
  const waiting = locked ? [] : threads.filter((thread) => thread.open);
  if (waiting.length) {
    const word = waiting.every((thread) => thread.kind === "query") ? ["query", "queries"] : ["message", "messages"];
    return waiting.length === 1 ? `1 ${word[0]} needs your answer` : `${waiting.length} ${word[1]} need your answer`;
  }
  return [queries && `${queries} payer ${queries === 1 ? "query" : "queries"}`, messages && `${messages} ${messages === 1 ? "message" : "messages"}`].filter(Boolean).join(" · ") || undefined;
};

export default function CaseMessagesDrawer({ open, onClose, conversation = [], caseId, payerName, locked = false, loadErrors = [], onAnswer, onOpenMessage }) {
  const readOnly = useReadOnly();
  const [toggled, setToggled] = useState({});
  const shut = locked || readOnly;
  const isExpanded = (thread, index) => toggled[thread.id] ?? (index === 0 || (thread.open && !shut));
  return (
    <Drawer open={open} onClose={onClose} title="Messages" subtitle={summaryOf(conversation, shut)} width={640}>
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
        <ul className="cm-list">
          {conversation.map((thread, index) => {
            const expanded = isExpanded(thread, index);
            return (
              <Thread key={thread.id} thread={thread} expanded={expanded} onToggle={() => setToggled((prev) => ({ ...prev, [thread.id]: !expanded }))} caseId={caseId} payer={payerName || "The payer"} locked={shut} onAnswer={onAnswer} onOpenMessage={onOpenMessage} />
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}
