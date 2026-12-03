const DATA_KEYS = new Set(["data"]);

const kb = (base64) => Math.max(1, Math.round((String(base64).length * 3) / 4 / 1024));

const label = (key) =>
  String(key)
    .replace(/^value(?=[A-Z])/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();

const tail = (url) => String(url || "").split(/[/#]/).filter(Boolean).pop() || "extension";

const isCoding = (node) => node && typeof node === "object" && !Array.isArray(node) && "code" in node && ("system" in node || "display" in node) && Object.keys(node).every((k) => ["system", "code", "display", "version", "userSelected"].includes(k));

function codingText(c) {
  return [c.code, c.display && `(${c.display})`, c.system && `[${c.system}]`, c.version && `v${c.version}`].filter(Boolean).join(" ");
}

function walk(node, path, out) {
  if (node == null || node === "") return;
  if (typeof node !== "object") {
    out.push([path, String(node)]);
    return;
  }
  if (Array.isArray(node)) {
    if (node.length === 1) walk(node[0], path, out);
    else node.forEach((item, i) => walk(item, `${path} ${i + 1}`, out));
    return;
  }
  if (isCoding(node)) {
    out.push([path, codingText(node)]);
    return;
  }
  if (typeof node.url === "string" && Object.keys(node).some((k) => k.startsWith("value") || k === "extension")) {
    const name = `${path} > ${label(tail(node.url))}`;
    Object.entries(node).forEach(([k, v]) => {
      if (k !== "url") walk(v, k.startsWith("value") ? name : `${name} > ${label(k)}`, out);
    });
    return;
  }
  Object.entries(node).forEach(([k, v]) => {
    if (DATA_KEYS.has(k) && typeof v === "string" && v.length > 64) {
      out.push([`${path} > file`, `${kb(v)} KB, see Documents`]);
      return;
    }
    walk(v, path ? `${path} > ${label(k)}` : label(k), out);
  });
}

export function bundleResources(bundle) {
  if (!bundle || typeof bundle !== "object") return [];
  if (bundle.resourceType !== "Bundle") return [bundle];
  return (bundle.entry || []).map((e) => e?.resource).filter(Boolean);
}

export function resourceValues(resource) {
  const { resourceType, ...rest } = resource || {};
  const rows = [];
  walk(rest, "", rows);
  return { title: [resourceType || "Resource", resource?.id].filter(Boolean).join(" "), rows };
}

function entryValues(entry) {
  const group = resourceValues(entry?.resource || {});
  const extra = [];
  walk(Object.fromEntries(Object.entries(entry || {}).filter(([k]) => k !== "resource")), "entry", extra);
  return { ...group, rows: [...extra, ...group.rows] };
}

export function bundleValues(bundle) {
  const groups = bundle?.resourceType === "Bundle" ? (bundle.entry || []).filter((e) => e?.resource).map(entryValues) : bundleResources(bundle).map(resourceValues);
  if (bundle?.resourceType === "Bundle") {
    const head = Object.fromEntries(Object.entries(bundle).filter(([k]) => k !== "entry" && k !== "resourceType"));
    const rows = [];
    walk(head, "", rows);
    if (rows.length) groups.unshift({ title: "Bundle", rows });
  }
  return groups;
}

export function withoutData(node) {
  if (Array.isArray(node)) return node.map(withoutData);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [k, DATA_KEYS.has(k) && typeof v === "string" && v.length > 64 ? `<file, ${kb(v)} KB, see Documents>` : withoutData(v)]),
  );
}
