const listed = (value) => [].concat(value ?? []);
const codeOf = (concept) => concept?.coding?.[0]?.code || null;
const ofType = (bundle, type) => listed(bundle?.entry).map((e) => e?.resource).filter((r) => r?.resourceType === type);

const claimField = (key) => ({ at: `Claim.${key}`, find: (sent) => [sent.claim?.[key]] });
const resource = (type) => ({ at: type, find: (sent) => ofType(sent.bundle, type) });
const info = (code, find, maybe = false) => ({ at: "Claim.supportingInfo", code, maybe, find: (sent) => sent.info.filter((row) => find(row, sent)) });
const coded = (category, code, maybe) => info(code ? `${category}/${code}` : category, (row) => codeOf(row.category) === category && (!code || codeOf(row.code) === code), maybe);
const pointsTo = (type, code) => info(code, (row, sent) => sent.target(row)?.resourceType === type);

const isFile = (row, sent) => (row.valueAttachment || sent.target(row)?.resourceType === "DocumentReference") && codeOf(row.category) !== "DOB" && codeOf(row.code) !== "TD";
const askedFiles = info("files", (row, sent) => isFile(row, sent) && sent.asked.includes(codeOf(row.code)));
const otherFiles = info("files", (row, sent) => isFile(row, sent) && (codeOf(row.code) === "ODN" || !sent.asked.includes(codeOf(row.code))));
const allFiles = info("files", isFile);
const forms = [pointsTo("QuestionnaireResponse", "forms"), resource("QuestionnaireResponse")];
const stay = [claimField("billablePeriod"), coded("ONS", "ADDD"), coded("OTH", "EDT")];
const treatments = [claimField("item"), claimField("procedure"), claimField("total")];

const SHARED = {
  verify: { say: "The scan goes in the message header (x-user-token), not in the bundle." },
  details: { from: "the hospital record", to: [resource("Patient"), resource("Coverage")] },
  justification: { from: "the doctor's notes", to: [pointsTo("Composition", "notes"), resource("Composition")], once: true },
  asks: { from: "attached files and filled forms", to: [askedFiles, ...forms], once: true },
  files: { from: "attached files", to: [otherFiles], once: true },
};

const FIELDS = {
  preauth: {
    ...SHARED,
    admission: { from: "the admission record", to: stay },
    diagnosis: { from: "the doctor's diagnosis", to: [claimField("diagnosis")] },
    team: { from: "the admission record", to: [claimField("careTeam"), resource("Practitioner")] },
    discharge: { say: "Goes with the claim, not the pre-auth." },
    lines: { from: "the chosen treatments", to: treatments },
    plan: { say: "Checked here against the payer's plan. Not sent." },
    procedures: { from: "the chosen package", to: [claimField("item"), claimField("procedure")] },
    revised: { from: "the treatments above", to: [claimField("total")] },
    reason: { from: "what you write", to: [{ at: "Claim.item.productOrService.text", find: (sent) => listed(sent.claim?.item).map((i) => i.productOrService).filter((p) => p?.text) }] },
    authorised: { from: "the approved pre-auth", to: [claimField("item")] },
    documents: { from: "attached files and filled forms", to: [allFiles, ...forms], once: true },
  },
  claim: {
    ...SHARED,
    sessions: { from: "patient scans", to: [coded("CD", "TD")] },
    newborn: { from: "the proof of birth", to: [coded("DOB")] },
    left: { from: "what you fill in", to: [coded("ONS", "DSDE"), coded("DIS"), coded("ONS", "PSP", true), coded("ONS", "DTM", true)] },
    stay: { from: "the admission record and the approval", to: [...stay, claimField("insurance")] },
    bill: { from: "the hospital bill", to: treatments },
    discharge: { from: "the rows on this step", to: [resource("Claim")] },
    final: { from: "the rows on this step", to: [resource("Claim")] },
    decision: { read: true, from: "the payer", to: [resource("ClaimResponse")] },
  },
};

function pathOf(targets) {
  const codes = new Map();
  targets.forEach(({ at, code }) => codes.set(at, [...(codes.get(at) || []), code].filter(Boolean)));
  return [...codes].map(([at, list]) => (list.length ? `${at} (${list.join(", ")})` : at)).join(", ");
}

