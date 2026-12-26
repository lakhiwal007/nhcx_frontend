const DASH = "—";

const toDate = (v) => {
  if (v == null || v === "") return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const formatDate = (v, dash = DASH) => {
  const d = toDate(v);
  if (!d) return dash;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export const formatTime = (v, dash = DASH) => {
  const d = toDate(v);
  if (!d) return dash;
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
};

export const formatDateTime = (v, dash = DASH) => {
  const d = toDate(v);
  if (!d) return dash;
  return `${formatDate(d)}, ${formatTime(d)}`;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const formatRelative = (v, dash = DASH) => {
  const d = toDate(v);
  if (!d) return dash;
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(new Date())) / DAY_MS);
  if (days === 0) return "Today";
  if (days === -1) return "Yesterday";
  if (days === 1) return "Tomorrow";
  if (days < 0 && days >= -7) return `${-days} days ago`;
  if (days > 0 && days <= 7) return `in ${days} days`;
  return formatDate(d);
};

export const formatMoney = (v, { dash = DASH, currency = "₹", signed = false } = {}) => {
  if (v === null || v === undefined || v === "") return dash;
  const n = Number(v);
  if (Number.isNaN(n)) return dash;
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "";
  const gap = /^[A-Za-z]{2,}$/.test(currency) ? " " : "";
  return `${sign}${currency}${gap}${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const CASE_REF_PREFIX = "CASE-";

export const formatCaseRef = (cashlessCaseId, dash = DASH) =>
  cashlessCaseId === null || cashlessCaseId === undefined || cashlessCaseId === ""
    ? dash
    : `${CASE_REF_PREFIX}${cashlessCaseId}`;

export const currencySymbol = (code) => (!code || code === "INR" ? "₹" : code);

export const formatPercent = (v, { dash = DASH } = {}) => {
  if (v === null || v === undefined || v === "") return dash;
  const n = Number(v);
  return Number.isNaN(n) ? dash : `${n.toLocaleString("en-IN")}%`;
};

export const formatDuration = (minutes, dash = DASH) => {
  if (minutes === null || minutes === undefined || minutes === "") return dash;
  const m = Math.round(Number(minutes));
  if (Number.isNaN(m)) return dash;
  if (m < 60) return `${m} min`;
  if (m < 1440) return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
  const h = Math.floor((m % 1440) / 60);
  return h ? `${Math.floor(m / 1440)}d ${h}h` : `${Math.floor(m / 1440)}d`;
};

export const formatPhone = (v, dash = DASH) => {
  if (v == null || v === "") return dash;
  const digits = String(v).replace(/\D/g, "");
  if (digits.length === 10) return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return String(v);
};

export const formatAge = (dob, dash = DASH) => {
  const d = toDate(dob);
  if (!d) return dash;
  const months = Math.floor((Date.now() - d.getTime()) / (30.44 * DAY_MS));
  if (months < 1) return `${Math.max(0, Math.floor((Date.now() - d.getTime()) / (7 * DAY_MS)))} wks`;
  if (months < 24) return `${months} mos`;
  return `${Math.floor(months / 12)} yrs`;
};

export const humanize = (v, dash = DASH) => {
  if (v == null || v === "") return dash;
  const s = String(v).replace(/[_-]+/g, " ").trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Payer (FHIR) priority codes, labelled the same way everywhere.
const PRIORITY_LABELS = { urgent: "Urgent", asap: "ASAP", stat: "Stat", routine: "Routine" };
const REPEATED_NAME = /(?<![\p{L}\p{N}])(\S.{3,}?) \(\1\)/giu;

export const plainName = (v) => (typeof v === "string" ? v.replace(REPEATED_NAME, "$1") : v);

export const utrText = (utr) => (/^utr/i.test(utr) ? utr : `UTR ${utr}`);

export const plainText = (v) =>
  typeof v === "string" ? plainName(v).replace(/\s*\(PAYR-\d+\)/g, "").replace(/\bpre-?authori[sz]ation\b/gi, (word) => (word[0] === "P" ? "Pre-auth" : "pre-auth")) : v;

export const priorityLabel = (v) => (v ? PRIORITY_LABELS[String(v).toLowerCase()] || humanize(v) : "");

const SAFE_LINK_SCHEMES = ["http:", "https:", "blob:"];
const UNSAFE_DATA_TYPES = /^(text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/xml|application\/xml)/i;

export const safeHref = (v) => {
  if (v == null) return null;
  const raw = String(v).trim();
  if (!raw) return null;

  const colon = raw.indexOf(":");
  if (colon === -1) return null;
  const scheme = raw.slice(0, colon + 1).toLowerCase();

  if (SAFE_LINK_SCHEMES.includes(scheme)) return raw;

  if (scheme === "data:") {
    const mime = raw.slice(5).split(/[;,]/)[0] || "";
    return UNSAFE_DATA_TYPES.test(mime) ? null : raw;
  }

  return null;
};

const IMAGE_SIGNATURES = [
  ["/9j/", "image/jpeg"],
  ["iVBORw0", "image/png"],
  ["R0lGOD", "image/gif"],
  ["UklGR", "image/webp"],
];

export const photoSrc = (v) => {
  const raw = v == null ? "" : String(v).trim();
  if (!raw) return null;
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  const compact = raw.replace(/\s+/g, "");
  const match = IMAGE_SIGNATURES.find(([prefix]) => compact.startsWith(prefix));
  if (match && /^[A-Za-z0-9+/]+=*$/.test(compact)) return `data:${match[1]};base64,${compact}`;
  return raw;
};

export const formatSittings = (items) =>
  (items || []).filter((item) => item.sittings).map((item) => `${item.name} ${item.availed ?? 0} of ${item.sittings} sittings`).join(", ");
