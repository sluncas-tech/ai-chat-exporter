import { afterEach, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Buffer } from "node:buffer";
import path from "node:path";
import { archiveChatGPT, prepareChatGPTArchive } from "../server/chatgptArchive.js";
import { chatGPTArchiveMiddleware } from "../server/chatgptArchiveApi.js";

const temp = [];
const signal = () => new AbortController().signal;
const first = "g-p-" + "a".repeat(32), second = "g-p-" + "b".repeat(32);
const workspace = "a".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");
const json = async filename => JSON.parse(await readFile(filename, "utf8"));
const provider = globalThis.AIChatGPTArchiveData;
const token = "synthetic-private-value";
async function fixture() {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "ace-web-"));
  temp.push(root);
  return root;
}
afterEach(async () => { for (const root of temp.splice(0)) await rm(root, { recursive: true, force: true }); });

function payload({ id = "test-chat", project = first, projectTitle = "Projekt Žluťoučký", title = "Příliš žluťoučký",
  data = "dGVzdCBhdHRhY2htZW50", owner = workspace } = {}) {
  const question = { id: "q", author: { role: "user" }, content: { parts: ["Příloha"] } };
  const hidden = { id: "h", author: { role: "system" }, content: { parts: ["Synthetic hidden message"] } };
  const reply = { id: "a", author: { role: "assistant" }, content: { parts: ["Odpověď"] } };
  const body = { conversation_id: id, gizmo_id: project, gizmo_type: project ? "snorlax" : null, conversation_template_id: project,
    current_node: "a", page_info: { has_previous_page: true, start_cursor: token }, messages: [reply],
    headers: { Authorization: token }, cookie: token, nested: { access_token: token,
      url: "https://example.test/download?sig=" + token } };
  return { id, workspace: owner, title, projectTitle, routeProject: project,
    raw: { scope: "paginated_active_history", pages: [body, { messages: [question, hidden], page_info: { has_previous_page: false } }] },
    messages: [{ id: "q", role: "## You", text: "[Příloha](attachment:0)" }, { id: "a", role: "## ChatGPT", text: "Odpověď" }],
    attachments: [{ label: "Příloha.txt", identity: hash(id + ":q:file"), mime: "text/plain", data }] };
}

it("uses the verified sidebar and history schema, distinguishes no project, and fails closed on conflicts", () => {
  const assigned = payload();
  const body = assigned.raw.pages[0];
  expect(prepareChatGPTArchive(assigned).session.projectStatus).toEqual("assigned");
  expect(prepareChatGPTArchive(payload({ project: null })).session.projectStatus).toEqual("unassigned");
  const missing = payload({ project: null });
  delete missing.raw.pages[0].gizmo_type;
  expect(prepareChatGPTArchive(missing).session.projectStatus).toEqual("unknown");
  const noCatalog = payload({ projectTitle: "" });
  expect(prepareChatGPTArchive(noCatalog).session.projectStatus).toEqual("unknown");
  expect(provider.projectFor({ scope: "mapping_response", graph: { ...body, gizmo_type: "gpt" } }, first, "A GPT").projectStatus).toEqual("unknown");
  expect(provider.projectFor({ scope: "mapping_response", graph: body, pages: [payload({ project: second }).raw.pages[0]] },
    second, "Projekt").projectResolution).toEqual("history_project_conflict");
  expect(() => prepareChatGPTArchive({ ...assigned, workspace: undefined })).toThrow(/metadata/);
  assigned.raw.pages.pop();
  expect(() => prepareChatGPTArchive(assigned)).toThrow(/incomplete/);
});

it("captures the original pagination bodies before selecting the active messages", async () => {
  const expected = payload().raw.pages;
  const seen = [];
  const result = await globalThis.ChatGPTConversationGraph.fetchActiveMessages("test-chat", {
    captureRaw: { maxRaw: provider.limits.raw }, maxPages: 2,
    fetchImpl: async (url) => {
      seen.push(url);
      return Response.json(expected[seen.length - 1]);
    }
  });
  expect(seen).toHaveLength(2);
  expect(result.raw).toEqual({ scope: "paginated_active_history", pages: expected });
  expect(result.messages.map(message => message.id)).toEqual(["q", "a"]);
  expect(provider.redact(result.raw).pages[1].messages[1].content.parts[0]).toBe("Synthetic hidden message");
});

