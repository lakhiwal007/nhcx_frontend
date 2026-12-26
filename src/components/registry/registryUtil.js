import { formatDate, formatDateTime, formatMoney, humanize } from "../../lib/format.js";
import { isSettled } from "../../domain/caseStatus.js";

const BILLING_STATUS = { 0: "Unpaid", 1: "Paid", 2: "Refunded" };
export const billingLabel = (v) => (v == null || v === "" ? "Draft" : BILLING_STATUS[v] ?? humanize(String(v)));

const sum = (list, pick) => list.reduce((s, x) => s + (Number(pick(x)) || 0), 0);

export const sortedVisits = (patient) => [...(patient?.visits || [])].sort((a, b) => String(b.started_at || "").localeCompare(String(a.started_at || "")));

export const isOpd = (v) => v?.visit_type === "opd";

export const admissionsOf = (visits) => visits.filter((v) => !isOpd(v));

export const opdVisitsOf = (visits) => visits.filter(isOpd);

export const currentAdmission = (visits) => {
  const stays = admissionsOf(visits);
  return stays.find((v) => !v.ended_at) || stays[0] || null;
};

export const visitKey = (v) => (isOpd(v) ? `opd:${v.appointment_id}` : `ipd:${v.admission_id ?? v.admission_no ?? v.started_at}`);

export const visitDiagnoses = (v) => (v?.diagnoses?.length ? v.diagnoses : v?.diagnosis ? [v.diagnosis] : []);

export const startVisitState = (visit) => (isOpd(visit) ? { visit_type: "opd", appointment_id: visit.appointment_id, admission_id: null } : { visit_type: "ipd", admission_id: visit?.admission_id ?? visit?.admission_no ?? null });

const hasStarted = (v, now) => !v?.started_at || !(new Date(v.started_at).getTime() > now);

export const latestOpdVisit = (visits, now = Date.now()) => opdVisitsOf(visits).find((v) => hasStarted(v, now)) || null;

export const latestVisitKeys = (visits, now = Date.now()) => [currentAdmission(visits), admissionsOf(visits)[0], latestOpdVisit(visits, now)].filter(Boolean).map(visitKey);

export const visitStanding = (v, visits, now = Date.now()) => {
  if (!v) return null;
  if (isOpd(v) && !hasStarted(v, now)) return "upcoming";
  return latestVisitKeys(visits, now).includes(visitKey(v)) ? "latest" : "older";
};

export const STANDING_LABELS = { latest: "Latest", older: "Older visit", upcoming: "Upcoming" };

export const isOlderVisit = (v, visits) => !!v && visitStanding(v, visits) !== "latest";

export const latestVisitOfKind = (v, visits) => (isOpd(v) ? latestOpdVisit(visits) : admissionsOf(visits)[0]) || null;

export const admissionLabel = (v) => (v?.admission_no ? `Adm. no. ${v.admission_no}` : null);

export const visitLabel = (v) => (!v ? null : isOpd(v) ? `OPD visit ${formatDate(v.started_at)}` : admissionLabel(v) || `Admission ${v.admission_id}`);

export const isOpenCase = (c) => !!c && !isSettled(c) && !(c.legs ? c.legs.preauth === "cancelled" : /CANCELLED/i.test(c.preauth_status || "")) && c.status !== "superseded" && c.status !== "closed";

export function admissionMoney(visit) {
  const invoices = visit?.invoices || [];
  const paid = [
    ...(visit?.advance_payments || []).map((p) => ({ kind: p.payment_type || "Advance", mode: p.payment_mode, ref: null, date: p.date, amount: p.amount })),
    ...(visit?.payments || []).map((p) => ({ kind: "Collected", mode: p.payment_mode, ref: p.online_txn_id, date: p.collected_at, amount: p.amount })),
  ];
  const billed = sum(invoices, (i) => i.amount_billed);
  const discount = sum(invoices, (i) => i.final_discount);
  const finalBill = sum(invoices, (i) => i.final_amount ?? i.amount_billed);
  const settled = sum(paid, (p) => p.amount);
  return { invoices, paid, billed, discount, finalBill, outstanding: finalBill - settled };
}

