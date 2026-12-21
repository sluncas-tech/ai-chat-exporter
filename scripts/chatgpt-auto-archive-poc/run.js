import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { chats, chatUrl, collectInventory, fixture, fixtureSecret, needsExport, origin, projectTitle } from "./fixture.js";

const sourceExtension = fileURLToPath(new URL("../../chrome-extension", import.meta.url));
const parent = await realpath(process.env.CHATGPT_POC_OUTPUT || tmpdir());
const repo = await realpath(path.dirname(sourceExtension));
const relative = path.relative(repo, parent);
assert(relative && (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)),
  "Choose an output directory outside the repository");
const scratch = await mkdtemp(path.join(parent, "exporter-chatgpt-poc-"));
const archive = path.join(scratch, "archive");
const profile = path.join(scratch, "profile");
const extension = path.join(scratch, "extension");
const readJson = async file => JSON.parse(await readFile(file, "utf8"));
const say = message => console.log(message);
const source = fixture();
const manualPermission = process.argv.includes("--manual-permission");
const headed = manualPermission || process.argv.includes("--headed");
const manualLogin = process.argv.includes("--manual-login");
let context;
let receiver;

async function launch(extensionDir, headless = !headed) {
  const browser = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless, chromiumSandbox: true,
    args: [
      "--disable-extensions-except=" + extensionDir,
      "--load-extension=" + extensionDir,
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--no-proxy-server"
    ],
    serviceWorkers: "allow"
  });
  context = browser;
  browser.setDefaultTimeout(20000);
  await browser.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:" || (receiver && url.origin === "http://127.0.0.1:" + receiver.port)) {
      return route.continue();
    }
    return source.handle(route);
  });
  const worker = browser.serviceWorkers()[0] ??
    await browser.waitForEvent("serviceworker", { predicate: w => w.url().startsWith("chrome-extension://") });
  const id = await worker.evaluate(() => globalThis.chrome.runtime.id);
  assert.match(id, /^[a-p]{32}$/);
  const page = browser.pages()[0] ?? await browser.newPage();
  await page.goto("about:blank");
  return { page, id };
}

async function signIn(page) {
  await page.goto(origin + "/poc/login");
  if (manualLogin) {
    say("Click ‘Sign in to fixture’ in Chromium.");
  } else {
    await page.getByRole("button", { name: "Sign in to fixture" }).click();
  }
  await page.getByText("Fixture signed in", { exact: true }).waitFor({ timeout: manualLogin ? 180000 : 10000 });
  assert.equal(await sessionStatus(page), 200);
}

const sessionStatus = page => page.evaluate(async () => (await fetch("/api/auth/session", { cache: "no-store" })).status);

function messageFrom(child, type, timeout = 25000) {
  const listener = new AbortController();
  const timer = setTimeout(() => listener.abort(), timeout);
  return (async () => {
    try {
      for (;;) {
        const [message] = await once(child, "message", { signal: listener.signal });
        if (message.type === type) return message;
      }
    } finally { clearTimeout(timer); }
  })();
}

async function startReceiver(port = 0) {
  const child = fork(fileURLToPath(new URL("./receiver.js", import.meta.url)), [String(port)]);
  const events = [];
  child.on("message", event => events.push(event));
  receiver = { child, events };
  const ready = await messageFrom(child, "listening");
  receiver.port = ready.port;
}

async function killReceiver() {
  const { child } = receiver;
  receiver = undefined;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGKILL");
  await exited;
}

async function configure(fault) {
  const configured = messageFrom(receiver.child, "configured");
  receiver.child.send(fault);
  await configured;
}

async function control(action, body = {}) {
  const url = "http://127.0.0.1:" + receiver.port;
  const result = await fetch(url + "/api/chatgpt-archive/v1/" + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Origin: url, "Content-Type": "application/json", "X-AI-Exporter": "chatgpt-archive-v1" },
    body: JSON.stringify(body)
  });
  assert.equal(result.status, 200);
  return result.json();
}

async function pair(view, id, firstGrant = false) {
  const { code } = await control("enable", { extension: id, root: archive });
  await view.locator("details").filter({ has: view.locator("#archive-port") }).evaluate(details => { details.open = true; });
  await view.locator("#archive-port").fill(String(receiver.port));
  await view.locator("#archive-code").fill(code);
  if (firstGrant) say("Approve the fixture extension's loopback permission in Chromium.");
  await view.locator("#archive-pair").click();
  await view.getByText("Paired with the local ChatGPT archive.", { exact: false }).last()
    .waitFor({ timeout: firstGrant ? 180000 : 20000 });
  assert((await control("status")).paired);
}

async function openChat(page, id, chat) {
  await page.goto(chatUrl(chat));
  assert.equal(page.url(), chatUrl(chat));
  assert.equal(await page.title(), chat.title);
  const view = await context.newPage();
  await view.goto("chrome-extension://" + id + "/popup.html");
  return view;
}

