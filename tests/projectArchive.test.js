import { afterEach, expect, it, vi } from "vitest";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createLocalSessions, localSessionsMiddleware } from "../server/localSessions.js";
import * as archivePaths from "../server/archivePaths.js";

const fixtures = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of fixtures.splice(0)) await rm(dir, { recursive: true, force: true });
});

const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const json = async filename => JSON.parse(await readFile(filename, "utf8"));
const signal = () => new AbortController().signal;
const user = (...parts) => ({ type: "response_item", payload: { type: "message", role: "user", content: parts } });

async function fixture({ legacy = false } = {}) {
  const base = await mkdtemp(path.join(await realpath(tmpdir()), "ace-"));
  fixtures.push(base);
  const home = path.join(base, "src"), root = path.join(base, "archive"), sessions = path.join(home, "sessions");
  await mkdir(sessions, { recursive: true });
  await mkdir(root);
  const dbPath = path.join(home, "state_5.sqlite");
  function sql(statement, ...params) {
    const db = new DatabaseSync(dbPath);
    try { return params.length ? db.prepare(statement).run(...params) : db.exec(statement); }
    finally { db.close(); }
  }
  sql(legacy ? "CREATE TABLE threads(id TEXT, name TEXT)" :
    "CREATE TABLE projects(id TEXT, name TEXT); CREATE TABLE threads(id TEXT, name TEXT, project_id TEXT)");
  function addProject(key, name) { sql("INSERT INTO projects VALUES (?, ?)", key, name); }
  async function rollout(n, records) {
    await writeFile(path.join(sessions, "rollout-" + id(n) + ".jsonl"),
      [{ type: "session_meta", payload: { id: id(n) } },
        user({ type: "input_text", text: "Příliš žluťoučký kůň" }), ...records].map(row => JSON.stringify(row)).join("\n") + "\n");
  }
  async function chat(n, name, project, ...records) {
    if (name) {
      if (legacy) sql("INSERT INTO threads VALUES (?, ?)", id(n), name);
      else sql("INSERT INTO threads VALUES (?, ?, ?)", id(n), name, project);
    }
    await rollout(n, records);
  }
  function desktopSettings(values) {
    const db = new DatabaseSync(path.join(home, ".codex-global-state.sqlite"));
    try {
      db.exec("CREATE TABLE IF NOT EXISTS settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope,key))");
      const upsert = db.prepare("INSERT OR REPLACE INTO settings VALUES ('global',?,?)");
      for (const [key, value] of Object.entries(values)) upsert.run(key, JSON.stringify(value));
    } finally { db.close(); }
  }
  const store = createLocalSessions({ codexHome: home });
  return { base, home, root, sessions, store, sql, addProject, chat, rollout, desktopSettings,
    run: (...numbers) => store.archive(root, numbers.map(id), {}, signal()),
    locate: relative => path.join(root, relative) };
}

async function verify(dir) {
  const manifest = await json(path.join(dir, "manifest.json"));
  for (const { path: relative, sha256, size } of manifest.files) {
    const bytes = await readFile(path.join(dir, relative));
    expect(bytes.length).toBe(size);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
  }
  return manifest;
}

it("archives Unicode names, handles Windows names and case-insensitive collisions, and updates in place", async () => {
  const f = await fixture();
  f.addProject("p1", "Žluťoučký projekt. ");
  f.addProject("p2", "ŽLUŤOUČKÝ PROJEKT");
  await f.chat(1, "CON.txt", "p1");
  await f.chat(2, "Dotaz: proč? .", "p2");
  const provider = f.locate("Codex");
  await mkdir(path.join(provider, "žluťoučký projekt"), { recursive: true });
  await writeFile(path.join(provider, "žluťoučký projekt", "cizí.txt"), "keep");
  const first = await f.run(1, 2);
  expect(first.saved).toEqual(["Codex/Žluťoučký projekt (2)/_CON.txt/", "Codex/ŽLUŤOUČKÝ PROJEKT (3)/Dotaz- proč-/"]);
  expect((await f.run(1, 2)).saved).toEqual(first.saved);
  const folder = f.locate(first.saved[0]);
  const manifest = await verify(folder);
  expect(manifest.files.find(file => file.role === "raw").path).toBe("_CON.txt.jsonl");
  expect(await readFile(path.join(folder, "_CON.txt.md"), "utf8")).toContain("Příliš žluťoučký kůň");
  expect(await json(path.join(folder, "_CON.txt.metadata.json"))).toMatchObject({
    project_id: "p1", project_title: "Žluťoučký projekt. ", conversation_id: id(1), project_status: "assigned"
  });
  expect(await readFile(path.join(provider, "žluťoučký projekt", "cizí.txt"), "utf8")).toBe("keep");
  expect(await readdir(provider)).toHaveLength(3);
}, 20000);

