import { formatDate, formatDateTime, formatMoney, humanize } from "./format.js";

const SKIP = new Set(["id", "meta", "text", "system", "url", "reference", "fullUrl", "profile", "security", "resourceType", "linkId", "sequence", "data", "language", "implicitRules", "contained"]);

const first = (list) => (Array.isArray(list) ? list[0] : list);
const coding = (cc) => first(cc?.coding) || null;
const code = (cc) => coding(cc)?.code || "";
const display = (cc) => cc?.text || coding(cc)?.display || coding(cc)?.code || "";
const named = (cc) => {
  const c = coding(cc);
  if (!c) return cc?.text || "";
  return c.display && c.display !== c.code ? `${c.code} ${c.display}` : c.code || c.display || "";
};
const money = (m) => (m?.value == null ? "" : formatMoney(m.value));
const when = (v) => {
  if (!v) return "";
  const out = /T\d\d:\d\d/.test(v) && !/T00:00:00/.test(v) ? formatDateTime(v, "") : formatDate(v, "");
  return out || String(v);
};
const period = (p) => [when(p?.start), when(p?.end)].filter(Boolean).join(" to ");
const ISO = /^\d{4}-\d{2}-\d{2}(T[\d:.]+([+-]\d{2}:\d{2}|Z)?)?$/;
const words = (k) => humanize(String(k || "").replace(/([a-z])([A-Z])/g, "$1 $2"));
const kb = (base64) => Math.max(1, Math.round((String(base64 || "").length * 3) / 4 / 1024));
const fileText = (a) => {
  if (!a) return "";
  const type = String(a.contentType || "").split("/").pop().toUpperCase();
  return [a.title || "File", [type, a.data ? `${kb(a.data)} KB` : a.size && `${Math.round(a.size / 1024)} KB`].filter(Boolean).join(", ")].join(" (") + (type || a.data ? ")" : "");
};
const personName = (names) => {
  const n = first(names);
  if (!n) return "";
  return n.text || [...(n.prefix || []), ...(n.given || []), n.family].filter(Boolean).join(" ");
};
const idLabel = (ident) => display(ident?.type) || "Identifier";

function anyValue(holder) {
  if (!holder) return "";
  for (const [k, v] of Object.entries(holder)) {
    if (!k.startsWith("value") && !k.startsWith("timing")) continue;
    if (k.endsWith("Attachment")) return fileText(v);
    if (k.endsWith("Coding")) return v.display || v.code || "";
    if (k.endsWith("CodeableConcept")) return display(v);
    if (k.endsWith("Quantity") || k.endsWith("Money")) return [v.value, v.unit || v.currency].filter((x) => x != null).join(" ");
    if (k.endsWith("Period")) return period(v);
    if (k.endsWith("DateTime") || k.endsWith("Date") || k.endsWith("Instant")) return when(v);
    if (k.endsWith("Reference")) return v.display || "";
    if (typeof v !== "object") return ISO.test(String(v)) ? when(v) : String(v);
  }
  return "";
}

function leafPairs(node, key, out) {
  if (node == null || node === "") return;
  if (typeof node !== "object") {
    if (/^(urn:|https?:)/.test(String(node))) return;
    out.push([words(key || "value"), ISO.test(String(node)) ? when(node) : String(node)]);
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((x) => leafPairs(x, key, out));
    return;
  }
  if (node.coding || (node.code && node.display)) {
    const text = node.coding ? named(node) : `${node.code} ${node.display}`;
    if (text) out.push([humanize(key || "code"), text]);
    return;
  }
  if (node.contentType || (node.title && node.data)) {
    out.push([humanize(key || "file"), fileText(node)]);
    return;
  }
  Object.entries(node).forEach(([k, v]) => !SKIP.has(k) && leafPairs(v, k, out));
}

const push = (pairs, label, value) => {
  if (value != null && value !== "") pairs.push([label, String(value)]);
};

function patient(r) {
  const p = [];
  push(p, "Name", personName(r.name));
  push(p, "Gender", r.gender && humanize(r.gender));
  push(p, "Date of birth", when(r.birthDate));
  (r.identifier || []).forEach((i) => push(p, idLabel(i), i.value));
  (r.telecom || []).forEach((t) => push(p, humanize(t.system || "contact"), t.value));
  (r.address || []).forEach((a) => push(p, "Address", a.text || [...(a.line || []), a.city, a.state, a.postalCode].filter(Boolean).join(", ")));
  return { title: "Patient", pairs: p };
}

