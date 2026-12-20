import path from "node:path";

const sqliteName = ".codex-global-state.sqlite";
const legacyName = ".codex-global-state.json";
const keys = {
  assignments: "thread-project-assignments",
  membership: "thread-project-membership-host-ids",
  legacyProjects: "local-projects",
  mapping: "app-server-project-id-by-legacy-project-id-by-host",
  projectless: "projectless-thread-ids"
};
const unknown = { status: "unknown" };
const noEntry = { status: "no-entry" };
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = value => typeof value === "string" && value.trim().length > 0;
const own = (map, key) => map && Object.hasOwn(map, key) ? map[key] : undefined;

export function readDesktopProjects(DatabaseSync, home, filenames) {
  if (!filenames.includes(sqliteName)) {
    // Desktop's old JSON can lag behind its live state. Its existence alone
    // means NULL in the native DB isn't sufficient to prove no membership.
    return filenames.includes(legacyName) ? unknown : { status: "absent" };
  }
  const db = new DatabaseSync(path.join(home, sqliteName), { readOnly: true });
  try {
    db.exec("BEGIN");
    const columns = new Set(db.prepare("PRAGMA table_info(settings)").all().map(row => row.name));
    if (!["scope", "key", "value"].every(column => columns.has(column))) return unknown;
    const values = {};
    const get = db.prepare("SELECT value FROM settings WHERE scope = 'global' AND key = ?");
    for (const [field, key] of Object.entries(keys)) {
      const rows = get.all(key);
      if (rows.length > 1) return unknown;
      if (!rows.length) continue;
      try { values[field] = JSON.parse(rows[0].value); }
      catch { return unknown; }
      if (field === "projectless" ? !Array.isArray(values[field]) || !values[field].every(identifier) : !record(values[field])) return unknown;
    }
    const localMappings = Object.entries(values.mapping ?? {}).filter(([host]) => host === "local" || host.startsWith("local:"));
    if (localMappings.some(([, mapping]) => !record(mapping))) return unknown;
    return { status: "read", ...values, localMappings: localMappings.map(([, mapping]) => mapping), projectless: new Set(values.projectless) };
  } finally { db.close(); }
}

export function desktopProjectForThread(desktop, threadId) {
  if (desktop?.status === "absent") return noEntry;
  if (desktop?.status !== "read") return unknown;
  const assignment = own(desktop.assignments, threadId);
  const localHost = own(desktop.membership, threadId);
  const projectless = desktop.projectless.has(threadId);
  if (assignment !== undefined) {
    if (projectless) return { status: "ambiguous" };
    if (localHost !== "local" || assignment?.projectKind !== "local" || !identifier(assignment.projectId)) return unknown;
    const legacyId = assignment.projectId;
    if (own(desktop.legacyProjects, legacyId)?.id !== legacyId) return unknown;
    const candidates = desktop.localMappings.map(mapping => own(mapping, legacyId)).filter(id => id !== undefined);
    if (!candidates.every(identifier)) return unknown;
    const ids = new Set(candidates);
    if (ids.size > 1) return { status: "ambiguous" };
    if (ids.size === 1) return { status: "assigned", id: candidates[0] };
    return unknown;
  }
  if (projectless && (localHost === undefined || localHost === "local")) return { status: "unassigned" };
  if (localHost !== undefined || !desktop.assignments) return unknown;
  return noEntry;
}
