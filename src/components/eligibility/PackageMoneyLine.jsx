import { formatMoney } from "../../lib/format.js";

const NO_CHARGE = "Under PMJAY the part the packages don't cover can't be charged to the patient.";

function packageMoneyFigures(money, draftTotal) {
  if (!money) return null;
  const bill = money.bill ?? null;
  const saved = money.packages?.approved ?? money.packages?.chosen ?? null;
  const changing = draftTotal != null && money.packages?.approved == null && Number(draftTotal) !== Number(money.packages?.chosen ?? -1);
  const packages = changing ? Number(draftTotal) : saved;
  const gap = bill != null && packages != null ? Math.round((bill - packages) * 100) / 100 : null;
  return {
    bill,
    packages,
    was: changing && money.packages?.chosen != null ? money.packages.chosen : null,
    approved: money.packages?.approved != null && !changing,
    notCovered: gap != null && gap > 0 ? gap : null,
    below: gap != null && gap < 0 ? -gap : null,
  };
}

export default function PackageMoneyLine({ money, draftTotal = null, note = false, hint = null }) {
  const f = packageMoneyFigures(money, draftTotal);
  if (!f) return null;
  const parts = [
    f.bill != null ? `HIS bill so far ${formatMoney(f.bill)}` : "No HIS bill yet",
    f.packages != null && f.packages > 0
      ? `${f.approved ? "Packages approved" : "Packages"} ${f.was != null ? `${formatMoney(f.was)} → ` : ""}${formatMoney(f.packages)}`
      : "No package chosen yet",
  ];
  if (f.notCovered != null) parts.push(`Not covered ${formatMoney(f.notCovered)}`);
  if (f.below != null) parts.push(`Bill is below the packages by ${formatMoney(f.below)}`);
  const tone = f.notCovered != null ? "is-warn" : "is-info";
  return (
    <div className={`cv-notice ${tone}`} role="status" aria-label="HIS bill against the packages">
      <div className="cv-notice-body">
        <div>{parts.join(" · ")}</div>
        {note && f.notCovered != null && <div className="cv-card-meta">{NO_CHARGE}</div>}
        {hint && f.notCovered != null && <div className="cv-card-meta">{hint}</div>}
      </div>
    </div>
  );
}