function coverage(r, ctx) {
  const p = [];
  push(p, "Policy number", first(r.identifier)?.value);
  push(p, "Member id", r.subscriberId);
  push(p, "Payer", ctx.orgName(first(r.payor)));
  push(p, "Plan type", display(r.type));
  push(p, "Relationship", display(r.relationship));
  push(p, "Status", r.status && humanize(r.status));
  push(p, "Valid", period(r.period));
  return { title: "Policy", pairs: p };
}

function organization(r, ctx) {
  const p = [];
  push(p, "Name", r.name);
  (r.identifier || []).forEach((i) => push(p, idLabel(i), i.value));
  push(p, "Type", display(first(r.type)));
  return { title: ctx.orgRole(r) || "Organisation", pairs: p };
}

function practitioner(r) {
  const p = [];
  push(p, "Name", personName(r.name));
  (r.identifier || []).forEach((i) => push(p, idLabel(i), i.value));
  (r.qualification || []).forEach((q) => push(p, "Qualification", display(q.code)));
  return { title: "Doctor", pairs: p };
}

function practitionerRole(r) {
  const p = [];
  (r.code || []).forEach((c) => push(p, "Role", display(c)));
  (r.specialty || []).forEach((c) => push(p, "Specialty", display(c)));
  return { title: "Sent by", pairs: p };
}

function location(r) {
  const p = [];
  push(p, "Name", r.name);
  (r.identifier || []).forEach((i) => push(p, idLabel(i), i.value));
  return { title: "Location", pairs: p };
}

function encounter(r) {
  const p = [];
  push(p, "Type", r.class?.display || r.class?.code);
  push(p, "Admitted", when(r.period?.start));
  push(p, "Discharged", when(r.period?.end));
  push(p, "Discharged to", display(r.hospitalization?.dischargeDisposition));
  push(p, "Status", r.status && humanize(r.status));
  return { title: "Stay", pairs: p };
}

function condition(r) {
  const p = [];
  push(p, "Diagnosis", named(r.code));
  push(p, "Status", display(r.clinicalStatus));
  push(p, "Onset", when(r.onsetDateTime));
  return { title: "Condition", pairs: p };
}

function procedure(r) {
  const p = [];
  push(p, "Procedure", named(r.code));
  push(p, "Done on", when(r.performedDateTime) || period(r.performedPeriod));
  push(p, "Status", r.status && humanize(r.status));
  return { title: "Procedure", pairs: p };
}

function composition(r) {
  const p = [];
  push(p, "Title", r.title);
  push(p, "Type", display(r.type));
  push(p, "Date", when(r.date));
  (r.section || []).forEach((s) => push(p, "Section", s.title || display(s.code)));
  return { title: "Clinical summary", pairs: p };
}

function questionnaire(r, ctx) {
  const form = ctx.form(r.questionnaire);
  const p = [];
  const walk = (items) =>
    (items || []).forEach((it) => {
      const label = form.questions[it.linkId] || it.text || `Question ${it.linkId}`;
      (it.answer || []).forEach((a) => push(p, label, anyValue(a)));
      walk(it.item);
    });
  walk(r.item);
  return { title: `Form: ${form.title || String(r.questionnaire || "").split("/").pop()}`, pairs: p };
}

