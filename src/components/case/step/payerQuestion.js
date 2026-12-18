import { Send } from "lucide-react";
import { commPreview, commTime, questionSince } from "../../../domain/communications";
import { formatDateTime, formatDuration, formatTime } from "../../../lib/format.js";

const CLIP = 60;

const clip = (text) => (text && text.length > CLIP ? `${text.slice(0, CLIP - 1).trimEnd()}…` : text);

const sameDay = (a, b) => !!a && !!b && new Date(a).toDateString() === new Date(b).toDateString();

const when = (at, sentAt) => (sameDay(at, sentAt) ? formatTime(at) : formatDateTime(at));

const waited = (ms) => formatDuration(Math.max(1, Math.round((ms || 0) / 60000)));

export function questionWhileWaiting({ communications, sentAt, elapsedMs, openMessage }) {
  const { open, answered } = questionSince(communications, sentAt);
  const sent = `Sent ${sentAt ? formatDateTime(sentAt) : "just now"}`;
  if (open) {
    const text = clip(commPreview(open));
    return {
      chip: ["Payer asked a question", "warn"],
      summary: `${sent} · payer asked ${when(commTime(open), sentAt)}${text ? `: "${text}"` : ""}`,
      primary: openMessage ? { label: "Answer", icon: Send, onClick: () => openMessage(open.correlation_id) } : null,
    };
  }
  if (answered) {
    return { chip: null, summary: `${sent} · answered ${when(answered.at, sentAt)} · waiting ${waited(elapsedMs)}`, primary: null };
  }
  return null;
}
