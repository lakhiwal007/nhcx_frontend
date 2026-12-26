import { useCallback, useEffect, useId, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CheckCircle2, Fingerprint, ScanFace, Eye } from "lucide-react";
import { api, markHandled } from "../../../api";
import { usePoll } from "../../../hooks/util/usePoll";
import { toast } from "../../../lib/toast";
import { captureFromDevice, sealAadhaar } from "../../../domain/biometric";
import { formatDateTime } from "../../../lib/format";
import RefreshButton from "../../ui/RefreshButton";
import CopyButton from "../../ui/CopyButton";
import ConfirmModal from "../../ui/ConfirmModal";

const METHODS = [
  { value: "FACE_AUTH", label: "Face", icon: ScanFace, hint: "The patient scans a code with the ABHA app on their phone." },
  { value: "FINGERPRINT", label: "Fingerprint", icon: Fingerprint, hint: "Fingerprint device here, or a pasted PID block." },
  { value: "IRIS", label: "Iris", icon: Eye, hint: "Iris device here, or a pasted PID block." },
];
const METHOD_WORD = { FACE_AUTH: "face", FINGERPRINT: "fingerprint", IRIS: "iris" };
const DEAD_TXN = /expired|not found|invalid transaction/i;
const DEVICE_PROMPT = { FINGERPRINT: "Finger on the device, then capture.", IRIS: "Ask the patient to look into the device, then capture." };
const TITLES = { Preauth: "Beneficiary verification", Discharge: "Discharge verification" };
const POLL_MS = 4000;

function sessionState(cycle) {
  const count = cycle.sessions.length;
  const limit = cycle.approved_sessions ?? cycle.max_sessions;
  const full = limit != null && count >= limit;
  const ended = !full && !!cycle.ended;
  const wait = !full && !ended && !!cycle.next_allowed_at && new Date(cycle.next_allowed_at) > new Date();
  const text = full
    ? `All ${limit} ${cycle.approved_sessions != null ? "approved " : ""}sessions recorded.`
    : ended
      ? "The course ended early."
      : wait
      ? `Next session from ${formatDateTime(cycle.next_allowed_at)}.`
      : "Scan at every session, on the day.";
  return { label: `${count} recorded`, tone: count ? "ok" : "warn", text, closed: full || ended || wait };
}

function cardState(card, pack) {
  if (pack) return sessionState(pack);
  const form = !card?.cyclic;
  const held = card?.current;
  if (held) return { label: "Verified", tone: "ok", text: `Verified by ${METHOD_WORD[held.auth_method] || "biometrics"} at ${formatDateTime(held.verified_at)}.` };
  if (card?.latest?.status === "verified") return { label: "Lapsed", tone: "warn", text: form ? "Verification lapsed. Verify again or use the consent form." : "Verification lapsed. A cyclic package needs a new scan." };
  return { label: "Not verified", tone: "warn", text: form ? "The consent form counts until verified." : "A cyclic package needs a scan." };
}

function ago(at) {
  const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  if (!(mins >= 0)) return null;
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return null;
}

function Verified({ held, who, readOnly, onAgain }) {
  const when = ago(held.verified_at);
  return (
    <div className="cv-card-body bio-done">
      <CheckCircle2 size={28} className="bio-done-icon" aria-hidden="true" />
      <div className="bio-done-text">
        <div className="bio-done-title">{who === "parent" ? "Parent" : "Patient"} verified{when ? ` ${when}` : ""}</div>
        <div className="cv-card-meta">
          By {METHOD_WORD[held.auth_method] || "biometrics"} at {formatDateTime(held.verified_at)}. The payer gets this with the next send.
        </div>
      </div>
      {!readOnly && (
        <button type="button" className="cv-link bio-done-again" onClick={onAgain}>
          Verify again
        </button>
      )}
    </div>
  );
}