it("distinguishes confirmed NULL, missing rows, dangling IDs and the legacy index", async () => {
  const f = await fixture();
  await f.chat(1, "Bez projektu", null);
  await f.chat(2, "", null);
  await f.chat(3, "Referencovaný projekt chybí", "missing");
  const result = await f.run(1, 2, 3);
  expect(result.saved[0]).toContain("Codex/No project/");
  expect(result.saved[1]).toContain("Codex/Unknown project/");
  expect(result.saved[2]).toContain("Codex/Unknown project/");
  const legacy = await fixture({ legacy: true });
  await legacy.chat(4, "Starší chat");
  const [list] = await legacy.store.list("codex");
  expect(list).toMatchObject({ title: "Starší chat", projectId: null, projectStatus: "unknown" });
  expect((await legacy.run(4)).saved).toEqual(["Codex/Unknown project/Starší chat/"]);
}, 20000);

it("corrects a desktop-only project assignment on repeat export and preserves an unavailable attachment", async () => {
  const f = await fixture();
  f.addProject("native-project", "Správný projekt");
  const file = path.join(f.base, "Příloha.txt");
  await writeFile(file, "The original attachment");
  await f.chat(1, "První chat", null, user({ type: "input_file", url: pathToFileURL(file).href, filename: "Příloha.txt" }));
  await f.chat(2, "Druhý chat", null);
  const old = await f.run(1, 2);
  expect(old.saved).toEqual(["Codex/No project/První chat/", "Codex/No project/Druhý chat/"]);

  // Desktop's settings database currently stores the legacy project ID even
  // though the native threads table has a project_id column containing NULL.
  const assignment = { projectKind: "local", projectId: "desktop-project" };
  f.desktopSettings({
    "thread-project-assignments": { [id(1)]: assignment, [id(2)]: assignment },
    "thread-project-membership-host-ids": { [id(1)]: "local", [id(2)]: "local" },
    "local-projects": { "desktop-project": { id: "desktop-project", name: "Správný projekt" } },
    "app-server-project-id-by-legacy-project-id-by-host": { "local:fixture": { "desktop-project": "native-project" } },
    "projectless-thread-ids": []
  });
  await writeFile(path.join(f.home, ".codex-global-state.json"), JSON.stringify({ "projectless-thread-ids": [id(1)] }));
  await rm(file);
  const result = await f.run(1, 2);
  expect(result.saved).toEqual(["Codex/Správný projekt/První chat/", "Codex/Správný projekt/Druhý chat/"]);
  expect(result.recovered).toBe(1);
  expect(await readdir(f.locate("Codex/No project"))).toEqual(["_project.json"]);
  const dir = f.locate(result.saved[0]);
  const manifest = await verify(dir);
  const [attachment] = manifest.attachments;
  expect(attachment).toMatchObject({ status: "saved", recovered: true });
  expect(await readFile(path.join(dir, attachment.path), "utf8")).toBe("The original attachment");
  expect(await json(path.join(dir, "První chat.metadata.json"))).toMatchObject({
    project_id: "native-project", project_title: "Správný projekt", project_status: "assigned"
  });
  expect((await f.run(1, 2)).saved).toEqual(result.saved);
}, 20000);

