import { readdir } from "node:fs/promises";
import path from "node:path";
import { desktopProjectForThread, readDesktopProjects } from "./codexDesktopProjects.js";

export async function readCodexIndex(home) {
  const filenames = await readdir(home);
  const versions = filenames.filter(name => /^state_\d+\.sqlite$/.test(name))
    .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]));
  const threads = new Map(), projects = new Map();
  const duplicateThreads = new Set(), duplicateProjects = new Set();
  const index = { threads, projects, duplicateThreads, duplicateProjects };
  if (!versions.length) return index;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(home, versions[0]), { readOnly: true });
  try {
    db.exec("BEGIN");
    const columns = table => new Set(db.prepare("PRAGMA table_info(" + table + ")").all().map(row => row.name));
    const threadColumns = columns("threads"), projectColumns = columns("projects");
    const fields = ["id", "name", "title", "source", "thread_source", "agent_path", "project_id"].filter(c => threadColumns.has(c));
    if (threadColumns.has("id")) for (const row of db.prepare("SELECT " + fields.join(",") + " FROM threads").iterate()) {
      if (threads.has(row.id)) duplicateThreads.add(row.id);
      row.displayTitle = row.name?.trim() || (!threadColumns.has("name") && row.title?.length < 200 && !row.title.includes("\n") ? row.title : "");
      threads.set(row.id, row);
    }
    if (projectColumns.has("id") && projectColumns.has("name")) {
      for (const row of db.prepare("SELECT id, name FROM projects").iterate()) {
        if (projects.has(row.id)) duplicateProjects.add(row.id);
        projects.set(row.id, row.name);
      }
    }
  } finally { db.close(); }

  try {
    index.desktop = readDesktopProjects(DatabaseSync, home, filenames);
  } catch {
    // An unavailable Desktop index must not hide normal exports or turn an
    // unresolved Desktop membership into a confirmed NULL.
    index.desktop = { status: "unknown" };
  }
  return index;
}

const withoutProject = projectStatus => ({ projectId: null, projectTitle: null, projectStatus });

export function projectForThread(index, id) {
  if (!index || !id) return withoutProject("unknown");
  const nativeId = index.threads.get(id)?.project_id;
  const desktop = desktopProjectForThread(index.desktop, id);
  const hasNativeId = typeof nativeId === "string" && nativeId.length > 0;
  if (index.duplicateThreads.has(id) || index.duplicateProjects.has(nativeId) || index.duplicateProjects.has(desktop.id) ||
      desktop.status === "ambiguous" || (hasNativeId &&
        (desktop.status === "unassigned" || (desktop.status === "assigned" && desktop.id !== nativeId)))) {
    return withoutProject("ambiguous");
  }

  const projectId = hasNativeId ? nativeId : desktop.id;
  if (projectId && index.projects.has(projectId)) {
    return { projectId, projectTitle: index.projects.get(projectId) || "Untitled project", projectStatus: "assigned" };
  }
  if (projectId) return withoutProject("unknown");
  if (desktop.status === "unassigned" || (desktop.status === "no-entry" && nativeId === null)) {
    return withoutProject("unassigned");
  }
  return withoutProject("unknown");
}