function sevenPages() {
  const input = payload();
  const continuations = Array.from({ length: 5 }, (_, index) => ({
    messages: [{ id: "s" + index, author: { role: "system" }, content: { parts: ["Fixture"] } }],
    safe_urls: [], blocked_urls: [], page_info: { has_previous_page: true, start_cursor: "fixture-" + index }
  }));
  input.raw.pages.splice(1, 0, ...continuations);
  Object.assign(input.raw.pages[6], { safe_urls: [], blocked_urls: [] });
  return input;
}

it("preserves first-page project metadata across seven pages and reuses the known route without a resource timing entry", async () => {
  const input = sevenPages();
  const responses = input.raw.pages.values();
  const fetched = await globalThis.ChatGPTConversationGraph.fetchActiveMessages(input.id, {
    captureRaw: { maxRaw: provider.limits.raw }, maxPages: 7,
    fetchImpl: async () => Response.json(responses.next().value)
  });
  expect(fetched.pages).toBe(7);
  expect(fetched.projectId).toBe(first);
  expect(fetched.raw.pages[0]).toMatchObject({ gizmo_id: first, gizmo_type: "snorlax", conversation_template_id: first });
  expect(fetched.raw.pages.slice(1).every(page => !Object.hasOwn(page, "gizmo_id"))).toBe(true);
  const title = await provider.lookupSidebarProject(provider.projectHistory(fetched.raw, first).id, {
    origin: "https://chatgpt.com", resources: [], headers: { Accept: "application/json" }, signal: signal(),
    fetchImpl: async (url, options) => {
      expect(url.href).toBe("https://chatgpt.com/backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5");
      expect(options).toMatchObject({ credentials: "same-origin", redirect: "error", cache: "no-store" });
      return Response.json({ items: [{ gizmo: { gizmo: { id: first, display: { name: "Přesný název" } } }, owner: token }] });
    }
  });
  expect(title).toEqual({ status: "sidebar_project_verified", title: "Přesný název" });
  const result = prepareChatGPTArchive({ ...input, raw: fetched.raw, projectTitle: title.title, sidebarStatus: title.status });
  expect(result.session).toMatchObject({ projectStatus: "assigned", projectId: first, projectTitle: title.title });
  input.raw.pages[3].gizmo_id = null;
  expect(prepareChatGPTArchive(input).session.projectResolution).toBe("history_project_conflict");
});

it("keeps a known ID through an incomplete or unavailable catalog and preserves a previously assigned archive", async () => {
  const input = sevenPages();
  const root = await fixture();
  const loadName = options => provider.lookupSidebarProject(first, {
    origin: "https://chatgpt.com", resources: [], signal: signal(), ...options
  });
  const partial = await loadName({
    fetchImpl: async () => Response.json({ items: [{ gizmo: { gizmo: { id: second } } }], cursor: "fixture" })
  });
  expect(partial).toEqual({ status: "sidebar_project_missing" });
  const offline = await loadName({ fetchImpl: async () => { throw new Error(token); } });
  expect(offline).toEqual({ status: "sidebar_unavailable" });
  const unknown = { ...input, projectTitle: null, sidebarStatus: offline.status };
  const initial = await archiveChatGPT(root, unknown, signal());
  expect(initial.projectDiagnostic).toEqual({ status: "unknown", reason: "sidebar_unavailable" });
  expect(initial.saved[0]).toContain("Unknown project");
  const metadataName = input.title + ".metadata.json";
  expect(await json(path.join(root, initial.saved[0], metadataName))).toMatchObject({
    project_status: "unknown", project_id: null, observed_project_id: first, project_resolution: "sidebar_unavailable"
  });
  const corrected = await archiveChatGPT(root, input, signal());
  expect(corrected.saved[0]).toContain("Projekt Žluťoučký");
  expect(await readdir(path.join(root, "ChatGPT", "Unknown project"))).toEqual(["_project.json"]);
  expect((await archiveChatGPT(root, input, signal())).saved).toEqual(corrected.saved);
  await expect(archiveChatGPT(root, unknown, signal())).rejects.toThrow(/sidebar_unavailable.*stays in its existing project/);
  const assigned = await json(path.join(root, corrected.saved[0], metadataName));
  expect(assigned).toMatchObject({ project_id: first, project_resolution: "sidebar_project_verified" });
}, 20000);

