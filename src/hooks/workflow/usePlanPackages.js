import { useEffect, useState } from "react";
import { api } from "../../api";

const codeOf = (row) => String(row?.code ?? "").trim().toUpperCase();
const ownSpeciality = (row) => {
  const category = String(row?.category_code ?? "").trim().toUpperCase();
  return category !== "" && codeOf(row).startsWith(category);
};

export function ownSpecialityFirst(rows) {
  const groups = new Map();
  (rows || []).forEach((row) => groups.set(codeOf(row), [...(groups.get(codeOf(row)) || []), row]));
  return [...groups.values()].flatMap((list) => [...list].sort((a, b) => Number(ownSpeciality(b)) - Number(ownSpeciality(a))));
}

export function usePlanPackages(correlationId, { category = "", q = "", procedureType = "", flags = "", kind = "", parent = "", limit = 10, offset = 0 } = {}) {
  const [result, setResult] = useState({ key: null, rows: [], total: 0, error: null });
  const key = [correlationId, category, q, procedureType, flags, kind, parent, limit, offset].join("|");

  useEffect(() => {
    if (!correlationId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        api
          .getInsurancePlanBenefits(
            correlationId,
            {
              category: category || undefined,
              q: q || undefined,
              procedure_type: procedureType || undefined,
              flags: flags || undefined,
              kind: kind || undefined,
              parent: parent || undefined,
              limit,
              offset,
            },
            controller.signal,
          )
          .then((res) => setResult({ key, rows: ownSpecialityFirst(res?.benefits), total: res?.total ?? 0, error: null }))
          .catch((err) => err?.name !== "AbortError" && setResult({ key, rows: [], total: 0, error: err?.message || "Could not load the packages." }));
      },
      q ? 300 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [correlationId, category, q, procedureType, flags, kind, parent, limit, offset, key]);

  const loading = result.key !== key;
  return { loading, rows: loading ? [] : result.rows, total: result.total, error: loading ? null : result.error };
}
