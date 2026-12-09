import { api } from "../api";
import { lookup } from "./payerNames";
import { formatCaseRef, formatDate, formatDateTime, humanize } from "./format.js";
import { withoutData } from "./fhirValues.js";
import { formIndex, plainBundle } from "./fhirPlain.js";

const W = 595;
const H = 842;
const M = 44;
const CW = W - M * 2;
const TOP = H - M;
const BOTTOM = M + 18;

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

const ANSWER_TYPES = ["ClaimResponse", "CoverageEligibilityResponse", "PaymentNotice", "PaymentReconciliation", "Communication", "CommunicationRequest", "Task"];

const plain = (value) =>
  String(value ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\t/g, "  ")
    .replace(/[^\x20-\x7E\n\xA0-\xFF]+(?:\s+[^\x20-\x7E\n\xA0-\xFF]+)*/g, "[non-Latin text, see FHIR]");

const rupees = (v) => (v == null || v === "" ? "-" : `Rs. ${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

function palette(rgb) {
  const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  return {
    brand: hex("#047857"),
    brandDark: hex("#065f46"),
    brandLight: hex("#d9f0e6"),
    brandWash: hex("#f0f9f5"),
    ink: hex("#111827"),
    muted: hex("#6b7280"),
    line: hex("#e5e7eb"),
    zebra: hex("#f9fafb"),
    white: hex("#ffffff"),
    ok: hex("#047857"),
    okBg: hex("#d1fae5"),
    warn: hex("#b45309"),
    warnBg: hex("#fef3c7"),
    bad: hex("#b91c1c"),
    badBg: hex("#fee2e2"),
    info: hex("#1d4ed8"),
    infoBg: hex("#dbeafe"),
    code: hex("#1e1e1e"),
    codeHead: hex("#2d2d2d"),
    codeText: hex("#d4d4d4"),
    codeKey: hex("#9cdcfe"),
    codeStr: hex("#ce9178"),
    codeNum: hex("#b5cea8"),
    codeLit: hex("#569cd6"),
  };
}

function toneOf(text) {
  const t = String(text || "").toUpperCase();
  if (/REJECT|REFUS|FAIL|NOT ACCEPTED|ERROR|CANCEL/.test(t)) return "bad";
  if (/QUER|PARTIAL|PENDING|WAIT|ACKNOWLEDG/.test(t)) return "warn";
  if (/APPROV|COMPLETE|PAID|SETTLED|DELIVERED|ACTIVE|ELIGIBLE/.test(t)) return "ok";
  return "info";
}

function makeDoc(pdf, fonts, c) {
  let page = null;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage([W, H]);
    y = TOP;
    return pdf.getPageCount();
  };
  const room = () => y - BOTTOM;
  const ensure = (need) => {
    if (!page || room() < need) newPage();
  };
  const width = (text, font, size) => font.widthOfTextAtSize(plain(text), size);

  const wrap = (text, font, size, max) => {
    const out = [];
    plain(text)
      .split("\n")
      .forEach((para) => {
        let line = "";
        para.split(" ").forEach((raw) => {
          let word = raw;
          while (width(word, font, size) > max && word.length > 1) {
            let cut = word.length - 1;
            while (cut > 1 && width(word.slice(0, cut), font, size) > max) cut -= 1;
            if (line) {
              out.push(line);
              line = "";
            }
            out.push(word.slice(0, cut));
            word = word.slice(cut);
          }
          const next = line ? `${line} ${word}` : word;
          if (width(next, font, size) > max && line) {
            out.push(line);
            line = word;
          } else line = next;
        });
        out.push(line);
      });
    return out;
  };

  const text = (t, x, yy, size, font = fonts.regular, color = c.ink) => page.drawText(plain(t), { x, y: yy, size, font, color });
  const rect = (x, yy, w, h, color, extra = {}) => page.drawRectangle({ x, y: yy, width: w, height: h, color, ...extra });

  const chip = (label, tone, xRight, yy) => {
    const t = plain(label).toUpperCase();
    const size = 7;
    const w = width(t, fonts.bold, size) + 12;
    const fg = c[tone] || c.info;
    const bg = c[`${tone}Bg`] || c.infoBg;
    page.drawRectangle({ x: xRight - w, y: yy - 3, width: w, height: 13, color: bg, borderColor: fg, borderWidth: 0.5 });
    text(t, xRight - w + 6, yy + 0.5, size, fonts.bold, fg);
    return w;
  };

  return {
    newPage,
    gap(n = 8) {
      y -= n;
    },

    cover({ title, caseRef, lines, status }) {
      newPage();
      rect(0, H - 150, W, 150, c.brand);
      rect(0, H - 154, W, 4, c.brandDark);
      text("CLAIM PACK", M, H - 52, 9, fonts.bold, c.brandLight);
      text(caseRef, M, H - 84, 26, fonts.bold, c.white);
      text(title, M, H - 106, 12, fonts.regular, c.white);
      lines.forEach((l, i) => text(l, M, H - 124 - i * 12, 9, fonts.regular, c.brandLight));
      if (status) chip(status, toneOf(status), W - M, H - 84);
      y = H - 184;
    },

    tiles(items) {
      const gap = 10;
      const w = (CW - gap * (items.length - 1)) / items.length;
      ensure(62);
      items.forEach(([label, value], i) => {
        const x = M + i * (w + gap);
        rect(x, y - 54, w, 54, c.brandWash, { borderColor: c.line, borderWidth: 0.8 });
        rect(x, y - 54, 3, 54, c.brand);
        text(label.toUpperCase(), x + 12, y - 18, 7, fonts.bold, c.muted);
        text(value, x + 12, y - 40, 14, fonts.bold, c.ink);
      });
      y -= 70;
    },

    section(title) {
      if (!page || room() < 140) newPage();
      else y -= 14;
      rect(M, y - 8, CW, 24, c.brand);
      text(title, M + 10, y, 12, fonts.bold, c.white);
      y -= 30;
      return pdf.getPageCount();
    },

    reserve(h) {
      const at = { page: pdf.getPageCount() - 1, y };
      y -= h;
      return at;
    },

    heading(title, { chipText = null, meta = null } = {}) {
      ensure(44);
      y -= 6;
      rect(M, y - 4, 3, 16, c.brand);
      const titleLines = wrap(title, fonts.bold, 12, CW - 120);
      titleLines.forEach((l, i) => text(l, M + 10, y - i * 15, 12, fonts.bold, c.ink));
      if (chipText) chip(chipText, toneOf(chipText), W - M, y);
      y -= 15 * titleLines.length;
      if (meta) {
        wrap(meta, fonts.regular, 8, CW - 10).forEach((l) => {
          text(l, M + 10, y, 8, fonts.regular, c.muted);
          y -= 11;
        });
      }
      y -= 4;
    },

    label(title) {
      ensure(30);
      y -= 4;
      text(title.toUpperCase(), M, y, 7.5, fonts.bold, c.brand);
      y -= 4;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: c.brandLight });
      y -= 12;
    },

    para(t, { size = 9.5, color = c.ink, font = fonts.regular } = {}) {
      wrap(t, font, size, CW).forEach((l) => {
        ensure(size + 4);
        text(l, M, y, size, font, color);
        y -= size + 4;
      });
    },

    kv(pairs) {
      const colW = (CW - 16) / 2;
      for (let i = 0; i < pairs.length; i += 2) {
        const cells = pairs.slice(i, i + 2).map(([k, v]) => ({ k: wrap(k, fonts.bold, 7, colW), v: wrap(v, fonts.regular, 9.5, colW) }));
        const h = Math.max(...cells.map((cell) => cell.k.length * 9 + cell.v.length * 12)) + 8;
        ensure(h);
        cells.forEach((cell, j) => {
          const x = M + j * (colW + 16);
          let yy = y;
          cell.k.forEach((l) => {
            text(l.toUpperCase(), x, yy, 7, fonts.bold, c.muted);
            yy -= 9;
          });
          yy -= 2;
          cell.v.forEach((l) => {
            text(l, x, yy, 9.5, fonts.regular, c.ink);
            yy -= 12;
          });
        });
        y -= h;
        page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.4, color: c.line });
        y -= 3;
      }
      y -= 2;
    },

    table({ title, columns, rows, align = [] }) {
      if (title) this.label(title);
      const size = 8;
      const pad = 5;
      const natural = columns.map((col, i) => Math.max(width(col, fonts.bold, 7), ...rows.map((r) => width(r[i] || "", fonts.regular, size))) + pad * 2);
      const minW = columns.map((col) => Math.min(width(col, fonts.bold, 7) + pad * 2, 60));
      let widths = natural.slice();
      const total = widths.reduce((a, b) => a + b, 0);
      if (total > CW) {
        const spare = CW - minW.reduce((a, b) => a + b, 0);
        const extra = natural.map((n, i) => Math.max(0, n - minW[i]));
        const extraSum = extra.reduce((a, b) => a + b, 0) || 1;
        widths = minW.map((m, i) => m + (extra[i] / extraSum) * spare);
      } else widths = widths.map((w) => w * (CW / total));
      const xs = widths.reduce((acc, w, i) => [...acc, (acc[i] ?? M) + w], [M]);

      const header = () => {
        ensure(20);
        rect(M, y - 6, CW, 18, c.brandLight);
        columns.forEach((col, i) => {
          const t = plain(col).toUpperCase();
          const x = align[i] === "r" ? xs[i] + widths[i] - pad - width(t, fonts.bold, 7) : xs[i] + pad;
          text(t, x, y, 7, fonts.bold, c.brandDark);
        });
        y -= 20;
      };
      header();
      rows.forEach((r, ri) => {
        const cells = r.map((v, i) => wrap(v || "", fonts.regular, size, widths[i] - pad * 2));
        const h = Math.max(...cells.map((l) => l.length)) * 11 + 6;
        if (room() < h) {
          newPage();
          header();
        }
        if (ri % 2 === 1) rect(M, y - h + 9, CW, h, c.zebra);
        cells.forEach((lines, i) =>
          lines.forEach((l, li) => {
            const x = align[i] === "r" ? xs[i] + widths[i] - pad - width(l, fonts.regular, size) : xs[i] + pad;
            text(l, x, y - li * 11, size, fonts.regular, c.ink);
          }),
        );
        y -= h;
      });
      page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.6, color: c.line });
      y -= 8;
    },

    event({ time, who, title, summary, error }) {
      const sum = summary ? wrap(summary, fonts.regular, 8.5, CW - 120) : [];
      const err = error ? wrap(error, fonts.regular, 8.5, CW - 120) : [];
      const titleLines = wrap(title, fonts.bold, 9.5, CW - 120);
      const h = titleLines.length * 13 + (sum.length + err.length) * 11 + 10;
      ensure(h);
      const dot = error ? c.bad : who === "Payer" ? c.info : who === "Hospital" ? c.brand : c.muted;
      page.drawLine({ start: { x: M + 104, y: y + 8 }, end: { x: M + 104, y: y - h + 6 }, thickness: 1, color: c.line });
      page.drawCircle({ x: M + 104, y: y + 3, size: 3.5, color: dot });
      wrap(time, fonts.regular, 8, 92).forEach((l, i) => text(l, M, y - i * 10, 8, fonts.regular, c.muted));
      let yy = y;
      titleLines.forEach((l) => {
        text(l, M + 116, yy, 9.5, fonts.bold, c.ink);
        yy -= 13;
      });
      if (who) text(who.toUpperCase(), W - M - width(who.toUpperCase(), fonts.bold, 6.5), y, 6.5, fonts.bold, dot);
      sum.forEach((l) => {
        text(l, M + 116, yy, 8.5, fonts.regular, c.muted);
        yy -= 11;
      });
      err.forEach((l) => {
        text(l, M + 116, yy, 8.5, fonts.regular, c.bad);
        yy -= 11;
      });
      y -= h;
    },

    code(json) {
      const size = 6.8;
      const step = 8.6;
      const cw = fonts.mono.widthOfTextAtSize("M", size);
      const maxChars = Math.floor((CW - 20) / cw);
      const lines = [];
      String(json)
        .split("\n")
        .forEach((src) => {
          const indent = src.length - src.trimStart().length;
          let rest = src;
          let firstPart = true;
          while (rest.length > maxChars) {
            const head = rest.slice(0, maxChars);
            lines.push(head);
            rest = " ".repeat(Math.min(indent + 2, 30)) + rest.slice(maxChars);
            firstPart = false;
          }
          if (rest || firstPart) lines.push(rest);
        });
      const token = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])|(\s+)|([^\s"{}[\],:]+)/g;
      const drawLine = (line, yy) => {
        let x = M + 10;
        let m;
        token.lastIndex = 0;
        while ((m = token.exec(line))) {
          const [all, str, colon, num, lit, punct] = m;
          const color = str ? (colon ? c.codeKey : c.codeStr) : num ? c.codeNum : lit ? c.codeLit : punct ? c.codeText : c.codeText;
          const out = plain(str && colon ? str : all);
          if (out) page.drawText(out, { x, y: yy, size, font: fonts.mono, color });
          x += out.length * cw;
          if (str && colon) {
            const tail = plain(colon);
            page.drawText(tail, { x, y: yy, size, font: fonts.mono, color: c.codeText });
            x += tail.length * cw;
          }
        }
      };
      let i = 0;
      let firstBlock = true;
      while (i < lines.length || firstBlock) {
        ensure(40);
        const head = 16;
        const fit = Math.max(1, Math.floor((room() - head - 10) / step));
        const chunk = lines.slice(i, i + fit);
        const h = head + chunk.length * step + 10;
        rect(M, y - h + 8, CW, h, c.code);
        rect(M, y - head + 8, CW, head, c.codeHead);
        page.drawCircle({ x: M + 9, y: y + 0.5, size: 2.6, color: c.bad });
        page.drawCircle({ x: M + 18, y: y + 0.5, size: 2.6, color: c.warn });
        page.drawCircle({ x: M + 27, y: y + 0.5, size: 2.6, color: c.ok });
        let yy = y - head - 2;
        chunk.forEach((l) => {
          drawLine(l, yy);
          yy -= step;
        });
        y -= h + 6;
        i += chunk.length;
        firstBlock = false;
        if (i < lines.length) newPage();
      }
    },

    attach(f, n) {
      const label = `Document ${n}: ${f.title}`;
      const band = (p) => {
        const { width: pw, height: ph } = p.getSize();
        p.drawRectangle({ x: 0, y: ph - 18, width: pw, height: 18, color: c.brand, opacity: 0.92 });
        p.drawText(plain(label).slice(0, 110), { x: 10, y: ph - 12.5, size: 8, font: fonts.bold, color: c.white });
      };
      if (f.ready.kind === "pdf") {
        f.ready.pages.forEach((p, i) => {
          pdf.addPage(p);
          if (i === 0) band(p);
        });
        page = null;
        return;
      }
      newPage();
      rect(0, H - 36, W, 36, c.brand);
      text(label, M, H - 23, 11, fonts.bold, c.white);
      y = H - 60;
      if (f.ready.kind === "image") {
        const img = f.ready.image;
        const scale = Math.min(CW / img.width, (y - BOTTOM) / img.height);
        page.drawImage(img, { x: M + (CW - img.width * scale) / 2, y: y - img.height * scale, width: img.width * scale, height: img.height * scale });
        page = null;
        return;
      }
      String(f.ready.text)
        .split("\n")
        .forEach((l) => {
          wrap(l || " ", fonts.mono, 8, CW).forEach((w) => {
            ensure(11);
            text(w, M, y, 8, fonts.mono, c.ink);
            y -= 11;
          });
        });
      page = null;
    },

    finish(caseRef) {
      const total = pdf.getPageCount();
      pdf.getPages().forEach((p, i) => {
        p.drawLine({ start: { x: M, y: M - 4 }, end: { x: W - M, y: M - 4 }, thickness: 0.5, color: c.line });
        p.drawText(plain(`${caseRef}  |  Claim pack`), { x: M, y: M - 16, size: 7, font: fonts.regular, color: c.muted });
        const n = `Page ${i + 1} of ${total}`;
        p.drawText(n, { x: W - M - fonts.regular.widthOfTextAtSize(n, 7), y: M - 16, size: 7, font: fonts.regular, color: c.muted });
      });
    },

    outline(spot, entries, note) {
      const p = pdf.getPage(spot.page);
      p.drawText("CONTENTS", { x: M, y: spot.y - 4, size: 7.5, font: fonts.bold, color: c.brand });
      p.drawLine({ start: { x: M, y: spot.y - 8 }, end: { x: W - M, y: spot.y - 8 }, thickness: 0.6, color: c.brandLight });
      let yy = spot.y - 24;
      entries.forEach(([title, num], i) => {
        const t = `${String(i + 1).padStart(2, "0")}   ${plain(title)}`;
        p.drawText(t, { x: M, y: yy, size: 9.5, font: fonts.regular, color: c.ink });
        const n = String(num);
        const nx = W - M - fonts.bold.widthOfTextAtSize(n, 9.5);
        const start = M + fonts.regular.widthOfTextAtSize(t, 9.5) + 8;
        for (let x = start; x < nx - 8; x += 5) p.drawCircle({ x, y: yy + 3, size: 0.6, color: c.muted });
        p.drawText(n, { x: nx, y: yy, size: 9.5, font: fonts.bold, color: c.brand });
        yy -= 16;
      });
      p.drawText(plain(note), { x: M, y: yy - 4, size: 8, font: fonts.regular, color: c.muted });
    },
  };
}

async function prepareFile(pdf, file, PDFDocument) {
  const data = file?.data;
  if (!data) return null;
  const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const type = String(file.content_type || file.contentType || "").toLowerCase();
  if (type.includes("pdf")) {
    const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return { kind: "pdf", pages: await pdf.copyPages(source, source.getPageIndices()) };
  }
  if (type.includes("png")) return { kind: "image", image: await pdf.embedPng(bytes) };
  if (type.includes("jpeg") || type.includes("jpg")) return { kind: "image", image: await pdf.embedJpg(bytes) };
  if (type.startsWith("text/") || type.includes("json") || type.includes("xml")) return { kind: "text", text: new TextDecoder().decode(bytes) };
  return null;
}

async function sentFiles(caseId, pdf, PDFDocument) {
  const out = [];
  for (const stage of ["preauth", "claim"]) {
    const list = await api.getCaseFiles(caseId, stage).catch(() => null);
    for (const file of list?.files || []) {
      const full = await api.getCaseFile(caseId, { stage, sequence: file.sequence }).catch(() => null);
      const ready = await prepareFile(pdf, full, PDFDocument).catch(() => null);
      out.push({ stage, title: file.title || full?.title || "Document", ready });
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

const decisionWord = (e) => e.decision?.derived_decision || (e.status === "failed" ? "Failed" : null);

const resourcesOf = (bundle, type) => (bundle?.entry || []).map((e) => e?.resource).filter((r) => r?.resourceType === type);
const amountOf = (m) => (m?.value == null ? null : Number(m.value));
const itemName = (item) => item?.productOrService?.text || item?.productOrService?.coding?.[0]?.display || item?.productOrService?.coding?.[0]?.code || `Line ${item?.sequence ?? ""}`;
const adjudicated = (adj, code) => amountOf((adj || []).find((a) => (a?.category?.coding || []).some((c) => c?.code === code))?.amount);

function lineRows(list) {
  const pair = [...list].reverse().find((x) => x.inbound && resourcesOf(x.outbound, "Claim").some((cl) => cl.use === "claim") && resourcesOf(x.inbound, "ClaimResponse").some((r) => (r.item || []).length));
  if (!pair) return [];
  const claim = resourcesOf(pair.outbound, "Claim").find((cl) => cl.use === "claim");
  const answer = resourcesOf(pair.inbound, "ClaimResponse").find((r) => (r.item || []).length);
  return (claim.item || []).map((item) => {
    const billed = amountOf(item.net) ?? (amountOf(item.unitPrice) != null ? amountOf(item.unitPrice) * Number(item.quantity?.value ?? 1) : null);
    const adj = (answer.item || []).find((a) => Number(a.itemSequence) === Number(item.sequence))?.adjudication;
    const approved = adjudicated(adj, "benefit") ?? adjudicated(adj, "eligible") ?? adjudicated(adj, "approved");
    const cut = billed != null && approved != null ? Math.max(0, billed - approved) : null;
    return [itemName(item), rupees(billed), approved == null ? "Not answered" : rupees(approved), cut ? rupees(cut) : "-"];
  });
}

function plainGroups(d, groups) {
  groups.forEach((g) => {
    d.label(g.title);
    if (g.pairs.length) d.kv(g.pairs);
    g.tables.forEach((t) => d.table(t));
  });
}

export async function buildClaimPack({ caseId, record, patient, facilityName, includeFhir = false }) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const [timeline, files, formLists] = await Promise.all([
    api.getCaseTimeline(caseId, { limit: 500 }).catch(() => null),
    sentFiles(caseId, pdf, PDFDocument),
    Promise.all(["preauth", "claim"].map((stage) => api.getPayerForms(caseId, stage).catch(() => null))),
  ]);
  const forms = formIndex(formLists);
  const events = [...(timeline?.events || [])].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const list = await exchanges(caseId, sendsOf(events));

  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
  const c = palette(rgb);
  const d = makeDoc(pdf, fonts, c);
  const caseRef = formatCaseRef(caseId);
  const payerName = record?.payer_name || (record?.payer_id && (await lookup(record.payer_id))) || record?.payer_id || "";
  const preauth = record?.preauth || {};
  const claim = record?.claim || {};
  const stay = record?.stay || {};
  const ledger = timeline?.money_ledger || {};
  const patientName = patient?.name || patient?.child_name || "";
  const claimWord = claim.decision || record?.legs?.claim;

  d.cover({
    title: [patientName, payerName].filter(Boolean).join("  |  "),
    caseRef,
    lines: [`Policy ${record?.policy_number || "-"}${record?.beneficiary_member_id ? `  |  Member ${record.beneficiary_member_id}` : ""}`, `Prepared ${formatDateTime(new Date())}${facilityName ? ` at ${facilityName}` : ""}`],
    status: claimWord ? humanize(String(claimWord).toLowerCase()) : record?.status ? humanize(String(record.status).toLowerCase()) : null,
  });
  d.tiles([
    ["Billed", rupees(ledger.billed?.value)],
    ["Authorised", rupees(ledger.authorized_ceiling?.value)],
    ["Approved", rupees(ledger.approved?.value)],
    ["Paid", rupees(ledger.settlement?.net ?? ledger.settlement?.value)],
  ]);
  d.label("Case");
  const givenUp = !preauth.decision && (preauth.errors || []).some((e) => e?.code === "NO_ANSWER");
  d.kv(
    [
      ["Patient", patientName],
      ["Payer", payerName],
      ["Policy number", record?.policy_number],
      ["Member id", record?.beneficiary_member_id],
      ["Admission", [stay.admission_no, stay.admitted_at && formatDate(stay.admitted_at)].filter(Boolean).join("  |  ")],
      ["Discharge", [stay.discharged_at && formatDate(stay.discharged_at), stay.discharge_how].filter(Boolean).join("  |  ")],
      ["Pre-auth", [givenUp ? "Given up, no answer" : humanize(String(preauth.decision || record?.legs?.preauth || "not sent").toLowerCase()), preauth.preauth_ref].filter(Boolean).join("  |  ")],
      ["Claim", humanize(String(claimWord || "not sent").toLowerCase())],
      ["Case status", record?.status && humanize(String(record.status).toLowerCase())],
      ["OPD visit", stay.visited_at && formatDate(stay.visited_at)],
    ].filter(([, v]) => v),
  );
  const outlineSpot = d.reserve(150);

  const starts = [];
  const section = (title, fn) => {
    starts.push([title, d.section(title)]);
    fn();
  };

  const settled = ledger.settlement;
  const lines = lineRows(list);
  const adjustments = ledger.adjustments;
  if (settled || lines.length || ledger.patient_payable || adjustments) {
    section("Money", () => {
      d.label("Settlement");
      d.kv(
        [
          ["Approved", ledger.approved?.value != null && rupees(ledger.approved.value)],
          ["Gross paid", settled && rupees(settled.gross)],
          ["TDS deducted", settled?.tds ? rupees(settled.tds) : null],
          ["Net credited", settled && rupees(settled.net)],
          ["UTR", settled?.utr],
          ["Payments", settled?.payments != null && String(settled.payments)],
          ["Short of approved", settled?.shortfall ? rupees(settled.shortfall) : null],
          ["Payer adjustments", adjustments?.count ? `${adjustments.count}${adjustments.total ? `, ${rupees(adjustments.total)}` : ", no amount"}` : null],
          ["Patient share", ledger.patient_payable?.value != null && rupees(ledger.patient_payable.value)],
          ["Advances paid at the hospital", ledger.advances_paid?.value ? rupees(ledger.advances_paid.value) : null],
          ["Still to collect from patient", ledger.reconciliation?.to_collect_from_patient != null && rupees(ledger.reconciliation.to_collect_from_patient)],
        ].filter(([, v]) => v),
      );
      if (!settled) d.para("No payment has cleared yet.", { color: c.muted, size: 8.5 });
      if (lines.length) d.table({ title: "Bill lines", columns: ["Item", "Billed", "Approved", "Disallowed"], rows: lines });
    });
  }

  section("Timeline", () => {
    if (!events.length) d.para("No events recorded.", { color: c.muted });
    events.forEach((e) =>
      d.event({
        time: formatDateTime(e.ts),
        who: actor(e),
        title: e.title || humanize(e.type || ""),
        summary: e.summary,
        error: e.error?.message ? `${e.error.code ? `${e.error.code}: ` : ""}${e.error.message}` : null,
      }),
    );
  });

  section("Sent to the payer", () => {
    if (!list.length) d.para("Nothing was sent to the payer.", { color: c.muted });
    list.forEach(({ send, outbound }, i) => {
      d.heading(`${i + 1}. ${send.title || humanize(send.workflow)}`, {
        chipText: send.status === "failed" ? "Not accepted" : "Delivered",
        meta: [formatDateTime(send.ts), send.nhcx_workflow_id && `Workflow ${send.nhcx_workflow_id}`, `Ref ${send.correlation_id}`].filter(Boolean).join("   |   "),
      });
      if (send.status === "failed" && send.error?.message) d.para(send.error.message, { color: c.bad, size: 8.5 });
      if (!outbound) d.para("The request body was not kept for this send.", { color: c.muted, size: 8.5 });
      else plainGroups(d, plainBundle(outbound, { forms }));
      d.gap(10);
    });
  });

  section("Payer answers", () => {
    const answers = events.filter((e) => e.direction === "inbound");
    if (!answers.length) d.para("No answers from the payer yet.", { color: c.muted });
    answers.forEach((e) => {
      d.heading(e.title || humanize(e.type || ""), { chipText: decisionWord(e), meta: formatDateTime(e.ts) });
      if (e.summary) d.para(e.summary, { size: 9 });
      const match = list.find((x) => x.inbound && x.send.correlation_id === e.correlation_id);
      if (match) plainGroups(d, plainBundle(match.inbound, { forms, only: ANSWER_TYPES }));
      d.gap(8);
    });
  });

  section("Documents", () => {
    if (!files.length) d.para("No documents were sent with this case.", { color: c.muted });
    else d.table({ columns: ["#", "Stage", "Document", "In this pack"], rows: files.map((f, i) => [String(i + 1), f.stage === "claim" ? "Claim" : "Pre-auth", f.title, f.ready ? "Attached at the end" : "Could not be read, open from the case"]) });
  });


  if (includeFhir)
    section("Appendix: FHIR", () => {
      d.para("Each request as sent, then the payer's answer as received. File contents are left out; the files are attached at the end.", { color: c.muted, size: 8.5 });
      d.gap(6);
      list.forEach(({ send, outbound, inbound }, i) => {
        d.heading(`${i + 1}. ${send.title || humanize(send.workflow)}`, { meta: formatDateTime(send.ts) });
        if (outbound) {
          d.para("Request", { size: 8, color: c.muted, font: fonts.bold });
          d.code(JSON.stringify(withoutData(outbound), null, 2));
        }
        if (inbound) {
          d.para("Payer answer", { size: 8, color: c.muted, font: fonts.bold });
          d.code(JSON.stringify(withoutData(inbound), null, 2));
        }
        if (!outbound && !inbound) d.para("No FHIR kept for this send.", { color: c.muted, size: 8.5 });
      });
    });

  const skipped = files.filter((f) => !f.ready).map((f) => f.title);
  files.forEach((f, i) => f.ready && d.attach(f, i + 1));

  d.outline(outlineSpot, [["Summary", 1], ...starts], `${list.length} requests sent  |  ${files.length} documents${includeFhir ? "  |  FHIR included" : ""}`);
  d.finish(caseRef);

  const bytes = await pdf.save();
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `claim-pack-${caseRef}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { files: files.length, skipped: skipped.length, sends: list.length };
}