async function startExport(view) {
  await view.locator("details").filter({ has: view.locator("#archive-mode") }).evaluate(details => { details.open = true; });
  await view.locator("#archive-mode").check();
  const choice = view.locator(".tab-select");
  await choice.first().waitFor();
  assert.equal(await choice.count(), 1);
  await choice.check();
  await view.locator("#export-btn").click();
}

async function completed(view, expected) {
  const terminal = view.locator("#status-panel .status-line").filter({ hasText: /Batch export sequence completed\.|Batch export failed:/ }).last();
  await terminal.waitFor({ timeout: 45000 });
  const status = await view.locator("#status-panel").innerText();
  assert.match(status, expected);
  assert(!status.includes(fixtureSecret));
}

async function assertSaved(chat) {
  const folder = path.join(archive, "ChatGPT", chat.project ? projectTitle : "No project", chat.title);
  const manifest = await readJson(path.join(folder, "manifest.json"));
  const metadata = await readJson(path.join(folder, chat.title + ".metadata.json"));
  assert.equal(metadata.conversation_id, chat.id);
  assert.equal(metadata.project_status, chat.project ? "assigned" : "unassigned");
  assert.equal(metadata.raw_page_count, 2);
  for (const entry of manifest.files) {
    const bytes = await readFile(path.join(folder, entry.path));
    assert.equal(bytes.length, entry.size);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256);
    assert(!bytes.includes(fixtureSecret));
  }
  assert.match(await readFile(path.join(folder, chat.title + ".md"), "utf8"), /Příliš žluťoučký kůň/);
  return manifest;
}

const hasPair = view => view.evaluate(async () => Boolean(await globalThis.AIChatGPTArchiveConnection.paired()));
const hasOffscreen = view => view.evaluate(async () =>
  (await globalThis.chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length === 1);

async function withOpenFile(file, run) {
  const lock = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "$f = [IO.File]::Open($env:CHATGPT_POC_LOCK_FILE, 'Open', 'Read', 'None'); " +
    "try { [Console]::WriteLine('ready'); [void][Console]::ReadLine() } finally { $f.Dispose() }"
  ], { env: { ...process.env, CHATGPT_POC_LOCK_FILE: file }, windowsHide: true });
  const lines = createInterface({ input: lock.stdout });
  const exited = once(lock, "exit");
  try {
    const [line] = await once(lines, "line", { signal: AbortSignal.timeout(10000) });
    assert.equal(line, "ready");
    await run();
  } finally {
    lock.stdin.end();
    await exited;
    lines.close();
  }
}