it("distinguishes confirmed projectless chats from unresolved Desktop and legacy memberships", async () => {
  const f = await fixture();
  f.addProject("native", "Project");
  for (const n of [1, 2, 3, 4, 5]) await f.chat(n, "Chat " + n, null);
  await f.chat(6, "", null);
  await writeFile(path.join(f.home, ".codex-global-state.json"), JSON.stringify({ "projectless-thread-ids": [id(1)] }));
  expect((await f.store.list("codex")).every(chat => chat.projectStatus === "unknown")).toBe(true);
  f.desktopSettings({
    "thread-project-assignments": {
      [id(2)]: { projectKind: "local", projectId: "missing" },
      [id(3)]: { projectKind: "local", projectId: "legacy" },
      [id(4)]: { projectKind: "local", projectId: "legacy" }
    },
    "thread-project-membership-host-ids": { [id(2)]: "local", [id(3)]: "remote-host" },
    "local-projects": { legacy: { id: "legacy" } },
    "app-server-project-id-by-legacy-project-id-by-host": { "local:fixture": { legacy: "native" } },
    "projectless-thread-ids": [id(1)]
  });
  const byId = new Map((await f.store.list("codex")).map(chat => [chat.id, chat.projectStatus]));
  expect([1, 2, 3, 4, 5, 6].map(n => byId.get(id(n)))).toEqual([
    "unassigned", "unknown", "unknown", "unknown", "unassigned", "unknown"
  ]);
}, 20000);

it("keeps an existing archive when Desktop reports a conflict or the mapping becomes unverifiable", async () => {
  const f = await fixture();
  f.addProject("p1", "Projekt 1");
  f.addProject("p2", "Projekt 2");
  await f.chat(1, "Chat", "p1");
  const [saved] = (await f.run(1)).saved;
  const dir = f.locate(saved);
  const before = await verify(dir);
  f.desktopSettings({
    "thread-project-assignments": { [id(1)]: { projectKind: "local", projectId: "legacy" } },
    "thread-project-membership-host-ids": { [id(1)]: "local" },
    "local-projects": { legacy: { id: "legacy" } },
    "app-server-project-id-by-legacy-project-id-by-host": { "local:fixture": { legacy: "p2" } }
  });
  await expect(f.run(1)).rejects.toThrow(/Conflicting or duplicate project identity/);
  f.sql("UPDATE threads SET project_id=NULL WHERE id=?", id(1));
  f.desktopSettings({
    "app-server-project-id-by-legacy-project-id-by-host": { "local:fixture": { legacy: "p2" }, "local:another": { legacy: "p1" } }
  });
  await expect(f.run(1)).rejects.toThrow(/Conflicting or duplicate project identity/);
  f.desktopSettings({ "projectless-thread-ids": [id(1)] });
  await expect(f.run(1)).rejects.toThrow(/Conflicting or duplicate project identity/);
  f.desktopSettings({ "projectless-thread-ids": [], "app-server-project-id-by-legacy-project-id-by-host": {} });
  await expect(f.run(1)).rejects.toThrow(/archived chat stays in its existing project/);
  expect(await verify(dir)).toEqual(before);
  expect(await readdir(f.locate("Codex"))).toEqual(["Projekt 1"]);
}, 20000);

it("follows project and conversation names by ID, moves a chat, and leaves historical exports when the rollout is deleted", async () => {
  const f = await fixture();
  f.addProject("a", "Vývoj");
  f.addProject("b", "Jiný projekt");
  await f.chat(1, "Úkol", "a");
  await f.chat(2, "Starší úkol", "a");
  await f.run(1, 2);
  f.sql("UPDATE projects SET name=? WHERE id=?", "vývoj", "a");
  f.sql("UPDATE threads SET name=? WHERE id=?", "Nový úkol", id(1));
  expect((await f.run(1)).saved).toEqual(["Codex/vývoj/Nový úkol/"]);
  expect(await readdir(f.locate("Codex"))).toEqual(["vývoj"]);
  expect(await readdir(f.locate("Codex/vývoj"))).toEqual(expect.arrayContaining(["Nový úkol", "Starší úkol"]));
  expect(await json(f.locate("Codex/vývoj/_project.json"))).toMatchObject({ project_id: "a", title: "vývoj" });
  f.sql("UPDATE threads SET project_id=? WHERE id=?", "b", id(1));
  const result = await f.run(1);
  expect(result.saved).toEqual(["Codex/Jiný projekt/Nový úkol/"]);
  const dir = f.locate(result.saved[0]);
  const final = await verify(dir);
  expect(final.files.find(file => file.role === "conversation").path).toBe("Nový úkol.md");
  expect(await json(path.join(dir, "Nový úkol.metadata.json"))).toMatchObject({ project_id: "b" });
  expect(await readdir(f.locate("Codex/vývoj"))).not.toContain("Nový úkol");
  await rm(path.join(f.sessions, "rollout-" + id(1) + ".jsonl"));
  await expect(f.run(1)).rejects.toThrow(/no longer available/);
  expect(await verify(dir)).toEqual(final);
}, 20000);