it("consults the known sidebar when the observed catalog contains no usable project name", async () => {
  const requests = [];
  const result = await provider.lookupSidebarProject(first, {
    origin: "https://chatgpt.com", signal: signal(),
    resources: [{ name: "https://chatgpt.com/backend-api/gizmos/sidebar?conversations_per_gizmo=8" }],
    fetchImpl: async (url) => {
      requests.push(url.pathname);
      return Response.json({ items: [{ gizmo: {
        gizmo: { id: first, ...(requests.length > 1 ? { display: { name: "Známý projekt" } } : {}) }
      } }] });
    }
  });
  expect(requests).toEqual(["/backend-api/gizmos/sidebar", "/backend-api/gizmos/snorlax/sidebar"]);
  expect(result).toEqual({ status: "sidebar_project_verified", title: "Známý projekt" });
});

it("forwards only a bounded sidebar query and stops when access is denied", async () => {
  const requests = [];
  const result = await provider.lookupSidebarProject(first, {
    origin: "https://chatgpt.com", signal: signal(),
    resources: [
      { name: "https://chatgpt.com/backend-api/gizmos/sidebar?conversations_per_gizmo=8&other=" + token },
      { name: "https://example.test/backend-api/gizmos/snorlax/sidebar" }
    ],
    fetchImpl: async url => { requests.push(url.href); return new Response(null, { status: 403 }); }
  });
  expect(requests).toEqual(["https://chatgpt.com/backend-api/gizmos/sidebar?conversations_per_gizmo=8"]);
  expect(result).toEqual({ status: "sidebar_access_denied" });
});

it("stores redacted raw pages and a clean active Markdown, renames and moves stable IDs, and recovers attachments", async () => {
  const root = await fixture();
  const saved = input => archiveChatGPT(root, input, signal());
  const firstResult = await saved(payload());
  const firstPath = path.join(root, firstResult.saved[0]);
  const records = await readdir(firstPath);
  const stem = path.basename(firstPath);
  const raw = await readFile(path.join(firstPath, stem + ".json"), "utf8");
  expect(JSON.parse(raw).pages).toHaveLength(2);
  expect(raw).toContain("Synthetic hidden message");
  expect(raw).not.toContain(token);
  const md = await readFile(path.join(firstPath, stem + ".md"), "utf8");
  expect(md).not.toContain("Synthetic hidden message");
  expect(md).toContain("files/1-Příloha.txt");
  expect(records).toContain("manifest.json");
  expect((await saved(payload())).saved).toEqual(firstResult.saved);
  await expect(saved(payload({ projectTitle: "", title: "Unknown" }))).rejects.toThrow(/stays in its existing project/);
  await expect(saved(payload({ owner: "b".repeat(64) }))).rejects.toThrow(/workspace/);
  const renamed = await saved(payload({ projectTitle: "Nový projekt", title: "Nový název", data: null }));
  expect(renamed.saved).toEqual(["ChatGPT/Nový projekt/Nový název/"]);
  expect(renamed.recovered).toBe(1);
  const moved = await saved(payload({ project: second, projectTitle: "Další projekt", title: "Nový název", data: null }));
  expect(moved.saved).toEqual(["ChatGPT/Další projekt/Nový název/"]);
  const projectless = await saved(payload({ project: null, title: "Nový název", data: null }));
  expect(projectless.saved).toEqual(["ChatGPT/No project/Nový název/"]);
  const dir = path.join(root, projectless.saved[0]);
  const manifest = await json(path.join(dir, "manifest.json"));
  expect(manifest.attachments[0]).toMatchObject({ status: "saved", recovered: true });
  for (const entry of manifest.files) {
    const bytes = await readFile(path.join(dir, entry.path));
    expect(bytes.length).toBe(entry.size);
    expect(hash(bytes)).toEqual(entry.sha256);
  }
  expect(await readdir(path.join(root, "ChatGPT", "Nový projekt"))).toEqual(["_project.json"]);
}, 30000);

