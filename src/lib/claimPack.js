import { api } from "../api";
import { lookup } from "../components/ui/PayerName.jsx";
import { formatCaseRef, formatDate, formatDateTime, humanize } from "./format.js";
import { bundleResources, bundleValues, resourceValues, withoutData } from "./fhirValues.js";

const PAGE = [595, 842];
const MARGIN = 48;
const SIZE = 10;
const LINE = 14;
const SMALL = 8;
const SMALL_LINE = 10.5;

const BUNDLE_TYPES = {
  eligibility: "coverage_eligibility",
  coverage_eligibility: "coverage_eligibility",
  insurance_plan: "insurance_plan",
  preauth: "preauth",
  claim: "claim",
  reprocess: "reprocess",
  communication: "communication",
  payment: "payment",
  preauth_cancellation: "preauth_cancellation",
  preauth_release: "preauth_release",
  preauth_nullification: "preauth_nullification",
  claim_search: "claim_search",
};

const plain = (value) =>
  String(value ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\n]/g, "");

const rupees = (v) => (v == null || v === "" ? "-" : `Rs. ${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

function writer(pdf, fonts) {
  const width = PAGE[0] - MARGIN * 2;
  let page = null;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage(PAGE);
    y = PAGE[1] - MARGIN;
    return pdf.getPageCount();
  };
  const ensure = (needed) => {
    if (!page || y - needed < MARGIN) newPage();
  };

  const wrap = (text, f, size, room = width) => {
    const lines = [];
    const fit = (word) => {
      const parts = [];
      let chunk = "";
      for (const ch of word) {
        if (f.widthOfTextAtSize(chunk + ch, size) > room && chunk) {
          parts.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      return [...parts, chunk];
    };
    plain(text)
      .split("\n")
      .forEach((para) => {
        let line = "";
        para.split(" ").forEach((raw) => {
          fit(raw).forEach((word, i, all) => {
            const next = line ? `${line} ${word}` : word;
            if (f.widthOfTextAtSize(next, size) > room && line) {
              lines.push(line);
              line = word;
            } else line = next;
            if (i < all.length - 1) {
              lines.push(line);
              line = "";
            }
          });
        });
        lines.push(line);
      });
    return lines;
  };

  const draw = (lines, { font, size, step, x = MARGIN }) =>
    lines.forEach((line) => {
      ensure(step);
      page.drawText(line, { x, y, size, font });
      y -= step;
    });

  return {
    newPage,
    heading(text) {
      ensure(LINE * 3);
      y -= LINE * 0.6;
      page.drawText(plain(text), { x: MARGIN, y, size: 15, font: fonts.bold });
      y -= LINE * 1.5;
    },
    sub(text) {
      ensure(LINE * 2.5);
      y -= LINE * 0.4;
      draw(wrap(text, fonts.bold, 11.5), { font: fonts.bold, size: 11.5, step: LINE + 1 });
      y -= 2;
    },
    text(text, { strong = false } = {}) {
      const f = strong ? fonts.bold : fonts.regular;
      draw(wrap(text, f, SIZE), { font: f, size: SIZE, step: LINE });
    },
    row(label, value) {
      if (value == null || value === "") return;
      const lines = wrap(value, fonts.regular, SIZE, width - 170);
      ensure(LINE);
      page.drawText(plain(label), { x: MARGIN, y, size: SIZE, font: fonts.bold });
      lines.forEach((line, i) => {
        if (i > 0) ensure(LINE);
        page.drawText(line, { x: MARGIN + 170, y, size: SIZE, font: fonts.regular });
        y -= LINE;
      });
    },
    small(text, { strong = false } = {}) {
      const f = strong ? fonts.bold : fonts.regular;
      draw(wrap(text, f, SMALL), { font: f, size: SMALL, step: SMALL_LINE });
    },
    pair(label, value) {
      draw(wrap(`${label}: ${value}`, fonts.regular, SMALL, width - 10), { font: fonts.regular, size: SMALL, step: SMALL_LINE, x: MARGIN + 10 });
    },
    mono(text) {
      const step = fonts.mono.widthOfTextAtSize(" ", 6.5);
      String(text)
        .split("\n")
        .forEach((source) => {
          const indent = Math.min(source.length - source.trimStart().length, 40);
          const x = MARGIN + indent * step * 2;
          draw(wrap(source.trimStart(), fonts.mono, 6.5, width - (x - MARGIN)), { font: fonts.mono, size: 6.5, step: 8, x });
        });
    },
    gap(n = 0.5) {
      y -= LINE * n;
    },
  };
}

async function appendFile(pdf, file, PDFDocument) {
  const data = file?.data;
  if (!data) return false;
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const type = String(file.content_type || file.contentType || "").toLowerCase();
  if (type.includes("pdf")) {
    const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = await pdf.copyPages(source, source.getPageIndices());
    pages.forEach((page) => pdf.addPage(page));
    return true;
  }
  if (type.includes("png") || type.includes("jpeg") || type.includes("jpg")) {
    const image = type.includes("png") ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const scale = Math.min((PAGE[0] - MARGIN * 2) / image.width, (PAGE[1] - MARGIN * 2) / image.height, 1);
    const page = pdf.addPage(PAGE);
    page.drawImage(image, { x: MARGIN, y: PAGE[1] - MARGIN - image.height * scale, width: image.width * scale, height: image.height * scale });
    return true;
  }
  return false;
}

async function sentFiles(caseId) {
  const out = [];
  for (const stage of ["preauth", "claim"]) {
    const list = await api.getCaseFiles(caseId, stage).catch(() => null);
    for (const file of list?.files || []) {
      const full = await api.getCaseFile(caseId, { stage, sequence: file.sequence }).catch(() => null);
      out.push({ stage, title: file.title || full?.title || "Document", file: full });
    }
  }
  return out;
}

function sendsOf(events) {
  const seen = new Set();
  return events
    .filter((e) => e.direction === "outbound" && e.correlation_id)
    .filter((e) => {
      const key = `${e.workflow}|${e.correlation_id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

async function exchanges(caseId, sends) {
  const out = [];
  for (const send of sends) {
    const type = BUNDLE_TYPES[send.workflow];
    const res = type ? await api.getCaseBundle(caseId, type, { correlation_id: send.correlation_id }).catch(() => null) : null;
    out.push({ send, outbound: res?.outbound?.bundle || null, inbound: res?.inbound?.bundle || null });
  }
  return out;
}

const actor = (e) => (e.actor?.kind === "payer" || e.direction === "inbound" ? "Payer" : e.actor?.kind === "hospital" || e.direction === "outbound" ? "Hospital" : "");

function summarySection(w, { caseId, record, patient, facilityName, payerName, ledger }) {
  const preauth = record?.preauth || {};
  const claim = record?.claim || {};
  const stay = record?.stay || {};
  w.heading(`Claim pack: ${formatCaseRef(caseId)}`);
  w.text(`Prepared ${formatDateTime(new Date())}${facilityName ? ` at ${facilityName}` : ""}.`);
  w.gap();
  w.sub("Summary");
  w.row("Patient", patient?.name || patient?.child_name);
  w.row("Payer", payerName);
  w.row("Policy", record?.policy_number);
  w.row("Member id", record?.beneficiary_member_id);
  w.row("Case status", record?.status && humanize(String(record.status).toLowerCase()));
  if (stay.visited_at) w.row("OPD visit", formatDate(stay.visited_at));
  w.row("Admission", [stay.admission_no, stay.admitted_at && formatDate(stay.admitted_at)].filter(Boolean).join(" - "));
  w.row("Discharge", [stay.discharged_at && formatDate(stay.discharged_at), stay.discharge_how].filter(Boolean).join(" - "));
  const givenUp = !preauth.decision && (preauth.errors || []).some((e) => e?.code === "NO_ANSWER");
  w.row("Pre-auth", [givenUp ? "Given up, no answer from the payer" : humanize(String(preauth.decision || record?.legs?.preauth || "not sent").toLowerCase()), preauth.preauth_ref].filter(Boolean).join(" - "));
  w.row("Claim", humanize(String(claim.decision || record?.legs?.claim || "not sent").toLowerCase()));
  w.gap();
  w.sub("Money");
  w.row("Billed", rupees(ledger.billed?.value));
  w.row("Approved to bill", rupees(ledger.authorized_ceiling?.value));
  w.row("Claim approved", rupees(ledger.approved?.value));
  w.row("Paid (gross)", rupees(ledger.settlement?.gross ?? ledger.settlement?.value));
  w.row("Paid (net)", rupees(ledger.settlement?.net));
}

function timelineSection(w, events) {
  w.heading("Timeline");
  if (!events.length) w.text("No events recorded.");
  events.forEach((e) => {
    const who = actor(e);
    w.small(`${formatDateTime(e.ts)}${who ? `  ${who}` : ""}  ${e.title || humanize(e.type || "")}`, { strong: true });
    if (e.summary) w.small(e.summary);
    if (e.error?.message) w.small(`Error${e.error.code ? ` ${e.error.code}` : ""}: ${e.error.message}`);
    w.gap(0.25);
  });
}

function sendsSection(w, list) {
  w.heading("Sent to the payer");
  w.text("Every value in every request we sent, in order. Files are listed by size and attached under Documents.");
  if (!list.length) w.text("Nothing was sent to the payer.");
  list.forEach(({ send, outbound }, i) => {
    w.sub(`${i + 1}. ${send.title || humanize(send.workflow)}`);
    w.pair("Sent", formatDateTime(send.ts));
    w.pair("Correlation id", send.correlation_id);
    if (send.nhcx_workflow_id) w.pair("Workflow id", send.nhcx_workflow_id);
    w.pair("Outcome", send.status === "failed" ? `Not accepted${send.error?.message ? `: ${send.error.message}` : ""}` : "Delivered");
    if (!outbound) {
      w.small("The request body was not kept for this send.");
      return;
    }
    bundleValues(outbound).forEach((group) => {
      w.small(group.title, { strong: true });
      group.rows.forEach(([label, value]) => w.pair(label, value));
    });
  });
}

const ANSWER_TYPES = ["ClaimResponse", "CoverageEligibilityResponse", "PaymentNotice", "PaymentReconciliation", "Communication", "CommunicationRequest", "Task"];

function answersSection(w, events, list) {
  w.heading("Payer answers");
  const answers = events.filter((e) => e.direction === "inbound");
  if (!answers.length) w.text("No answers from the payer yet.");
  answers.forEach((e) => {
    w.sub(`${formatDateTime(e.ts)}  ${e.title || humanize(e.type || "")}`);
    if (e.summary) w.small(e.summary);
    if (e.decision?.raw_outcome) w.pair("Outcome", e.decision.raw_outcome);
    (e.decision?.reason_codes || []).forEach((c) => w.pair("Reason code", c));
    const match = list.find((x) => x.inbound && x.send.correlation_id === e.correlation_id);
    bundleResources(match?.inbound)
      .filter((r) => ANSWER_TYPES.includes(r.resourceType))
      .forEach((r) =>
        resourceValues(r)
          .rows.filter(([label]) => /item|adjudication|disposition|outcome|note|total|payment|reason|error|amount|payload|status/i.test(label))
          .forEach(([label, value]) => w.pair(label, value)),
      );
  });
}

function fhirSection(w, list) {
  w.heading("Appendix: FHIR");
  w.text("Each request as sent, then the payer's answer as received. File contents are left out and attached under Documents.");
  list.forEach(({ send, outbound, inbound }, i) => {
    w.sub(`${i + 1}. ${send.title || humanize(send.workflow)} - ${formatDateTime(send.ts)}`);
    w.small("Sent", { strong: true });
    if (outbound) w.mono(JSON.stringify(withoutData(outbound), null, 1));
    else w.small("Not kept.");
    w.small("Payer's answer", { strong: true });
    if (inbound) w.mono(JSON.stringify(withoutData(inbound), null, 1));
    else w.small("No answer bundle.");
  });
}

export async function buildClaimPack({ caseId, record, patient, facilityName, includeFhir = false }) {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const [timeline, files] = await Promise.all([api.getCaseTimeline(caseId, { limit: 500 }).catch(() => null), sentFiles(caseId)]);
  const events = [...(timeline?.events || [])].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const list = await exchanges(caseId, sendsOf(events));

  const pdf = await PDFDocument.create();
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
  const w = writer(pdf, fonts);
  const payerName = record?.payer_name || (record?.payer_id && (await lookup(record.payer_id))) || record?.payer_id;
  const starts = [];
  const section = (title, fn) => {
    starts.push([title, w.newPage()]);
    fn();
  };

  w.newPage();
  summarySection(w, { caseId, record, patient, facilityName, payerName, ledger: timeline?.money_ledger || {} });
  const outlineIndex = w.newPage() - 1;

  section("Timeline", () => timelineSection(w, events));
  section("Sent to the payer", () => sendsSection(w, list));
  section("Payer answers", () => answersSection(w, events, list));
  section("Documents", () => {
    w.heading("Documents sent to the payer");
    if (!files.length) w.text("No documents were sent with this case.");
    files.forEach((f) => w.text(`${f.stage === "claim" ? "Claim" : "Pre-auth"}: ${f.title}`));
  });

  const skipped = [];
  for (const f of files) {
    const added = await appendFile(pdf, f.file, PDFDocument).catch(() => false);
    if (!added) skipped.push(f.title);
  }
  if (skipped.length) {
    w.newPage();
    w.heading("Not included");
    w.text(`Skipped, open from the case: ${skipped.join(", ")}.`);
  }
  if (includeFhir) section("Appendix: FHIR", () => fhirSection(w, list));

  const outline = pdf.getPage(outlineIndex);
  let y = PAGE[1] - MARGIN;
  outline.drawText("Outline", { x: MARGIN, y, size: 15, font: fonts.bold });
  y -= LINE * 2;
  [["Summary", 1], ...starts].forEach(([title, pageNo]) => {
    outline.drawText(plain(title), { x: MARGIN, y, size: SIZE + 1, font: fonts.regular });
    const num = String(pageNo);
    outline.drawText(num, { x: PAGE[0] - MARGIN - fonts.regular.widthOfTextAtSize(num, SIZE + 1), y, size: SIZE + 1, font: fonts.regular });
    y -= LINE + 4;
  });
  y -= LINE;
  outline.drawText(plain(`${list.length} requests sent, ${files.length} documents${includeFhir ? ", FHIR included" : ""}.`), { x: MARGIN, y, size: SIZE, font: fonts.regular });

  const total = pdf.getPageCount();
  pdf.getPages().forEach((p, i) => {
    p.drawText(plain(`${formatCaseRef(caseId)}  -  page ${i + 1} of ${total}`), { x: MARGIN, y: MARGIN / 2, size: 7, font: fonts.regular });
  });

  const bytes = await pdf.save();
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `claim-pack-${formatCaseRef(caseId)}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { files: files.length, skipped: skipped.length, sends: list.length };
}
