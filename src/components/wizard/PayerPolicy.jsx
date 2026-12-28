import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowRight, History, Radar, RefreshCw, Search } from "lucide-react";
import { api, markHandled } from "../../api";
import { InfoTip, NextStep, Tip } from "../ui/Common";
import Dropdown from "../ui/Dropdown";
import PayerName from "../ui/PayerName";
import { useTips } from "../../help/tips.js";
import { useCaseLock } from "../../hooks/case/useCaseLock";
import { useCasePane, asRecord } from "../case/step/useCasePane";
import CaseStep, { Pane, Verdict } from "../case/step/CaseStep";
import DiscoverCoverDrawer from "../case/policy/DiscoverCoverDrawer";
import ChangePolicyModal from "./ChangePolicyModal";
import { POLICY_CHANGE_RESET, claimSent } from "../case/frame/caseStages";
import { caseMemberOf, isChosenPolicy, policyChangeNames, withChosenMember } from "../../domain/policyMember";
import { formatCaseRef, formatDate, formatDateTime, formatMoney, humanize } from "../../lib/format.js";

const IDENTIFIER_TYPE_LABELS = {
  AbhaNumber: "ABHA number",
  MemberId: "Member ID",
  MobileNo: "Mobile number",
};

const IDENTIFIER_OPTIONS = [
  { value: "", label: "Auto" },
  { value: "AbhaNumber", label: IDENTIFIER_TYPE_LABELS.AbhaNumber },
  { value: "MemberId", label: IDENTIFIER_TYPE_LABELS.MemberId },
  { value: "MobileNo", label: IDENTIFIER_TYPE_LABELS.MobileNo },
];

const PAYER_CHIPS_FROM = 4;

const policyNumberOf = (policy) => policy?.policy_number;
const rowKeyOf = (policy) => [policy?.payer_id, policy?.policy_number, policy?.member_id].join("|");
const normPolicy = (n) => String(n || "").replace(/\s+/g, "").toUpperCase();
const sumInsuredOf = (policy) => policy?.sum_insured;

const payerFromPolicy = (policy) => {
  const code = policy?.payer_id;
  if (!code) return null;
  return { code, name: policy?.payer_name || code };
};

const isActiveStatus = (status) => /^(active|in.?force)/i.test(status || "");

const isExpired = (policy, visitOn) => {
  if (!policy?.effective_to) return false;
  const end = new Date(policy.effective_to);
  if (Number.isNaN(end.getTime())) return false;
  end.setHours(23, 59, 59, 999);
  return end < (visitOn ? new Date(visitOn) : new Date());
};

const isUsable = (policy, visitOn) => !isExpired(policy, visitOn) && (!policy?.status || isActiveStatus(policy.status));

const casePolicyOf = (caseState, cashlessCase) =>
  caseState.policy ||
  (cashlessCase?.policy_number
    ? { policy_number: cashlessCase.policy_number, payer_id: cashlessCase.payer_id, payer_name: caseState.payer?.name }
    : null);

const validityOf = (policy, visitOn) => {
  const from = policy?.effective_from && formatDate(policy.effective_from);
  const to = policy?.effective_to && formatDate(policy.effective_to);
  if (isExpired(policy, visitOn)) return `Ended ${to}`;
  if (from && to) return `${from} – ${to}`;
  if (to) return `Until ${to}`;
  return from ? `From ${from}` : null;
};

const previousOption = (policy, visitOn) => {
  const ended = isExpired(policy, visitOn);
  const seen = policy.last_seen_at && `Last seen ${formatDate(policy.last_seen_at)}`;
  return {
    value: `${policy.payer_id}|${policy.policy_number}`,
    label: policy.product_name || policy.policy_number,
    hint: [policy.payer_name || policy.payer_id, policy.member_id && `Member ID ${policy.member_id}`, ended ? validityOf(policy, visitOn) : seen].filter(Boolean).join(" · "),
    disabled: !isUsable(policy, visitOn),
  };
};