it("preserves a graph with alternate nodes and refuses to replace it with a narrower snapshot", async () => {
  const root = await fixture();
  const input = payload();
  input.raw = { scope: "mapping_response", graph: {
    ...input.raw.pages[0], current_node: "a", mapping: {
      q: { parent: null, message: { id: "q", author: { role: "user" }, content: { parts: ["Prompt"] } } },
      a: { parent: "q", message: { id: "a", author: { role: "assistant" }, content: { parts: ["Active"] } } },
      b: { parent: "q", message: { id: "b", author: { role: "assistant" }, content: { parts: ["Alternative"] } } }
    }
  } };
  const [saved] = (await archiveChatGPT(root, input, signal())).saved;
  const dir = path.join(root, saved);
  expect(await readFile(path.join(dir, input.title + ".json"), "utf8")).toContain("Alternative");
  await expect(archiveChatGPT(root, payload(), signal())).rejects.toThrow(/stronger archived copy/);
  await expect(archiveChatGPT(root + "/../escape", payload(), signal())).rejects.toThrow(/absolute path/);
  const alien = path.join(root, "alien");
  await mkdir(alien);
  await symlink(path.join(root, "ChatGPT"), path.join(alien, "ChatGPT"), "junction");
  await expect(archiveChatGPT(alien, payload(), signal())).rejects.toThrow(/junctions/);
}, 20000);

it("pairs on loopback with an exact origin, verifies chunks, resumes, commits once and revokes", async () => {
  const root = await fixture();
  let writes = 0;
  const api = chatGPTArchiveMiddleware({ save: async (target, input) => {
    expect(target).toEqual(root);
    expect(input.id).toBe("test-chat");
    writes++;
    return { saved: ["fixture"] };
  } });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end())).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const id = "a".repeat(32), origin = "chrome-extension://" + id, alien = "chrome-extension://" + "b".repeat(32);
  async function post(action, Origin, body, extra = {}) {
    const binary = Buffer.isBuffer(body);
    const response = await fetch(base + "/api/chatgpt-archive/v1/" + action, {
      method: "POST", headers: { ...(Origin ? { Origin } : {}), "x-ai-exporter": "chatgpt-archive-v1",
        "Content-Type": binary ? "application/octet-stream" : "application/json", ...extra },
      body: binary ? body : JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  }
  try {
    expect((await post("enable", "https://example.test", { root, extension: id })).status).toBe(403);
    const invitation = await post("enable", base, { root, extension: id });
    expect((await post("pair", alien, { code: invitation.data.code })).status).toBe(403);
    const paired = await post("pair", origin, { code: invitation.data.code });
    expect(paired.status).toBe(200);
    expect((await post("pair", origin, { code: invitation.data.code })).status).toBe(403);
    const bytes = Buffer.from(JSON.stringify(payload()));
    const spec = { size: bytes.length, sha256: hash(bytes) };
    const headers = { "x-archive-pair": paired.data.key, "x-archive-upload": randomUUID() };
    expect((await post("begin", undefined, spec, headers)).status).toBe(403);
    expect((await post("begin", alien, spec, headers)).status).toBe(403);
    expect((await post("begin", origin, spec, headers)).status).toBe(200);
    expect((await post("chunk", origin, bytes, { ...headers, "x-archive-index": "1" })).status).toBe(400);
    expect((await post("chunk", origin, bytes, { ...headers, "x-archive-index": "0" })).data.next).toBe(1);
    expect((await post("begin", origin, spec, headers)).data.next).toBe(1);
    expect((await post("chunk", origin, bytes, { ...headers, "x-archive-index": "0" })).status).toBe(200);
    expect((await post("commit", origin, {}, headers)).status).toBe(200);
    expect((await post("commit", origin, {}, headers)).status).toBe(200);
    expect(writes).toBe(1);
    const interrupted = { ...headers, "x-archive-upload": randomUUID() };
    expect((await post("begin", origin, spec, interrupted)).status).toBe(200);
    expect((await post("cancel", origin, {}, interrupted)).status).toBe(200);
    const corrupted = { ...headers, "x-archive-upload": randomUUID() };
    expect((await post("begin", origin, { ...spec, sha256: "c".repeat(64) }, corrupted)).status).toBe(200);
    expect((await post("chunk", origin, bytes, { ...corrupted, "x-archive-index": "0" })).status).toBe(200);
    expect((await post("commit", origin, {}, corrupted)).status).toBe(400);
    expect((await post("revoke", base, {})).status).toBe(200);
    expect((await post("begin", origin, spec, headers)).status).toBe(403);
    expect(await readdir(root)).toEqual([]);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}, 20000);
