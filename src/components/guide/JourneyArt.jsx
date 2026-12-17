export function HospitalArt() {
  return (
    <svg viewBox="0 0 160 120" aria-hidden="true">
      <ellipse className="f-sh" cx="80" cy="110" rx="62" ry="7" />
      <rect className="f-card s" x="28" y="40" width="104" height="66" rx="4" />
      <path className="f-soft s" d="M22 44 80 14l58 30z" />
      <rect className="f-acc" x="72" y="22" width="16" height="16" rx="2" />
      <path className="k-on" d="M80 25v10M75 30h10" strokeWidth="3" strokeLinecap="round" />
      <rect className="f-line" x="40" y="54" width="18" height="14" rx="2" />
      <rect className="f-line" x="102" y="54" width="18" height="14" rx="2" />
      <rect className="f-line" x="40" y="78" width="18" height="14" rx="2" />
      <rect className="f-line" x="102" y="78" width="18" height="14" rx="2" />
      <path className="f-soft s" d="M68 106V80a12 12 0 0 1 24 0v26" />
    </svg>
  );
}

export function ExchangeArt() {
  return (
    <svg viewBox="0 0 160 120" aria-hidden="true">
      <ellipse className="f-sh" cx="80" cy="110" rx="50" ry="7" />
      <path className="s" fill="none" d="M80 58 34 30M80 58l46-28M80 58 30 84M80 58l50 26M80 58v42" />
      <circle className="f-card s" cx="34" cy="30" r="9" />
      <circle className="f-card s" cx="126" cy="30" r="9" />
      <circle className="f-card s" cx="30" cy="84" r="9" />
      <circle className="f-card s" cx="130" cy="84" r="9" />
      <circle className="f-card s" cx="80" cy="100" r="7" />
      <circle className="f-soft s" cx="80" cy="58" r="30" />
      <circle className="f-acc" cx="80" cy="58" r="20" />
      <path className="k-on" d="M73 56v-4a7 7 0 0 1 14 0v4" fill="none" strokeWidth="3" />
      <rect className="f-on" x="70" y="56" width="20" height="13" rx="2" />
    </svg>
  );
}

export function PayerArt() {
  return (
    <svg viewBox="0 0 160 120" aria-hidden="true">
      <ellipse className="f-sh" cx="80" cy="110" rx="62" ry="7" />
      <path className="f-soft s" d="M24 40 80 14l56 26z" />
      <rect className="f-card s" x="30" y="40" width="100" height="10" rx="2" />
      <g className="f-card s">
        <rect x="38" y="50" width="12" height="46" />
        <rect x="62" y="50" width="12" height="46" />
        <rect x="86" y="50" width="12" height="46" />
        <rect x="110" y="50" width="12" height="46" />
      </g>
      <rect className="f-card s" x="26" y="96" width="108" height="10" rx="2" />
      <circle className="f-acc" cx="80" cy="30" r="9" />
      <path className="k-on" d="M76 26h8M76 30h8M78 26c5 0 5 7 0 7l5 4" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Envelope({ sealed, envRef }) {
  return (
    <svg ref={envRef} className={`hw-env${sealed ? " is-sealed" : ""}`} viewBox="0 0 56 42" aria-hidden="true">
      <rect className="f-card s" x="3" y="5" width="44" height="32" rx="4" />
      <path className="s" d="M4 8l21 16L46 8" fill="none" />
      <g className="hw-lock">
        <circle className="f-acc" cx="44" cy="31" r="10" />
        <path className="k-on" d="M40.5 30v-2.5a3.5 3.5 0 0 1 7 0V30" fill="none" strokeWidth="1.8" />
        <rect className="f-on" x="39" y="30" width="10" height="7" rx="1.5" />
      </g>
    </svg>
  );
}