it("recovers attachments by record identity, reports missing attachments, and retains older copies after reference removal", async () => {
  const f = await fixture();
  const file = path.join(f.base, "Příloha.txt");
  await writeFile(file, "Original content");
  const attached = user({ type: "input_file", url: pathToFileURL(file).href, filename: "Příloha.txt" });
  const missing = user({ type: "input_file", filename: "Příloha.txt" });
  await f.chat(1, "Přílohy", null, attached);
  const [saved] = (await f.run(1)).saved;
  const dir = f.locate(saved);
  await rm(file);
  await f.rollout(1, [missing, attached]);
  const updated = await f.run(1);
  expect(updated.recovered).toBe(1);
  expect(updated.failures).toHaveLength(1);
  const newer = await verify(dir);
  expect(newer.attachments).toMatchObject([
    { status: "unavailable" }, { status: "saved", recovered: true, path: "files/2-Příloha.txt" }
  ]);
  const md = await readFile(path.join(dir, "Přílohy.md"), "utf8");
  expect(md).toContain("(attachment-unavailable)");
  expect(md).toContain("(<files/2-Příloha.txt>)");
  expect(await readFile(path.join(dir, newer.attachments[1].path), "utf8")).toBe("Original content");
  await f.rollout(1, [missing]);
  await f.run(1);
  const retained = (await verify(dir)).attachments.find(item => item.status === "retained");
  expect(await readFile(path.join(dir, retained.path), "utf8")).toBe("Original content");
}, 20000);

it("rolls back a failed publish after moving the previous chat and renaming its project", async () => {
  const f = await fixture();
  f.addProject("p", "Projekt");
  await f.chat(1, "Chat", "p");
  await f.run(1);
  const archived = f.locate("Codex/Projekt/Chat");
  const before = await verify(archived);
  f.sql("UPDATE projects SET name=? WHERE id=?", "Přejmenovaný projekt", "p");
  f.sql("UPDATE threads SET name=? WHERE id=?", "Nový chat", id(1));
  const move = archivePaths.moveEntry;
  vi.spyOn(archivePaths, "moveEntry").mockImplementation((from, to) => {
    if (path.basename(from) === "chat" && path.basename(to) === "Nový chat") throw new Error("Injected publish failure");
    return move(from, to);
  });
  await expect(f.run(1)).rejects.toThrow("Injected publish failure");
  expect(await verify(archived)).toEqual(before);
  expect(await json(f.locate("Codex/Projekt/_project.json"))).toMatchObject({ title: "Projekt" });
  expect(await readdir(f.locate("Codex"))).toEqual(["Projekt"]);
  vi.restoreAllMocks();
  expect((await f.run(1)).saved).toEqual(["Codex/Přejmenovaný projekt/Nový chat/"]);
}, 20000);

it("blocks duplicate project and conversation IDs instead of choosing a folder", async () => {
  const f = await fixture();
  f.addProject("p", "Projekt");
  await f.chat(1, "Chat", "p");
  await f.run(1);
  const project = f.locate("Codex/Projekt");
  await cp(project, f.locate("Codex/Kopie"), { recursive: true });
  await expect(f.run(1)).rejects.toThrow(/Duplicate project/);
  await rm(f.locate("Codex/Kopie"), { recursive: true });
  await cp(path.join(project, "Chat"), path.join(project, "Jiný chat"), { recursive: true });
  await expect(f.run(1)).rejects.toThrow(/Duplicate conversation/);
}, 20000);