const calendarDay = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
};

export const daysBetween = (from, to) => {
  if (!from) return null;
  const start = calendarDay(from);
  const end = calendarDay(to || Date.now());
  return start == null || end == null ? null : Math.max(0, end - start);
};

export const LATE_ADMISSION_DAYS = 3;

const dayCount = (days) => `${days} day${days === 1 ? "" : "s"}`;

export const admissionDeadlineNote = (v, planDays) => {
  if (!v?.started_at || isOpd(v) || !(planDays > 0)) return null;
  const last = new Date(v.started_at).getTime() + planDays * 86400000;
  return last >= Date.now() ? `Send the pre-auth by ${formatDateTime(last)}. The plan allows ${dayCount(planDays)} after admission.` : null;
};

export const lateAdmissionNote = (v, planDays) => {
  if (!v?.started_at || isOpd(v)) return null;
  if (planDays > 0) {
    const admitted = new Date(v.started_at).getTime();
    const passed = (Date.now() - admitted) / 86400000;
    if (!(passed > planDays)) return null;
    return `Admitted ${dayCount(Math.floor(passed))} ago. The plan allows ${dayCount(planDays)} before registration. Send it if the patient is covered.`;
  }
  const days = daysBetween(v.started_at);
  if (days == null || days <= LATE_ADMISSION_DAYS) return null;
  return `Admitted ${days} days ago. Some payers refuse a late pre-auth. Send it if the patient is covered.`;
};

export const stayDates = (v) => {
  if (!v?.started_at) return null;
  const days = daysBetween(v.started_at, v.ended_at);
  if (!v.ended_at) return { dates: formatDate(v.started_at), length: `In hospital · day ${(days ?? 0) + 1}`, inHospital: true };
  if (days === 0) return { dates: formatDate(v.started_at), length: "Same day" };
  return { dates: `${formatDate(v.started_at)} – ${formatDate(v.ended_at)}`, length: dayCount(days) };
};

export const money = (v) => (v == null ? "—" : v < 0 ? `− ${formatMoney(-v)}` : formatMoney(v));

export const casesOfVisit = (v) => (v?.cases?.length ? v.cases : (v?.claims || []).filter((c) => c.cashless_case_id).map((c) => ({ ...c, admission_no: v.admission_no })));

const packageIds = (visit) => new Set((visit?.invoices || []).flatMap((inv) => (inv.line_items || []).map((li) => li.child_package_id)).filter(Boolean).map(String));

const sameAdmission = (ref, v) => ref != null && (String(ref) === String(v.admission_id) || String(ref) === String(v.admission_no));

export const openCourses = (cases) => (cases || []).filter((c) => c.course && isOpenCase(c) && c.visit_type !== "opd");

export function courseFor(visit, cases, visits) {
  if (!visit || isOpd(visit) || casesOfVisit(visit).some(isOpenCase)) return null;
  const courses = openCourses(cases);
  if (!courses.length) return null;
  const mine = packageIds(visit);
  const courseVisits = (c) => (visits || []).filter((v) => !isOpd(v) && [c.admission_id, ...(c.course_admission_ids || [])].some((ref) => sameAdmission(ref, v)));
  const match = mine.size ? courses.find((c) => courseVisits(c).some((v) => [...packageIds(v)].some((id) => mine.has(id)))) : null;
  return { course: match || courses[0], match: !!match };
}

export function patientCases(patient) {
  const latest = patient?.latest_claim;
  const visits = sortedVisits(patient);
  const legacy = visits.flatMap((v) => (v.claims || []).map((c) => ({ ...c, ...(latest && c.cashless_case_id === latest.cashless_case_id ? latest : {}), admission_no: v.admission_no })));
  const list = patient?.cases?.length ? patient.cases : legacy.length ? legacy : latest ? [latest] : [];
  return [...list].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
}

export const amountOf = (totals) => totals?.benefit?.value ?? totals?.eligible?.value ?? null;

export const estimatedBill = (visit) => visit?.invoices?.reduce((s, inv) => s + (inv.final_amount ?? inv.amount_billed ?? 0), 0) || null;
