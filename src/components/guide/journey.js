export const LANE_NAMES = { h: "Hospital", n: "NHCX", p: "Payer" };

const SEAL = "Encrypted as JWE with the receiver's public certificate from the NHCX registry. NHCX reads only the x-hcx headers: sender, recipient, correlation id, workflow id.";
const ACK = `${SEAL} It answers 202 Accepted at once.`;
const OPEN = "Opened with the receiver's private key.";
const CB = "NHCX checks the headers and delivers it to the hospital's callback URL.";
const MATCH = "The app opens it, matches the correlation id to the case and updates the case.";

const s = (at, text, see, more = "", extra = {}) => ({ at, text, see, more, ...extra });

export const STOPS = [
  {
    id: "policy",
    name: "Policy",
    what: "Find the patient's cover.",
    when: "At admission",
    ins: "ABHA number, member id or mobile, and the payer",
    outs: "The policies found, or none",
    legs: ["Hospital searches", "NHCX answers"],
    msg: ["Policy search", "Policies found"],
    api: "Participant service: get policies",
    fhir: "None, a plain lookup",
    wf: "None",
    ask: [
      s("h", "Staff choose the payer and search by ABHA number, member id or mobile.", "Policy: searching", "Most schemes use ABHA. If one id finds nothing, the next is tried.", { tech: "A signed call to the NHCX participant service with the hospital's ABDM session token." }),
      s("n", "NHCX checks the hospital and finds the patient's policies.", "Policy: searching", "", { tech: "Lookup on the participant service (/participant/get/policies). No encryption, no callback." }),
    ],
    ans: [
      s("n", "NHCX answers straight away with the policies found.", "Policy: found", "", { tech: "Same HTTP response: policy number, member, payer code, scheme." }),
      s("h", "Staff choose the policy for this stay.", "Policy: chosen", "The chosen policy starts the case.", { tech: "Stored on the case. The payer code becomes x-hcx-recipient_code on every later message." }),
    ],
  },
  {
    id: "plan",
    name: "Plan",
    what: "Read the rules of the policy.",
    when: "Right after the policy",
    ins: "The chosen policy",
    outs: "Packages, limits, rules and required documents",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Plan request", "Insurance plan"],
    api: "/v1/insuranceplan/request → /v1/insuranceplan/on_request",
    fhir: "InsurancePlan",
    wf: "1",
    ask: [
      s("h", "The app asks the payer for the plan behind the policy.", "Plan: asked", "Staff don't need to do anything.", { tech: "FHIR InsurancePlan request bundle, signed with the ABDM session token." }),
      s("n", "NHCX forwards it, sealed.", "Plan: asked", "", { seal: true, tech: ACK }),
      s("p", "The payer pulls up the plan.", "Plan: asked", "", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer sends the plan: packages, limits and the documents it needs.", "Plan: received", "For PMJAY this is the full package list, with rates and rules.", { later: true, tech: "InsurancePlan bundle to /insuranceplan/on_request, same correlation id." }),
      s("n", "NHCX carries it back, sealed.", "Plan: received", "", { seal: true, tech: CB }),
      s("h", "The app uses the plan to check every request before it goes.", "Plan: received", "The app checks every request against the plan before sending.", { tech: MATCH }),
    ],
  },
  {
    id: "eligibility",
    name: "Eligibility",
    what: "Confirm the cover for this stay.",
    when: "Before or at admission",
    ins: "Policy, planned stay, diagnosis",
    outs: "Covered, limits apply, or not covered",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Eligibility check", "Eligibility answer"],
    api: "/v1/coverageeligibility/check → /on_check",
    fhir: "CoverageEligibilityRequest → Response",
    wf: "11",
    ask: [
      s("h", "Staff send the policy and the planned stay.", "Eligibility: sent", "", { tech: "FHIR CoverageEligibilityRequest bundle with patient, coverage and provider." }),
      s("n", "NHCX checks the sender and forwards it, sealed.", "Eligibility: with payer", "", { seal: true, tech: ACK }),
      s("p", "The payer checks the cover and its limits.", "Eligibility: with payer", "", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer answers.", "Eligibility: answered", "", { later: true, out: [["ok", "Covered"], ["q", "Limits apply"], ["no", "Not covered"]], tech: "CoverageEligibilityResponse to /coverageeligibility/on_check." }),
      s("n", "NHCX carries the answer back, sealed.", "Eligibility: answered", "", { seal: true, tech: CB }),
      s("h", "Staff know the cover before treatment starts.", "Eligibility: covered", "", { tech: MATCH }),
    ],
  },
  {
    id: "pre-auth",
    name: "Pre-auth",
    what: "Get the payer to commit to an amount.",
    when: "Before treatment",
    ins: "Treatment plan, estimate, doctor, diagnosis, documents, patient's face or fingerprint check for PMJAY",
    outs: "Approved amount, query, or refused",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Pre-auth request", "Pre-auth decision"],
    api: "/v1/preauth/submit → /v1/preauth/on_submit",
    fhir: "Claim (preauthorization) → ClaimResponse",
    wf: "12",
    ask: [
      s("h", "Staff send the treatment plan, the estimate and the documents.", "Pre-auth: sending", "The app checks the plan first: off-plan items, missing documents, exclusions.", { tech: "FHIR Claim bundle, use = preauthorization, with documents as attachments." }),
      s("n", 'NHCX replies "received" at once and forwards it, sealed.', "Pre-auth: with payer", "If NHCX refuses it, the payer never gets it. Staff see why.", { seal: true, wait: true, tech: ACK }),
      s("p", "The payer's team reviews the request.", "Pre-auth: with payer", "A doctor at the payer reads it. This can take hours.", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer decides.", "Pre-auth: decided", "", { later: true, out: [["ok", "Approved"], ["q", "Query"], ["no", "Refused"]], tech: "ClaimResponse to /preauth/on_submit with the decision and the approved amount." }),
      s("n", "NHCX carries the decision back, sealed.", "Pre-auth: decided", "", { seal: true, tech: CB }),
      s("h", "Staff see the decision and the approved amount.", "Pre-auth: approved ₹38,000", "A query opens a task in the work queue.", { tech: MATCH }),
    ],
  },
  {
    id: "payer-query",
    name: "Payer query",
    optional: true,
    what: "The payer needs more before it decides.",
    when: "Any time a request is with the payer",
    ins: "The payer's question",
    outs: "The hospital's answer and documents",
    legs: ["Payer asks", "Hospital answers"],
    msg: ["Payer's question", "Hospital's answer"],
    api: "Query in the decision, or /v1/communication/request",
    fhir: "ClaimResponse or CommunicationRequest",
    wf: "19 for the answer to a pre-auth query",
    ask: [
      s("p", "The payer asks for something more, such as a scan report.", "Pre-auth: query", "", { tech: "Either a ClaimResponse marked as a query, or a CommunicationRequest the payer starts." }),
      s("n", "NHCX passes the question on, sealed.", "Pre-auth: query", "", { seal: true, tech: CB }),
      s("h", "Staff get a task in the work queue.", "Work queue: answer the payer", "", { tech: "The question is read from the message and shown on the case." }),
    ],
    ans: [
      s("h", "Staff answer and attach the document.", "Query: answered", "", { later: true, tech: "The pre-auth goes again with the answer, workflow id 19. A plain message goes on /communication/on_request." }),
      s("n", "NHCX carries the answer, sealed.", "Query: answered", "", { seal: true, tech: ACK }),
      s("p", "The payer picks up the review again.", "Pre-auth: with payer", "Then the decision comes as in Pre-auth.", { tech: OPEN }),
    ],
  },
  {
    id: "enhancement",
    name: "Enhancement",
    optional: true,
    what: "Ask for more when the stay costs more.",
    when: "During the stay",
    ins: "Reason, revised estimate, new documents",
    outs: "New approved total, query, or refused",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Enhancement request", "Enhancement decision"],
    api: "/v1/preauth/submit → /v1/preauth/on_submit",
    fhir: "Claim (preauthorization) → ClaimResponse",
    wf: "13",
    ask: [
      s("h", "The stay runs longer. Staff ask for more, with the reason.", "Enhancement: sending", "", { tech: "A new pre-auth bundle on the same case, workflow id 13." }),
      s("n", 'NHCX replies "received" and forwards it, sealed.', "Enhancement: with payer", "", { seal: true, wait: true, tech: ACK }),
      s("p", "The payer reviews the extra cost.", "Enhancement: with payer", "", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer decides.", "Enhancement: decided", "", { later: true, out: [["ok", "Approved"], ["q", "Query"], ["no", "Refused"]], tech: "ClaimResponse to /preauth/on_submit." }),
      s("n", "NHCX carries the decision back, sealed.", "Enhancement: decided", "", { seal: true, tech: CB }),
      s("h", "Staff see the new approved total.", "Approved: ₹46,000", "", { tech: MATCH }),
    ],
  },
  {
    id: "claim",
    name: "Claim",
    what: "Get paid for the stay.",
    when: "After discharge",
    ins: "Final bill, discharge summary, reports",
    outs: "Approved, partly approved, or refused",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Claim", "Claim decision"],
    api: "/v1/claim/submit → /v1/claim/on_submit",
    fhir: "Claim (claim) → ClaimResponse",
    wf: "15 (PMJAY discharge first: 14)",
    ask: [
      s("h", "After discharge, staff send the final bill and the discharge summary.", "Claim: sending", "For PMJAY a discharge claim goes first, then the final claim.", { tech: "FHIR Claim bundle, use = claim, with the bill items and the discharge documents." }),
      s("n", 'NHCX replies "received" and forwards it, sealed.', "Claim: with payer", "", { seal: true, wait: true, tech: ACK }),
      s("p", "The payer checks the bill against what it approved.", "Claim: with payer", "", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer decides the claim.", "Claim: decided", "", { later: true, out: [["ok", "Approved"], ["q", "Partly approved"], ["no", "Refused"]], tech: "ClaimResponse to /claim/on_submit with the amount approved per item." }),
      s("n", "NHCX carries the decision back, sealed.", "Claim: decided", "", { seal: true, tech: CB }),
      s("h", "Staff see what will be paid and what the patient owes.", "Claim: approved", "", { tech: MATCH }),
    ],
  },
  {
    id: "reprocess",
    name: "Reprocess",
    optional: true,
    what: "Ask the payer to look again.",
    when: "After a refused or partly approved claim",
    ins: "The claim, a reason, new documents",
    outs: "Revised decision, or unchanged",
    legs: ["Hospital asks", "Payer answers"],
    msg: ["Reprocess request", "Revised decision"],
    api: "/v1/task/submit → /v1/task/on_submit",
    fhir: "Task → Task",
    wf: "36",
    ask: [
      s("h", "Staff ask the payer to look again, with the reason and any new documents.", "Reprocess: sent", "Staff also use it to ask for an unpaid balance.", { tech: "FHIR Task bundle pointing at the claim." }),
      s("n", 'NHCX replies "received" and forwards it, sealed.', "Reprocess: with payer", "", { seal: true, wait: true, tech: ACK }),
      s("p", "The payer reviews the claim again.", "Reprocess: with payer", "", { tech: OPEN }),
    ],
    ans: [
      s("p", "The payer answers.", "Reprocess: decided", "", { later: true, out: [["ok", "Revised"], ["no", "Unchanged"]], tech: "Task to /task/on_submit with the outcome." }),
      s("n", "NHCX carries it back, sealed.", "Reprocess: decided", "", { seal: true, tech: CB }),
      s("h", "Staff see the revised amount on the case.", "Claim: revised", "", { tech: MATCH }),
    ],
  },
  {
    id: "payment",
    name: "Payment",
    what: "The money arrives.",
    when: "After the claim is approved",
    ins: "Amount, deductions, bank reference",
    outs: "The hospital's confirmation",
    legs: ["Payer pays", "Hospital confirms"],
    msg: ["Payment notice", "Confirmation"],
    api: "/v1/paymentnotice/request → /v1/paymentnotice/on_request",
    fhir: "PaymentNotice → PaymentNotice",
    wf: "17 for the confirmation",
    ask: [
      s("p", "The payer sends the money and a payment notice.", "Payment: on its way", "", { tech: "PaymentNotice bundle. The payer starts this exchange." }),
      s("n", "NHCX passes the notice on, sealed.", "Payment: on its way", "", { seal: true, tech: CB }),
      s("h", "The app matches it to the case. Staff check the amount and deductions.", "Payment: received", "Payments with the same bank reference are shown together.", { tech: MATCH }),
    ],
    ans: [
      s("h", "The hospital confirms it got the notice.", "Payment: confirmed", "", { later: true, tech: "Acknowledgement on /paymentnotice/on_request, workflow id 17." }),
      s("n", "NHCX carries the confirmation, sealed.", "Payment: confirmed", "", { seal: true, tech: ACK }),
      s("p", "The payer closes the claim. The case is settled.", "Case: settled", "", { tech: OPEN }),
    ],
  },
];

export const stepsOf = (stop) => [...stop.ask, ...stop.ans];

export const TOUR = [
  { target: "strip", title: "The journey", text: "Nine exchanges in a cashless case. Dashed ones happen only when needed." },
  { target: "lanes", title: "Who is involved", text: "The hospital, NHCX and the payer. The envelope is the message moving between them." },
  { target: "legs", title: "Ask and answer", text: "Every exchange has two legs. One side asks, the other answers." },
  { target: "play", title: "Play it", text: "Play the steps, or move through them with the arrows." },
  { target: "card", title: "This step", text: "What happens now, and what staff see in the app." },
  { target: "facts", title: "At a glance", text: "When it happens, what goes in and what can come back." },
  { target: "tech", title: "Technical side", text: "Turn this on for the details IT staff need." },
];

export const IDEAS = [
  { kind: "lock", title: "Sealed end to end", text: "Only the receiver can open a message. NHCX sees who it is from and to." },
  { kind: "clock", title: "Answers come later", text: 'NHCX replies "received" first. The decision follows as its own message.' },
  { kind: "swap", title: "Either side can start", text: "Payers send queries and payment notices on their own." },
  { kind: "link", title: "One thread per case", text: "Every answer carries the reference of its question, so it lands on the right case." },
];
