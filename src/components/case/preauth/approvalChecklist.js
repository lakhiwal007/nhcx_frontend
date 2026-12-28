import { decisionRows, firstItem, groupRows, SUBJECTS } from "../step/checklistShared";
import { asPayer } from "../step/progress";
import { asRecord } from "../step/useCasePane";

const GROUPS = SUBJECTS;

function enquiryRow(f) {
  if (!f.enquiry) return null;
  const row = { id: "enquiry", group: "payer", name: "Status enquiry" };
  if (f.enquiry === "failed") return { ...row, tone: "bad", fact: "Refused" };
  return f.enquiry === "answered" ? { ...row, tone: "ok", fact: "Answered" } : { ...row, tone: "wait", fact: "Waiting" };
}

export function buildApprovalChecklist(f) {
  const rows = [
    f.details && { id: "details", group: "treatment", name: "Approval details", tone: "idle", ref: true },
    ...decisionRows(f, "payer"),
    !f.details && f.clinical > 0 && { id: "clinical", group: "treatment", name: "Clinical basis", tone: "idle", ref: true, fact: `${f.clinical} ${f.clinical === 1 ? "item" : "items"}` },
    asPayer(enquiryRow(f)),
    f.errors > 0 && { id: "errors", group: "payer", name: "Errors from the payer", payer: true, tone: "bad", fact: String(f.errors) },
    f.complete && { id: "response", group: "payer", name: "Payer response", tone: "idle", ref: true, fact: "As received" },
  ];
  return groupRows(GROUPS, f.over ? rows.map((r) => r && asRecord(r)) : rows);
}

export function firstApprovalItem(groups, readNotes) {
  return firstItem(groups, ["details", readNotes ? "notes" : null, "errors"]) ?? groups[0]?.rows[0]?.id;
}