it("rejects traversal, junctions, unmanaged files and a manifest referencing outside its folder", async () => {
  const f = await fixture();
  await f.chat(1, "Chat", null);
  await expect(f.store.archive(path.join(f.base, "absent") + "/../archive", [id(1)], {}, signal())).rejects.toThrow(/absolute path/);
  await expect(f.store.archive(f.home, [id(1)], {}, signal())).rejects.toThrow(/outside Codex/);
  const provider = f.locate("Codex");
  const outside = path.join(f.base, "outside");
  await mkdir(outside);
  await symlink(outside, provider, "junction");
  await expect(f.run(1)).rejects.toThrow(/junctions/);
  expect(await readdir(outside)).toEqual([]);
  await rm(provider);
  await f.run(1);
  const dir = f.locate("Codex/No project/Chat");
  await writeFile(path.join(dir, "foreign.txt"), "Keep this");
  await expect(f.run(1)).rejects.toThrow(/unmanaged files/);
  expect(await readFile(path.join(dir, "foreign.txt"), "utf8")).toBe("Keep this");
  await rm(path.join(dir, "foreign.txt"));
  const file = path.join(dir, "manifest.json");
  const original = await json(file);
  original.files[0].path = "../../outside/file";
  await writeFile(file, JSON.stringify(original));
  await expect(f.run(1)).rejects.toThrow(/Invalid export path/);
  expect(await readdir(outside)).toEqual([]);
}, 20000);

it("limits long paths without splitting emoji and keeps distinct IDs behind truncated names", async () => {
  const f = await fixture();
  f.addProject("p", "Projekt " + "ž".repeat(160));
  await f.chat(1, "Nápad " + "😀".repeat(120), "p");
  await f.chat(2, "Nápad " + "😀".repeat(119) + "a", "p");
  const { saved } = await f.run(1, 2);
  expect(new Set(saved).size).toBe(2);
  expect(saved[0]).toContain("😀");
  for (const relative of saved) {
    const dir = f.locate(relative);
    const manifest = await verify(dir);
    expect(relative).not.toMatch(/[\uD800-\uDFFF]/u);
    for (const file of manifest.files) expect(path.join(dir, file.path).length).toBeLessThanOrEqual(240);
  }
}, 20000);

it("holds an exclusive archive lock across concurrent exporter instances", async () => {
  const f = await fixture();
  await f.chat(1, "Chat", null);
  const move = archivePaths.moveEntry;
  let entered, resume;
  const paused = new Promise(resolve => { entered = resolve; });
  const unpause = new Promise(resolve => { resume = resolve; });
  vi.spyOn(archivePaths, "moveEntry").mockImplementation(async (from, to) => {
    if (path.basename(from) === "chat") {
      entered();
      await unpause;
    }
    return move(from, to);
  });
  const exporting = f.run(1);
  try {
    await Promise.race([paused, exporting]);
    const second = createLocalSessions({ codexHome: f.home });
    await expect(second.archive(f.root, [id(1)], {}, signal())).rejects.toThrow(/archive is locked/);
  } finally {
    resume();
    await exporting;
  }
  expect(await readdir(f.locate("Codex"))).toEqual(["No project"]);
}, 20000);

it("serves batch archive requests through the local POST endpoint and rejects other pages", async () => {
  const f = await fixture();
  await f.chat(1, "První", null);
  await f.chat(2, "Druhý", null);
  const middleware = localSessionsMiddleware(f.store);
  async function post(origin) {
    let output;
    const req = {
      url: "/api/local-sessions/archive", method: "POST",
      headers: { host: "127.0.0.1:4179", origin, "x-ai-exporter": "local-sessions", "content-type": "application/json" },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ root: f.root, ids: [id(1), id(2)] })); }
    };
    const res = { statusCode: 200, setHeader() {}, on() {}, end(body) { output = JSON.parse(body); } };
    await middleware(req, res, () => { throw new Error("Wrong route"); });
    return { status: res.statusCode, output };
  }
  expect((await post("https://example.test")).status).toBe(403);
  expect(await readdir(f.root)).toEqual([]);
  expect(await post("http://127.0.0.1:4179")).toMatchObject({ status: 200, output: {
    saved: ["Codex/No project/První/", "Codex/No project/Druhý/"]
  } });
}, 20000);
