import { Drawer } from "../../ui/Overlay";
import { MessagesLedger } from "../../registry/CaseLedger";
import { awaitsAnswer, commTime } from "../../../domain/communications";

const newestFirst = (a, b) => String(commTime(b) || "").localeCompare(String(commTime(a) || ""));

export default function CaseMessagesDrawer({ open, onClose, communications, loadError, onOpenMessage }) {
  const list = [...(communications || [])].sort(newestFirst);
  const waiting = list.filter(awaitsAnswer).length;
  const subtitle = waiting
    ? `${waiting} waiting for an answer · ${list.length} in all`
    : list.length
      ? `${list.length} on this case, from the payer and from you`
      : "From the payer and from you";
  return (
    <Drawer open={open} onClose={onClose} title="Messages" subtitle={subtitle} width={720}>
      {loadError && (
        <div className="cv-notice is-bad" role="alert">
          <div className="cv-notice-body">{loadError}</div>
        </div>
      )}
      <MessagesLedger communications={list} onOpen={(c) => onOpenMessage(c.correlation_id)} empty="No messages on this case yet." />
    </Drawer>
  );
}