function claimLike(r, ctx) {
  const p = [];
  const tables = [];
  push(p, "Request", r.resourceType === "CoverageEligibilityRequest" ? `Eligibility (${(r.purpose || []).map(humanize).join(", ")})` : humanize(r.use || "claim"));
  push(p, "Claim type", display(r.type));
  push(p, "Claim number", first(r.identifier)?.value);
  push(p, "Created", when(r.created));
  push(p, "Priority", display(r.priority));
  push(p, "Hospital", ctx.orgName(r.provider));
  push(p, "Payer", ctx.orgName(r.insurer));
  push(p, "Treatment dates", period(r.billablePeriod) || period(r.servicedPeriod) || when(r.servicedDate));
  (r.insurance || []).forEach((i) => (i.preAuthRef || []).forEach((ref) => push(p, "Pre-auth ref", ref)));
  push(p, "Total", money(r.total));
  (r.careTeam || []).forEach((c) => push(p, "Treating doctor", [c.provider?.display, c.qualification?.text || display(c.qualification)].filter(Boolean).join(", ")));
  (r.related || []).forEach((rel) => push(p, "Related claim", rel.claim?.identifier?.value || display(rel.relationship)));

  if (r.diagnosis?.length) {
    tables.push({
      title: "Diagnoses",
      columns: ["Code", "Diagnosis", "Type"],
      rows: r.diagnosis.map((d) => [code(d.diagnosisCodeableConcept), display(d.diagnosisCodeableConcept), display(first(d.type)).replace(/\s*\(.*$/, "")]),
    });
  }
  const items = r.item || [];
  if (items.length) {
    tables.push({
      title: r.resourceType === "Claim" ? "Treatments" : "Items",
      columns: ["#", "Code", "Name", "Qty", "Unit price", "Factor", "Net", "Tier"],
      align: ["l", "l", "l", "r", "r", "r", "r", "l"],
      rows: items.map((it, i) => {
        const prod = it.productOrService;
        return [
          String(it.sequence || i + 1),
          code(prod),
          display(prod) || display(it.category),
          it.quantity?.value != null ? String(it.quantity.value) : "",
          money(it.unitPrice),
          it.factor != null ? String(it.factor) : "",
          money(it.net),
          (it.modifier || []).map(display).join(", "),
        ];
      }),
    });
  }
  (r.procedure || []).forEach((pr) => push(p, "Procedure", [pr.procedureReference?.display || named(pr.procedureCodeableConcept), when(pr.date)].filter(Boolean).join(", ")));
  (r.supportingInfo || []).forEach((s) => push(p, display(s.code) || display(s.category), anyValue(s) || named(s.code)));
  return { title: r.resourceType === "Claim" ? "Claim" : "Eligibility request", pairs: p, tables };
}

function task(r) {
  const p = [];
  push(p, "Request", display(r.code) || r.code?.coding?.[0]?.code);
  push(p, "Description", r.description);
  push(p, "Status", r.status && humanize(r.status));
  push(p, "On", when(r.authoredOn));
  [...(r.input || []), ...(r.output || [])].forEach((io) => push(p, words(code(io.type) || display(io.type) || "value"), anyValue(io)));
  return { title: "Task", pairs: p };
}

function communication(r) {
  const p = [];
  push(p, "Sent", when(r.sent));
  (r.reasonCode || []).forEach((c) => push(p, "Reason", display(c)));
  (r.payload || []).forEach((pl) => push(p, pl.contentAttachment ? "File" : "Message", pl.contentString || fileText(pl.contentAttachment)));
  return { title: "Message", pairs: p };
}

function claimResponse(r) {
  const p = [];
  const tables = [];
  push(p, "Outcome", r.outcome && humanize(r.outcome));
  push(p, "Decision", r.disposition);
  push(p, "Pre-auth ref", r.preAuthRef);
  (r.total || []).forEach((t) => push(p, display(t.category) || "Total", money(t.amount)));
  push(p, "Paid", money(r.payment?.amount));
  (r.processNote || []).forEach((n) => push(p, "Note", n.text));
  (r.error || []).forEach((e) => push(p, "Error", named(e.code)));
  (r.insurance || []).forEach((ins) =>
    (ins.item || []).forEach((it) => (it.benefit || []).forEach((b) => push(p, display(b.type) || "Benefit", money(b.allowedMoney) || money(b.usedMoney) || anyValue(b)))),
  );
  if (r.item?.length) {
    tables.push({
      title: "Line by line",
      columns: ["#", "Asked", "Approved", "Reason"],
      align: ["l", "r", "r", "l"],
      rows: r.item.map((it, i) => {
        const adj = it.adjudication || [];
        const pick = (c) => money(adj.find((a) => code(a.category) === c)?.amount);
        return [String(it.itemSequence || i + 1), pick("submitted"), pick("benefit") || pick("eligible"), adj.map((a) => display(a.reason)).filter(Boolean).join(", ")];
      }),
    });
  }
  return { title: "Payer's answer", pairs: p, tables };
}

function paymentNotice(r) {
  const p = [];
  push(p, "Amount", money(r.amount));
  push(p, "Status", display(r.paymentStatus));
  push(p, "Date", when(r.paymentDate || r.created));
  push(p, "Reference", r.identifier?.[0]?.value);
  return { title: "Payment notice", pairs: p };
}

function paymentRecon(r) {
  const p = [];
  push(p, "Amount", money(r.paymentAmount));
  push(p, "Paid on", when(r.paymentDate));
  push(p, "Reference", r.paymentIdentifier?.value);
  push(p, "Outcome", r.outcome && humanize(r.outcome));
  (r.detail || []).forEach((d) => push(p, display(d.type) || "Detail", money(d.amount)));
  return { title: "Payment details", pairs: p };
}

function fallback(r) {
  const p = [];
  leafPairs(r, "", p);
  return { title: humanize(r.resourceType || "Details"), pairs: p };
}

const EXTRACT = {
  Patient: patient,
  Coverage: coverage,
  Organization: organization,
  Practitioner: practitioner,
  PractitionerRole: practitionerRole,
  Location: location,
  Encounter: encounter,
  Condition: condition,
  Procedure: procedure,
  Composition: composition,
  QuestionnaireResponse: questionnaire,
  Claim: claimLike,
  CoverageEligibilityRequest: claimLike,
  Task: task,
  Communication: communication,
  ClaimResponse: claimResponse,
  CoverageEligibilityResponse: claimResponse,
  PaymentNotice: paymentNotice,
  PaymentReconciliation: paymentRecon,
};

function context(bundle, forms) {
  const byRef = {};
  const entries = (bundle?.entry || []).filter((e) => e?.resource);
  entries.forEach((e) => {
    if (!e?.resource) return;
    if (e.fullUrl) byRef[e.fullUrl] = e.resource;
    byRef[`${e.resource.resourceType}/${e.resource.id}`] = e.resource;
  });
  const main = entries.map((e) => e.resource).find((r) => ["Claim", "CoverageEligibilityRequest", "ClaimResponse", "CoverageEligibilityResponse"].includes(r?.resourceType));
  const refOf = (x) => x?.reference;
  return {
    orgName: (ref) => ref?.display || byRef[refOf(ref)]?.name || "",
    orgRole: (org) => {
      if (!main) return null;
      const hit = (ref) => ref && (byRef[refOf(ref)] === org);
      if (hit(main.provider) || hit(main.requestor)) return "Hospital";
      if (hit(main.insurer)) return "Payer";
      return null;
    },
    form: (url) => {
      const f = forms?.[url] || forms?.[String(url || "").split("/").pop()] || {};
      return { title: f.title, questions: f.questions || {} };
    },
  };
}

const ORDER = ["Claim", "CoverageEligibilityRequest", "ClaimResponse", "CoverageEligibilityResponse", "Task", "Communication", "PaymentNotice", "PaymentReconciliation", "Patient", "Coverage", "Organization", "Practitioner", "PractitionerRole", "Location", "Encounter", "Condition", "Procedure", "Composition", "QuestionnaireResponse"];

export function plainBundle(bundle, { forms = {}, only = null } = {}) {
  if (!bundle) return [];
  const resources = bundle.resourceType === "Bundle" ? (bundle.entry || []).map((e) => e?.resource).filter(Boolean) : [bundle];
  const ctx = context(bundle.resourceType === "Bundle" ? bundle : { entry: [{ resource: bundle }] }, forms);
  const rank = (r) => {
    const i = ORDER.indexOf(r.resourceType);
    return i < 0 ? ORDER.length : i;
  };
  return resources
    .filter((r) => !only || only.includes(r.resourceType))
    .sort((a, b) => rank(a) - rank(b))
    .map((r) => (EXTRACT[r.resourceType] || fallback)(r, ctx))
    .map((g) => ({ ...g, pairs: g.pairs.filter(([, v]) => v && !/^(urn:|https?:\/\/)/.test(v)), tables: g.tables || [] }))
    .filter((g) => g.pairs.length || g.tables.length);
}

export function formIndex(lists) {
  const out = {};
  (lists || []).forEach((list) =>
    (list?.forms || []).forEach((f) => {
      const questions = {};
      const walk = (items) =>
        (items || []).forEach((it) => {
          if (it.linkId) questions[it.linkId] = it.text || questions[it.linkId];
          walk(it.items || it.item);
        });
      walk(f.items || f.item);
      const entry = { title: f.title, questions };
      if (f.url) {
        out[f.url] = entry;
        out[String(f.url).split("/").pop()] = entry;
      }
    }),
  );
  return out;
}
