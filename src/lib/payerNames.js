import { useEffect, useState } from "react";
import { api } from "../api";

export const names = new Map();
const pending = new Map();

export function lookup(code) {
  if (!pending.has(code)) {
    pending.set(
      code,
      api
        .getPayerById(code)
        .then((p) => {
          const name = p?.name || null;
          if (name) names.set(code, name);
          return name;
        })
        .catch(() => null),
    );
  }
  return pending.get(code);
}

export const given = (id, name) => (name && name !== id ? name : null);

export function payerLabel(id, name) {
  return given(id, name) || (id && names.get(id)) || id || "";
}

export function usePayerNames(rows) {
  const [, bump] = useState(0);
  const missing = [...new Set((rows || []).filter((r) => r?.payer_id && !given(r.payer_id, r.payer_name) && !names.has(r.payer_id)).map((r) => String(r.payer_id)))];
  const key = missing.join("|");

  useEffect(() => {
    if (!key) return;
    let live = true;
    Promise.all(key.split("|").map(lookup)).then(() => live && bump((n) => n + 1));
    return () => {
      live = false;
    };
  }, [key]);

  return payerLabel;
}

export function payerOption(id, name) {
  const label = payerLabel(id, name);
  return { value: id, label, hint: label !== id ? id : undefined };
}