function Steps({ steps, current }) {
  return (
    <ol className="bio-steps" aria-label="Steps">
      {steps.map((label, i) => (
        <li key={label} className={i < current ? "is-done" : i === current ? "is-current" : ""} aria-current={i === current ? "step" : undefined}>
          <span className="bio-step-dot">{i < current ? <CheckCircle2 size={12} aria-hidden="true" /> : i + 1}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function FacePanel({ ids, who, qrUrl, captured, aadhaar, mobile, setAadhaar, setMobile }) {
  return (
    <>
      <Steps steps={["Scan the code", "Enter Aadhaar and mobile", "Verify"]} current={captured ? 1 : 0} />
      <div className="bio-face">
        <div className="bio-qr">
          <QRCodeSVG value={qrUrl} size={240} level="M" marginSize={4} />
        </div>
        <div className="bio-face-text">
          <div className="cv-row-title">Ask the {who} to scan this with the ABHA app</div>
          <div className={`cv-row-sub bio-wait${captured ? " is-done" : ""}`} role="status">
            {captured ? (
              <>
                <CheckCircle2 size={14} aria-hidden="true" /> Scan finished. Enter the {who}'s details below.
              </>
            ) : (
              <>
                <span className="spinner bio-spinner" aria-hidden="true" /> Waiting for the scan to finish. This page checks on its own.
              </>
            )}
          </div>
        </div>
      </div>
      {captured && (
        <div className="cv-form-grid">
          <div className="cv-field-stack">
            <label className="cv-field-key" htmlFor={`${ids}-aadhaar`}>
              Aadhaar number
            </label>
            <input id={`${ids}-aadhaar`} className="cv-ctl cv-ctl-fill cv-mono" type="password" inputMode="numeric" autoComplete="off" maxLength={12} placeholder="12 digits" value={aadhaar} onChange={(e) => setAadhaar(e.target.value.replace(/\D/g, ""))} />
            <span className="cv-card-meta">Encrypted before it leaves this browser.</span>
          </div>
          <div className="cv-field-stack">
            <label className="cv-field-key" htmlFor={`${ids}-mobile`}>
              Aadhaar-linked mobile
            </label>
            <input id={`${ids}-mobile`} className="cv-ctl cv-ctl-fill cv-mono" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="10 digits" value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} />
          </div>
        </div>
      )}
    </>
  );
}

function DevicePanel({ ids, who, method, pid, setPid, capturing, captured, onDevice }) {
  return (
    <>
      <Steps steps={["Capture", "Verify"]} current={captured ? 1 : 0} />
      <div className="cv-row-title">{DEVICE_PROMPT[method].replace("patient", who)}</div>
      <div className="bio-device-row">
        <button type="button" className="cv-btn" disabled={capturing} onClick={onDevice}>
          {capturing ? "Looking for the device…" : captured ? "Capture again" : "Capture from the device"}
        </button>
        {capturing && <span className="cv-card-meta">Checking the device. Up to 20 seconds.</span>}
        {captured && !capturing && (
          <span className="bio-wait is-done" role="status">
            <CheckCircle2 size={14} aria-hidden="true" /> Captured from the device.
          </span>
        )}
        {!capturing && <CopyButton value={pid} label="Copy raw PID" />}
      </div>
      <details className="bio-paste" open={!!pid && !captured}>
        <summary className="cv-link">Paste a PID block from another machine instead</summary>
        <div className="cv-field-stack bio-paste-body">
          <label className="cv-field-key" htmlFor={`${ids}-pid`}>
            PID block from the device
          </label>
          <textarea id={`${ids}-pid`} className="cv-ctl cv-ctl-fill cv-textarea cv-mono bio-pid" rows={5} placeholder="<PidData>…</PidData>" value={pid} onChange={(e) => setPid(e.target.value)} />
        </div>
      </details>
    </>
  );
}

function Card({ caseId, stage, readOnly, onVerified, onCard, reload }) {
  const ids = useId();
  const [card, setCard] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [method, setMethod] = useState("FACE_AUTH");
  const [panel, setPanel] = useState(null);
  const [captured, setCaptured] = useState(false);
  const [deviceCaptured, setDeviceCaptured] = useState(false);
  const [aadhaar, setAadhaar] = useState("");
  const [mobile, setMobile] = useState("");
  const [pid, setPid] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [failed, setFailed] = useState(false);
  const [askAgain, setAskAgain] = useState(false);
  const [again, setAgain] = useState(false);
  const [pkgCode, setPkgCode] = useState(null);

  const load = useCallback(() => {
    return api
      .getBiometric(caseId, stage)
      .then((res) => {
        setCard(res);
        setLoadError(null);
        onCard?.(res);
      })
      .catch((err) => {
        markHandled(err);
        setLoadError(err?.message || "The verification could not be read.");
      });
  }, [caseId, stage, onCard]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, reload]);

  const attemptId = panel?.attempt?.id;
  const face = panel?.attempt?.auth_method === "FACE_AUTH";
  usePoll(
    (signal) =>
      api
        .captureBiometric(caseId, attemptId)
        .then((res) => !signal.aborted && res?.capture_status === "COMPLETE" && setCaptured(true))
        .catch((err) => {
          if (signal.aborted) return;
          markHandled(err);
          if (DEAD_TXN.test(err?.message || "")) {
            setFailed(true);
            setError("This code has expired. Get a new code to scan.");
          } else setError(err?.message || "The scan could not be checked. This page keeps trying.");
        }),
    { active: face && !captured && !failed ? attemptId : null, intervalMs: POLL_MS, immediate: false },
  );

  const reset = () => {
    setPanel(null);
    setAgain(false);
    setCaptured(false);
    setDeviceCaptured(false);
    setAadhaar("");
    setMobile("");
    setPid("");
    setError(null);
    setFailed(false);
  };

  const start = async () => {
    setBusy("start");
    setError(null);
    try {
      const res = await api.startBiometric(caseId, { stage, auth_method: method, ...(pack ? { package_code: pack.code } : {}) });
      setCaptured(false);
      setDeviceCaptured(false);
      setPid("");
      setFailed(false);
      setPanel(res);
    } catch (err) {
      markHandled(err);
      setError(err?.message || "The verification could not be started.");
      load();
    } finally {
      setBusy(null);
    }
  };

  const device = async () => {
    setBusy("device");
    setError(null);
    try {
      setPid(await captureFromDevice(panel.attempt.auth_method));
      setDeviceCaptured(true);
    } catch (err) {
      setDeviceCaptured(false);
      setError(err?.message || "The device did not capture.");
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setBusy("verify");
    setError(null);
    try {
      const body = face ? { aadhaar_encrypted: await sealAadhaar(panel.abha_public_key, aadhaar), mobile } : { pid };
      await api.verifyBiometric(caseId, panel.attempt.id, body);
      reset();
      await load();
      toast.success(card?.sessions ? "Session recorded" : card?.scan_parent ? "Parent verified" : "Patient verified");
      onVerified?.();
    } catch (err) {
      markHandled(err);
      setError(err?.message || "The verification failed.");
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  if (loadError && !card) {
    return (
      <section className="cv-card" aria-label={TITLES[stage]}>
        <div className="cv-card-head">
          <h2 className="cv-card-title">{TITLES[stage]}</h2>
        </div>
        <div className="cv-card-body">
          <div className="cv-notice is-warn">
            <div className="cv-notice-body">The verification could not be read: {loadError}</div>
            <div className="cv-notice-actions">
              <button type="button" className="cv-btn" onClick={load}>
                Retry
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }
  if (card?.waived) {
    return (
      <section className="cv-card" aria-label={TITLES[stage]}>
        <div className="cv-card-head">
          <h2 className="cv-card-title">{TITLES[stage]}</h2>
          <span className="cv-chip is-ok">Not needed</span>
        </div>
        <div className="cv-card-body">A newborn can't be verified by face, fingerprint or iris. Fill in the payer's Authentication Consent form instead.</div>
      </section>
    );
  }
  if (!card?.required) return null;

  const packs = card.sessions ? card.sessions.packages || [card.sessions] : [];
  const pack = packs.find((p) => p.code === pkgCode) || packs[0] || null;
  const state = cardState(card, pack);
  const title = card.sessions ? "Record a session" : TITLES[stage];
  const picked = METHODS.find((m) => m.value === method) || METHODS[0];
  const ready = panel ? (face ? captured && /^\d{12}$/.test(aadhaar) && /^\d{10}$/.test(mobile) : pid.trim().length > 0) : false;
  const working = !!busy;
  const parent = card.scan_parent || null;
  const who = parent ? "parent" : "patient";
  const held = !card.sessions && card.current ? card.current : null;
  const heldAgo = held ? ago(held.verified_at) : null;

  return (
    <section className="cv-card" aria-label={title}>
      <div className="cv-card-head">
        <h2 className="cv-card-title">{title}</h2>
        <span className={`cv-chip is-${state.tone}`}>{state.label}</span>
        {!(held && !panel) && <span className="cv-card-meta">{state.text}</span>}
        <RefreshButton iconOnly label="Refresh the verification" onClick={load} />
      </div>

      {error && (
        <div className="cv-card-body">
          <div className="cv-notice is-bad" role="alert">
            <div className="cv-notice-body">{error}</div>
            {failed && panel && !readOnly && (
              <div className="cv-notice-actions">
                <button type="button" className="cv-btn" disabled={working} onClick={start}>
                  {busy === "start" ? "Starting…" : face ? "Get a new code" : "Start over"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {parent && (
        <div className="cv-card-body">
          <div className="cv-notice is-info">
            <div className="cv-notice-body">
              Scan the parent whose card this is{parent.name ? `: ${parent.name}${parent.relation ? ` (${parent.relation})` : ""}` : ""}. A newborn cannot be scanned.
            </div>
          </div>
        </div>
      )}

      {held && !panel && !again && <Verified held={held} who={who} readOnly={readOnly} onAgain={() => setAskAgain(true)} />}

      {!readOnly && !panel && (!state.closed || packs.length > 1) && (!held || again) && (
        <div className="cv-card-body bio-start">
          {packs.length > 1 && (
            <div className="cv-field-stack">
              <span className="cv-field-key">Package</span>
              <div className="bio-methods" role="group" aria-label="Package">
                {packs.map((p) => (
                  <button key={p.code} type="button" className="cv-fchip bio-method" aria-pressed={pack?.code === p.code} onClick={() => setPkgCode(p.code)}>
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="cv-field-stack">
            <span className="cv-field-key">How to verify</span>
            <div className="bio-methods" role="group" aria-label="Verification method">
              {METHODS.map((m) => (
                <button key={m.value} type="button" className="cv-fchip bio-method" aria-pressed={method === m.value} onClick={() => setMethod(m.value)}>
                  <m.icon size={14} aria-hidden="true" /> {m.label}
                </button>
              ))}
            </div>
            <span className="cv-card-meta">{picked.hint.replace("patient", who)}</span>
          </div>
          <div className="cv-pane-action">
            <button type="button" className="cv-btn" disabled={working || state.closed} onClick={start}>
              {busy === "start" ? "Starting…" : card.sessions ? "Start the scan" : held ? "Start the new scan" : `Verify the ${who}`}
            </button>
          </div>
        </div>
      )}

      {panel && (
        <div className="cv-card-body bio-panel">
          <div className="cv-kv bio-method-line">
            <span>Method</span>
            <span>
              <picked.icon size={14} aria-hidden="true" /> {picked.label}
            </span>
          </div>
          {face ? (
            <FacePanel ids={ids} who={who} qrUrl={panel.qr_url} captured={captured} aadhaar={aadhaar} mobile={mobile} setAadhaar={setAadhaar} setMobile={setMobile} />
          ) : (
            <DevicePanel ids={ids} who={who} method={panel.attempt.auth_method} pid={pid} setPid={setPid} capturing={busy === "device"} captured={deviceCaptured} onDevice={device} />
          )}
          <div className="bio-actions">
            <button type="button" className="cv-btn is-primary" disabled={working || !ready} title={ready ? undefined : face ? "Scan, then enter Aadhaar and mobile." : "Capture from the device or paste the PID block first."} onClick={verify}>
              {busy === "verify" ? "Verifying…" : "Verify"}
            </button>
            <button type="button" className="cv-btn" disabled={working} onClick={reset}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <ConfirmModal
        open={askAgain}
        title="Already verified"
        confirmLabel="Verify again"
        cancelLabel="Keep it"
        onCancel={() => setAskAgain(false)}
        onConfirm={() => {
          setAskAgain(false);
          setAgain(true);
        }}
      >
        {held && (
          <p className="cv-card-meta">
            The {who} was verified by {METHOD_WORD[held.auth_method] || "biometrics"} {heldAgo || `at ${formatDateTime(held.verified_at)}`}. A new scan replaces it.
          </p>
        )}
      </ConfirmModal>
    </section>
  );
}

export function LapsedScan({ caseId, stage }) {
  const [card, setCard] = useState(null);
  const lapsed = !!card && !card.current && card.latest?.status === "verified";
  if (!caseId) return null;
  return (
    <div hidden={!lapsed} className="cv-drawer-note">
      <BiometricCard caseId={caseId} stage={stage} onCard={setCard} />
    </div>
  );
}

export default function BiometricCard({ caseId, stage, readOnly, onVerified, onCard, reload }) {
  if (!caseId) return null;
  return <Card key={`${caseId}-${stage}`} caseId={caseId} stage={stage} readOnly={readOnly} onVerified={onVerified} onCard={onCard} reload={reload} />;
}