function readBundle(bundle, asked) {
  const claim = ofType(bundle, "Claim")[0] || null;
  const byUrl = new Map(listed(bundle.entry).map((e) => [e.fullUrl, e.resource]));
  return { bundle, claim, asked, info: listed(claim?.supportingInfo), target: (row) => byUrl.get(row.valueReference?.reference) };
}

export function fhirLine(row, { type, held, asked = [] }) {
  const field = FIELDS[type]?.[row.id];
  if (!field) return null;
  if (field.say) return { text: row.none ? "Nothing to send." : field.say };
  const goesTo = pathOf(field.to.filter((t) => !t.maybe));
  if (!held) {
    if (field.read) return { text: "Will be read from", path: goesTo };
    if (row.none) return { text: "Nothing to send." };
    return { text: row.tone === "bad" ? "Not in the bundle yet. Will go to" : `From ${field.from}. Will go to`, path: goesTo };
  }
  if (held.loading) return { text: "Checking the bundle…" };
  if (held.error) return { text: "The bundle could not be read." };
  const side = field.read ? "inbound" : "outbound";
  const bundle = held.data?.[side]?.bundle;
  if (!bundle) return { text: field.read ? "No answer from the payer yet." : "The sent bundle is not on record." };
  const sent = readBundle(bundle, asked);
  const hits = field.to.map((t) => ({ ...t, parts: t.find(sent).filter(Boolean) })).filter((t) => t.parts.length);
  if (hits.length) return { text: field.read ? "Read from" : `From ${field.from} →`, path: pathOf(hits), side, parts: hits.flatMap((t) => t.parts) };
  if (row.none) return { text: "Nothing to send." };
  if (field.once) return { text: "Not in this bundle. A file or note sent earlier is not sent again." };
  return { text: field.read ? "Not found in the payer's answer." : "Not found in the sent bundle." };
}

const CLAIM_PARTS = [
  ["Patient", SHARED.details.to],
  ["Dates of stay", stay],
  ["Pre-auth number", [{ at: "Claim.insurance.preAuthRef", find: (sent) => listed(sent.claim?.insurance).map((i) => i.preAuthRef) }]],
  ["Diagnosis", FIELDS.preauth.diagnosis.to],
  ["Treating team", FIELDS.preauth.team.to],
  ["Treatments", treatments],
  ["Enhancement reason or remarks", FIELDS.preauth.reason.to],
  ["Treatment sessions", FIELDS.claim.sessions.to],
  ["Discharge details", FIELDS.claim.left.to],
  ["Doctor's notes", SHARED.justification.to],
  ["Forms", forms],
  ["Files", [allFiles]],
  ["Proof of birth", FIELDS.claim.newborn.to],
];

const answerField = (key) => ({ at: `ClaimResponse.${key}`, find: (sent) => ofType(sent.bundle, "ClaimResponse").map((r) => r[key]) });
const ANSWER_PARTS = [
  ["Decision", [resource("ClaimResponse")]],
  ["Pre-auth number", [answerField("preAuthRef")]],
  ["Amounts", [answerField("total")]],
  ["Line by line", [answerField("item")]],
  ["Payer's notes", [answerField("processNote")]],
  ["Errors", [answerField("error")]],
];

const RESOURCE_NAMES = {
  Task: "Request",
  Patient: "Patient",
  Coverage: "Policy",
  Organization: "Hospital and payer",
  PractitionerRole: "Doctor",
  Practitioner: "Doctor's details",
  Location: "Hospital location",
  CoverageEligibilityRequest: "Eligibility request",
  CoverageEligibilityResponse: "Eligibility answer",
  PaymentNotice: "Payment notice",
  PaymentReconciliation: "Payment details",
  Communication: "Message",
  CommunicationRequest: "Payer's question",
};

export function bundleParts(bundle) {
  const sent = readBundle(bundle, []);
  const types = [...new Set(listed(bundle.entry).map((e) => e?.resource?.resourceType).filter(Boolean))];
  const named = sent.claim ? CLAIM_PARTS : types.includes("ClaimResponse") ? ANSWER_PARTS : types.map((type) => [RESOURCE_NAMES[type] || type, [resource(type)]]);
  return named
    .map(([name, targets]) => ({ name, hits: targets.map((t) => ({ ...t, parts: t.find(sent).filter(Boolean) })).filter((t) => t.parts.length) }))
    .filter((part) => part.hits.length)
    .map(({ name, hits }) => ({ name, path: pathOf(hits), parts: hits.flatMap((t) => t.parts) }));
}
