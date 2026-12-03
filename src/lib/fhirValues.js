const kb = (base64) => Math.max(1, Math.round((String(base64).length * 3) / 4 / 1024));

export function withoutData(node) {
  if (Array.isArray(node)) return node.map(withoutData);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === "data" && typeof v === "string" && v.length > 64 ? `<file, ${kb(v)} KB, see Documents>` : withoutData(v)]));
}