const columnsFor = (rows, visitOn) => {
  const shown = {
    member: rows.some((p) => p.member_id),
    validity: rows.some((p) => validityOf(p, visitOn)),
    status: rows.some((p) => p.status),
    amount: rows.some(sumInsuredOf),
  };
  const template = [
    "16px",
    "minmax(0, 2fr)",
    "minmax(0, 1.3fr)",
    shown.member && "minmax(0, 1fr)",
    shown.validity && "178px",
    shown.status && "78px",
    shown.amount && "96px",
  ];
  return { shown, template: template.filter(Boolean).join(" ") };
};

const DISCOVERY_TONE = { waiting: "wait", answered: "ok", failed: "bad" };

const EMPTY_RESULT = { n: 0, policies: [], error: null, foundBy: null, memberIdOnFile: "", searchedMemberId: "" };

export default function PayerPolicy({ ctx }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { patient, caseState, updateCaseState, cashlessCase, caseRecord, resetCase } = ctx;
  const { showTips } = useTips();
  const lock = useCaseLock(ctx, "payer");
  const locked = lock.viewOnly || lock.settled || lock.policyFixed;
  const admission = patient?.current_admission;
  const visitOn = caseRecord?.stay?.admitted_at || caseRecord?.stay?.visited_at || (admission && !caseState.appointment_id && [undefined, null, String(admission.admission_id)].includes(caseState.admission_id && String(caseState.admission_id)) ? admission.started_at : null);
  const pane = useCasePane();

  const [selectedPolicy, setSelectedPolicy] = useState(() => casePolicyOf(caseState, cashlessCase));
  const [pendingPolicy, setPendingPolicy] = useState(null);
  const [identifierType, setIdentifierType] = useState("");
  const [memberId, setMemberId] = useState("");
  const [mobile, setMobile] = useState(() => patient?.mobile || "");
  const [abha, setAbha] = useState(() => patient?.abha_number || "");
  const [payerFilter, setPayerFilter] = useState(null);
  const [rowNotice, setRowNotice] = useState(null);
  const [autoPicked, setAutoPicked] = useState(null);
  const [query, setQuery] = useState(() => (locked || selectedPolicy || !patient?.child_id ? null : { n: 1, idType: "", memberId: "" }));
  const [result, setResult] = useState(EMPTY_RESULT);
  const [discover, setDiscover] = useState(() => {
    const params = new URLSearchParams(location.search);
    return { open: params.get("discover") === "1", memberId: params.get("member_id") || "", activeId: null };
  });

  const loading = !!query && result.n !== query.n;
  const caseMember = caseMemberOf(caseRecord, selectedPolicy);
  const chosenMember = caseMember || selectedPolicy?.member_id;
  const isChosen = (policy) => isChosenPolicy(policy, selectedPolicy, caseMember);

  const applyPolicy = (picked) => {
    const policy = withChosenMember(picked, selectedPolicy, caseMember);
    setSelectedPolicy(policy);
    const visit = caseRecord ? { admission_id: caseRecord.admission_id ?? null, appointment_id: caseRecord.appointment_id ?? null, visit_type: caseRecord.visit_type } : {};
    if (caseState.cashless_case_id) resetCase();
    updateCaseState({ ...visit, policy, payer: payerFromPolicy(policy), ...POLICY_CHANGE_RESET });
  };

  const latest = useRef({ applyPolicy, selectedPolicy, updateCaseState, visitOn, caseId: caseState.cashless_case_id, admissionId: caseState.admission_id });
  useEffect(() => {
    latest.current = { applyPolicy, selectedPolicy, updateCaseState, visitOn, caseId: caseState.cashless_case_id, admissionId: caseState.admission_id };
  });

  useEffect(() => {
    if (!query || !patient?.child_id) return undefined;
    let cancelled = false;
    const run = async () => {
      try {
        const body = { child_id: patient.child_id };
        if (latest.current.admissionId) body.admission_id = latest.current.admissionId;
        const typed = query.memberId.trim();
        if (typed) body.member_id = typed;
        else if (query.idType) body.identifier_type = query.idType;
        if (query.mobile) body.mobile = query.mobile;
        if (query.abha) body.abha_number = query.abha;
        const res = await api.fetchPolicies(body);
        if (cancelled) return;
        const listed = res?.data?.policies || [];
        const found = listed.map((p) => (listed.some((other) => other !== p && other.member_id !== p.member_id && policyNumberOf(other) === policyNumberOf(p)) ? { ...p, shared_number: true } : p));
        const used = res?.data?.identifier_used;
        if (!found.length && res?.data?.error) {
          setResult({ ...EMPTY_RESULT, n: query.n, error: "The policy search got no answer." });
          return;
        }
        setResult({
          n: query.n,
          policies: found,
          error: null,
          foundBy: found.length ? IDENTIFIER_TYPE_LABELS[used?.type] || null : null,
          memberIdOnFile: used?.type === "MemberId" && used.value ? used.value : "",
          searchedMemberId: typed,
        });
        if (query.mobile && used?.type === "MobileNo") latest.current.updateCaseState({ patientMobile: query.mobile });
        const usable = found.filter((p) => isUsable(p, latest.current.visitOn));
        if (usable.length === 1 && !latest.current.selectedPolicy && !latest.current.caseId) {
          latest.current.applyPolicy(usable[0]);
          setAutoPicked({ number: policyNumberOf(usable[0]), foundBy: IDENTIFIER_TYPE_LABELS[used?.type] || null });
        }
      } catch (err) {
        if (cancelled) return;
        markHandled(err);
        setResult({ ...EMPTY_RESULT, n: query.n, error: err?.message || "The policy search got no answer." });
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [query, patient?.child_id]);

  const mobileDigits = mobile.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const mobileValid = /^\d{10}$/.test(mobileDigits);
  const abhaDigits = abha.replace(/\D/g, "");
  const abhaValid = /^\d{14}$/.test(abhaDigits);
  const search = (idType = identifierType, typedMemberId = memberId) => {
    setRowNotice(null);
    setPayerFilter(null);
    setQuery({
      n: (query?.n || 0) + 1,
      idType,
      memberId: idType === "MemberId" ? typedMemberId : "",
      mobile: idType === "MobileNo" && mobileValid ? mobileDigits : "",
      abha: idType === "AbhaNumber" && abhaValid ? abhaDigits : "",
    });
  };

  const changeIdentifierType = (idType) => {
    setIdentifierType(idType);
    if (idType === "MemberId" && !memberId && result.memberIdOnFile) setMemberId(result.memberIdOnFile);
  };

  const policies = result.policies;
  const selectedNumber = policyNumberOf(selectedPolicy);
  const searchDone = result.n > 0 && !result.error;
  const listedPolicies = searchDone ? policies : selectedPolicy ? [selectedPolicy] : [];

  const discoveredPayers = [];
  for (const policy of listedPolicies) {
    const payer = payerFromPolicy(policy);
    if (payer && !discoveredPayers.some((p) => p.code === payer.code)) discoveredPayers.push(payer);
  }
  const visiblePolicies = payerFilter ? listedPolicies.filter((policy) => payerFromPolicy(policy)?.code === payerFilter) : listedPolicies;
  const selectedListed = visiblePolicies.some(isChosen);
  const usedOn = new Map();
  for (const c of patient?.cases || []) {
    if (!c?.policy_number || !c.cashless_case_id || c.status === "superseded" || String(c.cashless_case_id) === String(caseState.cashless_case_id ?? "")) continue;
    const key = normPolicy(c.policy_number);
    usedOn.set(key, [...(usedOn.get(key) || []), formatCaseRef(c.cashless_case_id)]);
  }

  const handlePolicySelect = (policy) => {
    if (locked || isChosen(policy)) return;
    if (!isUsable(policy, visitOn)) {
      setRowNotice(
        isExpired(policy, visitOn)
          ? `${policy.product_name || policy.policy_number} has ended. Choose another policy.`
          : `${policy.product_name || policy.policy_number} is not active. Choose another policy.`,
      );
      return;
    }
    setRowNotice(null);
    if (caseState.cashless_case_id) setPendingPolicy(policy);
    else applyPolicy(policy);
  };

  const previousPolicies = patient?.previous_policies || [];
  const previousOptions = previousPolicies.map((p) => previousOption(p, visitOn));
  const pickPrevious = (value) => {
    const policy = previousPolicies.find((p) => `${p.payer_id}|${p.policy_number}` === value);
    if (policy) handlePolicySelect(policy);
  };

  const effectivePayer = payerFromPolicy(selectedPolicy);
  const typedMemberId = result.searchedMemberId;
  const columns = columnsFor(visiblePolicies, visitOn);
  const overBill = (sumInsured) => caseState.estimatedBillAmount > 0 && sumInsured > 0 && sumInsured < caseState.estimatedBillAmount;

  const discoveries = caseState.discoveries || [];
  const latestDiscovery = discoveries[0] || null;
  const coverCount = latestDiscovery?.covers?.length || 0;

  const rows = [
    {
      id: "find",
      group: "policy",
      name: "Find the policy",
      ref: !!selectedPolicy,
      ...(loading
        ? { tone: "wait", fact: "Searching" }
        : result.error
          ? { tone: "bad", fact: "Search failed" }
          : policies.length
            ? { tone: "ok", fact: `${policies.length} found` }
            : searchDone
              ? { tone: "warn", fact: "None found" }
              : { tone: "idle", fact: "Not searched" }),
    },
    {
      id: "chosen",
      group: "policy",
      name: "Chosen policy",
      ...(selectedPolicy ? { tone: "ok", fact: selectedPolicy.product_name || selectedNumber } : { tone: "warn", fact: "None", blocks: true }),
    },
    {
      id: "discover",
      group: "more",
      name: "Ask the payer",
      ref: !!selectedPolicy,
      ...(latestDiscovery
        ? {
            tone: DISCOVERY_TONE[latestDiscovery.status] || "idle",
            fact: latestDiscovery.status === "waiting" ? "Waiting" : latestDiscovery.status === "failed" ? "Refused" : `${coverCount} ${coverCount === 1 ? "cover" : "covers"}`,
          }
        : { tone: "idle", fact: "Not asked" }),
    },
  ].map((row) => (locked ? asRecord(row) : row));

  const checklist = [
    { id: "payer", title: "Payer", rows },
  ];
  const open = pane.picked ?? (selectedPolicy ? "chosen" : "find");

  const openDiscover = (activeId = null) => setDiscover((d) => ({ ...d, open: true, activeId, memberId: identifierType === "MemberId" ? memberId.trim() : d.memberId }));
  const closeDiscover = () => setDiscover((d) => ({ ...d, open: false }));

  const askButton = (label = "Ask the payer") =>
    !locked && (
      <button type="button" className="cv-btn" onClick={() => openDiscover()}>
        <Radar size={14} aria-hidden="true" /> {label}
      </button>
    );

  const verdict = (
    <Verdict
      ctx={ctx}
      chip={selectedPolicy ? "Policy chosen" : "Choose a policy"}
      chipTone={selectedPolicy ? "todo" : "warn"}
      summary={
        selectedPolicy && effectivePayer ? (
          <>
            <strong>{selectedPolicy.product_name || selectedNumber}</strong> · <PayerName id={selectedPolicy.payer_id} name={selectedPolicy.payer_name} />
          </>
        ) : (
          "Choose the policy that pays for this admission."
        )
      }
      notes={[
        lock.reason && { tone: "info", text: lock.reason },
        autoPicked && autoPicked.number === selectedNumber && {
          tone: "info",
          text: `${autoPicked.foundBy ? `Found by ${autoPicked.foundBy}` : "The only policy found"} · picked automatically`,
        },
      ]}
      primary={{
        label: "Continue to eligibility",
        icon: ArrowRight,
        write: false,
        disabled: !selectedPolicy || !effectivePayer,
        reason: "Choose a policy first.",
        onClick: () => navigate("../prep"),
      }}
    >
      {(locked
        ? [lock.policyFixed && !claimSent(cashlessCase?.legs) && "Need another policy? Cancel the pre-auth first."].filter(Boolean)
        : selectedPolicy
        ? ["Next, check eligibility with the payer.", "Wrong payer? Choose again before the checks."]
        : ["Search by ABHA, mobile or member ID.", "Not found? Ask the payer, or treat as cash."]
      ).map((text) => <Tip key={text} className="cv-verdict-note">{text}</Tip>)}
    </Verdict>
  );

  return (
    <>
      <CaseStep ctx={ctx} verdict={verdict} checklist={checklist} open={open} onOpen={pane.openItem} moves={pane.moves} checklistLabel="Policy" paneRef={pane.paneRef}>
        <Pane id="find">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Policies</h2>
              <span className="cv-card-meta">
                {loading ? "Searching the patient's policies…" : result.error ? "Search failed" : result.foundBy ? `Found by ${result.foundBy}` : searchDone ? "Nothing found" : ""}
              </span>
              <InfoTip
                title="How policies are found"
                text="Choose the policy for this admission."
              />
            </div>
            {!locked && (
              <div className="pp-toolbar">
                <span className="pp-toolbar-key">
                  Search by
                  <InfoTip
                    title="Search by"
                    text="Auto tries ABHA, then mobile. Type an ABHA, member ID or mobile to search by it."
                  />
                </span>
                <div className="pp-searchby-select">
                  <Dropdown compact ariaLabel="Search policies by" value={identifierType} options={IDENTIFIER_OPTIONS} onChange={changeIdentifierType} />
                </div>
                {identifierType === "MemberId" && (
                  <input
                    className="cv-ctl pp-member-input"
                    placeholder="Member ID from the card"
                    aria-label="Member ID"
                    value={memberId}
                    onChange={(e) => setMemberId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && memberId.trim()) search();
                    }}
                  />
                )}
                {identifierType === "MobileNo" && (
                  <input
                    className="cv-ctl pp-member-input cv-mono"
                    placeholder="10-digit mobile"
                    aria-label="Mobile number"
                    inputMode="numeric"
                    maxLength={14}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && mobileValid) search();
                    }}
                  />
                )}
                {identifierType === "AbhaNumber" && (
                  <input
                    className="cv-ctl pp-member-input cv-mono"
                    placeholder="14-digit ABHA number"
                    aria-label="ABHA number"
                    inputMode="numeric"
                    maxLength={17}
                    value={abha}
                    onChange={(e) => setAbha(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && abhaValid) search();
                    }}
                  />
                )}
                <button type="button" className="cv-btn" disabled={loading || (identifierType === "MemberId" && !memberId.trim()) || (identifierType === "MobileNo" && !mobileValid) || (identifierType === "AbhaNumber" && !abhaValid)} onClick={() => search()}>
                  {searchDone || result.error ? <RefreshCw size={14} aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
                  {searchDone || result.error ? "Search again" : "Search"}
                </button>
                {previousOptions.length > 0 && (
                  <div className="pp-previous-select">
                    <Dropdown
                      compact
                      ariaLabel="Previous policies"
                      fixedLabel={`Previous policies (${previousOptions.length})`}
                      value={selectedPolicy ? `${selectedPolicy.payer_id}|${selectedNumber}` : ""}
                      options={previousOptions}
                      onChange={pickPrevious}
                    />
                  </div>
                )}
                {askButton()}
              </div>
            )}

            {!loading && listedPolicies.length >= PAYER_CHIPS_FROM && discoveredPayers.length > 1 && (
              <div className="pp-payerbar" role="group" aria-label="Payer">
                <button type="button" className="cv-fchip" aria-pressed={payerFilter === null} onClick={() => setPayerFilter(null)}>
                  All ({listedPolicies.length})
                </button>
                {discoveredPayers.map((payer) => (
                  <button
                    type="button"
                    key={payer.code}
                    className="cv-fchip"
                    aria-pressed={payerFilter === payer.code}
                    onClick={() => setPayerFilter(payerFilter === payer.code ? null : payer.code)}
                    title={payer.code}
                  >
                    <PayerName id={payer.code} name={payer.name === payer.code ? undefined : payer.name} /> (
                    {listedPolicies.filter((p) => payerFromPolicy(p)?.code === payer.code).length})
                  </button>
                ))}
              </div>
            )}

            {rowNotice && (
              <div className="cv-notice is-warn pp-notice" role="status">
                <div className="cv-notice-body">{rowNotice}</div>
              </div>
            )}

            {locked && listedPolicies.length === 0 ? (
              <div className="cv-card-body">
                <NextStep tone="info" title={lock.reason}>
                  {lock.viewOnly ? "This account can't look up policies." : "Its policy is not looked up again."}
                </NextStep>
              </div>
            ) : loading ? (
              <div className="pp-list" aria-busy="true">
                {[0, 1].map((i) => (
                  <div key={i} className="pp-row is-skeleton">
                    <span className="skeleton-line pp-skel-dot" />
                    <div className="pp-skel-text">
                      <span className="skeleton-line pp-skel-line" />
                      <span className="skeleton-line pp-skel-line" />
                    </div>
                  </div>
                ))}
              </div>
            ) : result.error ? (
              <NextStep
                tone="bad"
                className="pp-next"
                title="Policy search didn't work"
                steps={["Check what you typed and search again.", "If it still fails, ask the payer."]}
                actions={
                  <>
                    <button type="button" className="cv-btn" onClick={() => search()}>
                      Search again
                    </button>
                    {askButton()}
                  </>
                }
              >
                {result.error}
              </NextStep>
            ) : visiblePolicies.length === 0 ? (
              <NextStep
                tone="warn"
                className="pp-next"
                title={`No policy found${
                  typedMemberId ? ` for member ID ${typedMemberId}` : query?.idType ? ` by ${IDENTIFIER_TYPE_LABELS[query.idType]}` : patient?.name ? ` for ${patient.name}` : ""
                }`}
                actions={
                  <>
                    {identifierType !== "MemberId" && (
                      <button type="button" className="cv-btn" onClick={() => changeIdentifierType("MemberId")}>
                        Search by member ID
                      </button>
                    )}
                    {query?.idType && (
                      <button type="button" className="cv-btn" onClick={() => search("", "")}>
                        Try all identifiers
                      </button>
                    )}
                    {askButton()}
                  </>
                }
              >
                {typedMemberId
                  ? "Check the member ID on the card."
                  : "Ask for the insurance card. A child is often on a parent's card."}
                {showTips && <div className="pp-next-tip">No insurance? Treat as cash.</div>}
              </NextStep>
            ) : (
              <div className="pp-list" role="radiogroup" aria-label="Policies" style={{ "--pp-cols": columns.template }}>
                <div className="pp-list-head" aria-hidden="true">
                  <span />
                  <span>Policy</span>
                  <span>Payer</span>
                  {columns.shown.member && <span>Member ID</span>}
                  {columns.shown.validity && <span>Valid</span>}
                  {columns.shown.status && <span>Status</span>}
                  {columns.shown.amount && <span className="pp-cell-amount">Sum insured</span>}
                </div>
                {visiblePolicies.map((policy) => {
                  const policyNumber = policyNumberOf(policy);
                  const sumInsured = sumInsuredOf(policy);
                  const isSelected = isChosen(policy);
                  const status = policy.status;
                  const expired = isExpired(policy, visitOn);
                  const validity = validityOf(policy, visitOn);
                  const product = policy.product_name && policy.product_name !== policyNumber ? policy.product_name : null;
                  const scheme = policy.scheme_type ? humanize(policy.scheme_type) : null;
                  return (
                    <div
                      key={rowKeyOf(policy)}
                      role="radio"
                      aria-checked={isSelected}
                      aria-disabled={locked || undefined}
                      tabIndex={!locked && (isSelected || (!selectedListed && policy === visiblePolicies[0])) ? 0 : -1}
                      className={`pp-row${isSelected ? " is-selected" : ""}${locked ? " is-locked" : ""}`}
                      onClick={() => handlePolicySelect(policy)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handlePolicySelect(policy);
                        }
                      }}
                    >
                      <span className="pp-radio" aria-hidden="true" />
                      <div className="pp-cell-policy">
                        <span className="pp-product-line">
                          <span className={product ? "pp-product" : "pp-product pp-mono"} title={product || policyNumber}>
                            {product || policyNumber}
                          </span>
                          {usedOn.has(normPolicy(policyNumber)) && (
                            <span className="pp-used" title={`Used on ${usedOn.get(normPolicy(policyNumber)).join(", ")}`}>
                              <History size={13} role="img" aria-label={`Used on ${usedOn.get(normPolicy(policyNumber)).join(", ")}`} />
                            </span>
                          )}
                        </span>
                        {(product || scheme) && (
                          <span className="pp-cell-sub">
                            {product && <span className="pp-mono">{policyNumber}</span>}
                            {product && scheme && " · "}
                            {scheme}
                          </span>
                        )}
                      </div>
                      <div className="pp-cell pp-cell-payer">
                        <PayerName id={policy.payer_id} name={policy.payer_name} />
                      </div>
                      {columns.shown.member && (
                        <div className={`pp-cell pp-mono${policy.member_id ? "" : " is-empty"}`} title="Member ID">
                          {policy.member_id || "—"}
                        </div>
                      )}
                      {columns.shown.validity && (
                        <div className={`pp-cell${expired ? " is-expired" : ""}${validity ? "" : " is-empty"}`}>
                          {expired && <AlertTriangle size={12} aria-hidden="true" />}
                          {validity || "—"}
                        </div>
                      )}
                      {columns.shown.status && (
                        <div className={`pp-cell${status ? "" : " is-empty"}`}>
                          {status ? (
                            <span className={`pp-status${isActiveStatus(status) ? " is-active" : ""}`} title={status}>
                              {humanize(status)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </div>
                      )}
                      {columns.shown.amount && (
                        <div className={`pp-cell pp-cell-amount${sumInsured ? "" : " is-empty"}`}>{sumInsured ? <span className="pp-amount">{formatMoney(sumInsured)}</span> : "—"}</div>
                      )}
                      {overBill(sumInsured) && (
                        <div className="pp-row-warn">
                          <AlertTriangle size={12} aria-hidden="true" />
                          Estimated bill {formatMoney(caseState.estimatedBillAmount)} is above this sum insured.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </Pane>

        <Pane id="chosen">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Chosen policy</h2>
              {selectedPolicy && !locked && (
                <span className="cv-card-tools">
                  <button type="button" className="cv-link" onClick={() => pane.openItem("find")}>
                    Choose a different policy
                  </button>
                </span>
              )}
            </div>
            <div className="cv-card-body">
              {selectedPolicy ? (
                <>
                  <div className="cv-kv">
                    <span>Policy</span>
                    <span className="cv-mono">{selectedNumber}</span>
                  </div>
                  {selectedPolicy.product_name && selectedPolicy.product_name !== selectedNumber && (
                    <div className="cv-kv">
                      <span>Product</span>
                      <span>{selectedPolicy.product_name}</span>
                    </div>
                  )}
                  <div className="cv-kv">
                    <span>Payer</span>
                    <span>
                      <PayerName id={selectedPolicy.payer_id} name={selectedPolicy.payer_name} />
                    </span>
                  </div>
                  {chosenMember && (
                    <div className="cv-kv">
                      <span>Member ID</span>
                      <span className="cv-mono">{chosenMember}</span>
                    </div>
                  )}
                  {validityOf(selectedPolicy, visitOn) && (
                    <div className="cv-kv">
                      <span>Valid</span>
                      <span>{validityOf(selectedPolicy, visitOn)}</span>
                    </div>
                  )}
                  {selectedPolicy.status && (
                    <div className="cv-kv">
                      <span>Status</span>
                      <span>{humanize(selectedPolicy.status)}</span>
                    </div>
                  )}
                  {sumInsuredOf(selectedPolicy) != null && (
                    <div className="cv-kv">
                      <span>Sum insured</span>
                      <span>{formatMoney(sumInsuredOf(selectedPolicy))}</span>
                    </div>
                  )}
                  {overBill(sumInsuredOf(selectedPolicy)) && (
                    <div className="cv-notice is-warn pp-chosen-warn">
                      <div className="cv-notice-body">
                        The estimated bill of {formatMoney(caseState.estimatedBillAmount)} is above this policy's sum insured. The patient may have to pay the difference.
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="cv-card-meta">No policy yet. Choose one from the list.</p>
              )}
            </div>
          </section>
        </Pane>

        <Pane id="discover">
          <section className="cv-card">
            <div className="cv-card-head">
              <h2 className="cv-card-title">Ask the payer</h2>
              <InfoTip term="discovery" />
              {!locked && (
                <span className="cv-card-tools">
                  <button type="button" className="cv-btn" onClick={() => openDiscover()}>
                    <Radar size={14} aria-hidden="true" /> Ask the payer
                  </button>
                </span>
              )}
            </div>
            <div className="cv-card-intro">
              Nothing found? Ask a payer directly with the card numbers.
            </div>
            {discoveries.length > 0 && (
              <div className="cv-card-body cd-sent">
                {discoveries.map((d) => (
                  <button type="button" key={d.correlation_id} className="cd-sent-row" onClick={() => openDiscover(d.correlation_id)}>
                    <span className={`cv-chip is-${DISCOVERY_TONE[d.status] === "ok" ? "todo" : DISCOVERY_TONE[d.status] || "todo"}`}>
                      {d.status === "waiting" ? "Waiting" : d.status === "failed" ? "Refused" : "Answered"}
                    </span>
                    <PayerName id={d.payer_id} name={d.payer_name} />
                    <span className="cd-sent-when">{formatDateTime(d.sent_at)}</span>
                    <span className="cd-sent-info">{[d.policy_number && `Policy ${d.policy_number}`, d.member_id && `Member ID ${d.member_id}`].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </Pane>
      </CaseStep>

      <DiscoverCoverDrawer
        open={discover.open}
        onClose={closeDiscover}
        ctx={ctx}
        locked={locked}
        lockReason={lock.reason}
        initialMemberId={discover.memberId || result.memberIdOnFile}
        initialPolicyNumber={selectedNumber || ""}
        initialActiveId={discover.activeId}
        onAdopted={() => {
          closeDiscover();
          navigate("../prep");
        }}
      />

      <ChangePolicyModal
        open={!!pendingPolicy}
        {...policyChangeNames(selectedPolicy, pendingPolicy, caseMember)}
        onCancel={() => setPendingPolicy(null)}
        onConfirm={() => {
          applyPolicy(pendingPolicy);
          setPendingPolicy(null);
        }}
      />
    </>
  );
}