say("Synthetic artifacts: " + scratch);
say("Node " + process.version + ", Playwright " + (await readJson(new URL("./node_modules/playwright/package.json", import.meta.url))).version);
try {
  await mkdir(archive);
  await cp(sourceExtension, extension, { recursive: true });
  const manifestPath = path.join(extension, "manifest.json");
  const manifest = await readJson(manifestPath);

  const baseline = await launch(sourceExtension);
  const cdp = await context.newCDPSession(baseline.page);
  say("Unmodified extension loaded: " + (await cdp.send("Browser.getVersion")).product);
  await context.close();
  // The headless fixture uses a required host permission in the copy only.
  // The receiver still requires a fresh, root-bound pairing and authentic origin.
  if (!manualPermission) {
    manifest.host_permissions.push(...manifest.optional_host_permissions);
    delete manifest.optional_host_permissions;
    await writeFile(manifestPath, JSON.stringify(manifest));
  }

  let { page, id } = await launch(extension, !(headed || manualLogin));
  await page.goto(origin + "/poc/login");
  assert.equal(await sessionStatus(page), 401);
  await signIn(page);
  await startReceiver();
  let view = await openChat(page, id, chats[0]);
  assert(!await hasPair(view));
  await pair(view, id, manualPermission);
  assert(await hasPair(view));
  await context.close();

  const restarted = await launch(extension);
  assert.equal(restarted.id, id);
  page = restarted.page;
  await page.goto(origin + "/poc/login");
  assert.equal(await sessionStatus(page), 200);
  const inventory = await collectInventory(page);
  assert.deepEqual(inventory.map(({ id }) => id), chats.map(({ id }) => id));
  assert(inventory.some(chat => chat.archived) && inventory.some(chat => chat.project === null));
  source.inventoryFault("loop");
  await assert.rejects(collectInventory(page), /cursor/);
  source.inventoryFault("short");
  await assert.rejects(collectInventory(page), /count mismatch/);
  source.inventoryFault(null);
  const item = inventory[0];
  assert(needsExport(item, item));
  assert(!needsExport(item, item, true));
  assert(needsExport({ ...item, revision: "fixture-1" }, item, true));
  assert(needsExport({ ...item, project: null }, item, true));
  say("Fixture inventory (2 pages, 3 IDs), cursor/count failures and revision fallback passed");

  view = await openChat(page, id, chats[0]);
  assert(!await hasPair(view));
  assert((await control("status")).paired);
  await pair(view, id);
  const otherExtensionView = await context.newPage();
  await otherExtensionView.goto("chrome-extension://" + id + "/offscreen.html");
  const rejected = await otherExtensionView.evaluate(async url => {
    const chrome = globalThis.chrome;
    const [tab] = await chrome.tabs.query({ url });
    return chrome.runtime.sendMessage({
      action: "startExport", tabs: [tab.id], tabDetails: [{ id: tab.id, url }], options: { archive: true }
    });
  }, chatUrl(chats[0]));
  assert.match(rejected.error, /Start ChatGPT archive exports from the extension popup/);
  await otherExtensionView.close();
  say("Worker rejected a start request from a different extension page");
  let beginCount = 0;
  for (const [index, chat] of chats.entries()) {
    if (index) view = await openChat(page, id, chat);
    if (index === 0) {
      await configure({ failures: 2, pause: true });
      const paused = messageFrom(receiver.child, "before-save");
      await startExport(view);
      await paused;
      assert(await hasOffscreen(view));
      const attempts = receiver.events.filter(event => event.type === "begin");
      assert.equal(attempts.length, 3);
      assert(attempts[1].at - attempts[0].at >= 700 && attempts[2].at - attempts[1].at >= 1400);
      beginCount = 2;
      await configure({ resume: true });
    } else await startExport(view);
    await completed(view, /Saved the ChatGPT conversation in the local archive/);
    assert(!await hasOffscreen(view));
    await assertSaved(chat);
    assert.equal(receiver.events.filter(event => event.type === "commit" && event.status === 200).length, index + 1);
    assert.equal(receiver.events.filter(event => event.type === "begin").length, ++beginCount);
    await view.close();
  }
  say("Three ordered MV3 commits confirmed, with worker/offscreen and bounded 503 retry");

  const first = chats[0];
  const saved = await assertSaved(first);
  view = await openChat(page, id, first);
  source.wrongDocument(true);
  await startExport(view);
  await completed(view, /history could not be verified|history could not be loaded|could not be read/i);
  assert.equal(receiver.events.filter(event => event.type === "begin").length, beginCount);
  source.wrongDocument(false);
  await view.close();

  view = await openChat(page, id, first);
  const before = source.historyRequests();
  source.expire();
  assert.equal(await sessionStatus(page), 401);
  await startExport(view);
  await completed(view, /workspace could not be verified/);
  assert.equal(source.historyRequests(), before);
  assert.equal(receiver.events.filter(event => event.type === "begin").length, beginCount);
  await view.close();
  if (manualLogin && !headed) {
    await context.close();
    page = (await launch(extension, false)).page;
  }
  await signIn(page);
  view = await openChat(page, id, first);
  if (!await hasPair(view)) await pair(view, id);
  say("Wrong document and expired session stopped before upload; fixture sign-in restored access");

  const lockDir = path.join(archive, "ChatGPT", ".archive-lock");
  await mkdir(lockDir);
  try {
    await startExport(view);
    await completed(view, /archive is locked/);
    assert.deepEqual(await assertSaved(first), saved);
  } finally { await rmdir(lockDir); }
  await view.close();

  if (process.platform === "win32") {
    view = await openChat(page, id, first);
    const file = path.join(archive, "ChatGPT", projectTitle, first.title, "manifest.json");
    await withOpenFile(file, async () => {
      await startExport(view);
      await completed(view, /Batch export failed:/);
      assert.doesNotMatch(await view.locator("#status-panel").innerText(), /Saved the ChatGPT conversation/);
    });
    assert.deepEqual(await assertSaved(first), saved);
    await view.close();
    say("Windows exclusive file handle and archive lock preserved the previous snapshot");
  }

  view = await openChat(page, id, first);
  await configure({ pause: true });
  const interrupted = messageFrom(receiver.child, "before-save");
  await startExport(view);
  await interrupted;
  const port = receiver.port;
  await killReceiver();
  await completed(view, /Batch export failed:/);
  assert.deepEqual(await assertSaved(first), saved);
  assert((await readdir(archive)).some(name => name.startsWith(".chatgpt-upload-")));
  await startReceiver(port);
  assert(!(await control("status")).paired);
  assert(await hasPair(view));
  await view.close();

  view = await openChat(page, id, first);
  await startExport(view);
  await completed(view, /Pair this extension in the local app/);
  await view.close();
  view = await openChat(page, id, first);
  await pair(view, id);
  await startExport(view);
  await completed(view, /Saved the ChatGPT conversation in the local archive/);
  for (const chat of chats) await assertSaved(chat);
  await control("revoke");
  assert(!(await control("status")).paired);
  await view.close();
  view = await openChat(page, id, first);
  await startExport(view);
  await completed(view, /Pair this extension in the local app/);
  say("Server SIGKILL before archive save, failed stale pairing, same-ID recovery and revocation passed");
} finally {
  try { await context?.close(); }
  finally { if (receiver) await killReceiver(); }
}
