import { useEffect, useState } from "react";
import { given, lookup, names } from "../../lib/payerNames";

export default function PayerName({ id, name: givenName, fallback = "—", showCode = false }) {
  const name = given(id, givenName);
  const [resolved, setResolved] = useState(() => name || (id && names.get(id)) || null);

  useEffect(() => {
    if (name || !id || names.has(id)) return;
    let live = true;
    lookup(id).then((n) => live && n && setResolved(n));
    return () => {
      live = false;
    };
  }, [id, name]);

  const shown = name || resolved || (id && names.get(id));
  if (!shown && !id) return fallback;
  return (
    <span title={id || undefined}>
      {shown || id}
      {showCode && shown && id && shown !== id && <span className="payer-code">{id}</span>}
    </span>
  );
}
