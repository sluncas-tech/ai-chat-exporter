import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readFile, readdir, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { splitSessionFiles } from "../src/utils/splitExport.js";
import {
  archiveName, availableName, checkDirectory, checkedFile, checkLength, createDirectory, fold, inside, inspect, moveEntry, pathLimit, validName
} from "./archivePaths.js";

const projectMarker = "_project.json";
const manifestName = "manifest.json";
const json = value => JSON.stringify(value, null, 2) + "\n";
const keyFor = (status, id) => JSON.stringify([status, id]);
const contentHash = bytes => createHash("sha256").update(bytes).digest("hex");
const buckets = { unassigned: "No project", unknown: "Unknown project" };
const providers = { codex: { directory: "Codex", rawSuffix: ".jsonl" }, chatgpt: { directory: "ChatGPT", rawSuffix: ".json" } };

async function readJson(filename) {
  await checkedFile(filename);
  return JSON.parse(await readFile(filename, "utf8"));
}

function insertUnique(map, key, value, kind) {
  if (map.has(key)) throw new Error("Duplicate " + kind + " identity in the archive. Resolve the duplicate folders before exporting.");
  map.set(key, value);
}

async function scanArchive(provider, kind) {
  const projects = new Map(), chats = new Map();
  for (const project of await readdir(provider, { withFileTypes: true })) {
    if (!project.isDirectory() || !validName(project.name)) continue;
    const projectPath = path.join(provider, project.name);
    await checkDirectory(projectPath);
    const markerPath = path.join(projectPath, projectMarker);
    if (!await inspect(markerPath)) continue;
    let marker;
    try { marker = await readJson(markerPath); }
    catch (error) {
      if (error instanceof SyntaxError) continue; // An unrelated folder may use the same filename.
      throw error;
    }
    if (marker?.source !== kind) continue;
    const status = marker.project_status;
    if (marker.schema_version !== 1 || typeof marker.title !== "string" ||
        !(status === "assigned" ? typeof marker.project_id === "string" && marker.project_id : Object.hasOwn(buckets, status) && marker.project_id === null)) {
      throw new Error("Invalid project marker in the archive.");
    }
    const projectKey = keyFor(status, marker.project_id);
    insertUnique(projects, projectKey, { name: project.name, marker }, "project");
    for (const chat of await readdir(projectPath, { withFileTypes: true })) {
      if (chat.isSymbolicLink()) throw new Error("A managed archive project contains a symbolic link or junction.");
      if (!chat.isDirectory() || !validName(chat.name)) continue;
      const chatPath = path.join(projectPath, chat.name);
      await checkDirectory(chatPath);
      const metaNames = (await readdir(chatPath)).filter(name => /\.metadata\.json$/i.test(name));
      if (!metaNames.length) continue;
      if (metaNames.length !== 1) throw new Error("Ambiguous conversation metadata in the archive.");
      const meta = await readJson(path.join(chatPath, metaNames[0]));
      if (meta?.source !== kind) continue;
      if (meta.schema_version !== 1 || typeof meta.conversation_id !== "string" || !meta.conversation_id ||
          keyFor(meta.project_status, meta.project_id) !== projectKey) throw new Error("Invalid conversation metadata in the archive.");
      insertUnique(chats, meta.conversation_id, { project: project.name, status, name: chat.name, dir: chatPath, meta }, "conversation");
    }
  }
  return { projects, chats };
}

function filePath(dir, relative) {
  if (typeof relative !== "string") throw new Error("Invalid export path in the archive manifest.");
  const parts = relative.split("/");
  if (!parts.every(validName) || (parts.length !== 1 && (parts.length !== 2 || !["images", "files"].includes(parts[0])))) {
    throw new Error("Invalid export path in the archive manifest.");
  }
  const filename = path.join(dir, ...parts);
  checkLength(filename);
  return filename;
}

async function verifyFiles(dir, signal, rawSuffix) {
  const manifest = await readJson(path.join(dir, manifestName));
  if (manifest?.schema_version !== 1 || !Array.isArray(manifest.files) || !Array.isArray(manifest.attachments)) {
    throw new Error("Invalid archive manifest.");
  }
  const seen = new Set([fold(manifestName)]), expected = new Set([manifestName]), entries = new Map();
  for (const entry of manifest.files) {
    signal.throwIfAborted();
    const filename = filePath(dir, entry.path);
    if (seen.has(fold(entry.path))) throw new Error("Duplicate file paths in the archive manifest.");
    seen.add(fold(entry.path));
    expected.add(entry.path);
    entries.set(entry.path, entry);
    const info = await checkedFile(filename);
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(filename, { signal })) digest.update(chunk);
    if (entry.size !== info.size || entry.sha256 !== digest.digest("hex")) throw new Error("Archive file failed its integrity check: " + entry.path);
  }
  const actual = [];
  for (const name of await readdir(dir)) {
    if (["images", "files"].includes(name)) {
      const sub = path.join(dir, name);
      await checkDirectory(sub);
      const children = await readdir(sub);
      if (!children.length) throw new Error("Unmanaged empty folder in the conversation archive.");
      actual.push(...children.map(child => name + "/" + child));
    } else actual.push(name);
  }
  if (actual.length !== expected.size || actual.some(name => !expected.has(name))) {
    throw new Error("The archived conversation contains unmanaged files. Move them out of the conversation folder before exporting.");
  }
  const primary = (role, suffix) => {
    const matches = manifest.files.filter(entry => entry.role === role && /^[^/]+$/.test(entry.path) && entry.path.endsWith(suffix));
    if (matches.length !== 1) throw new Error("Missing or ambiguous primary files in the archive manifest.");
    return matches[0].path.slice(0, -suffix.length);
  };
  const stem = primary("conversation", ".md");
  if (stem !== primary("raw", rawSuffix) || stem !== primary("metadata", ".metadata.json")) throw new Error("Archive primary filenames do not match.");
  for (const attachment of manifest.attachments) {
    if (!["saved", "retained", "unavailable"].includes(attachment.status) ||
        (attachment.status !== "unavailable" && !["image", "attachment"].includes(entries.get(attachment.path)?.role))) {
      throw new Error("Invalid attachment reference in the archive manifest.");
    }
  }
  return { manifest, entries };
}

async function put(dir, relative, bytes) {
  const filename = filePath(dir, relative);
  const parent = path.dirname(filename);
  if (!await inspect(parent)) await createDirectory(parent);
  await checkDirectory(parent);
  await writeFile(filename, bytes, { flag: "wx", mode: 0o600 });
}

async function writeRawFile(dir, rawName, writeRaw, signal) {
  await checkDirectory(dir);
  const handle = await open(filePath(dir, rawName), "wx", 0o600);
  const digest = createHash("sha256");
  let size = 0;
  try {
    await writeRaw(async line => {
      signal.throwIfAborted();
      const bytes = Buffer.from(line, "utf8");
      for (let offset = 0; offset < bytes.length;) {
        const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset);
        if (!bytesWritten) throw new Error("Could not write the Codex raw snapshot.");
        offset += bytesWritten;
      }
      digest.update(bytes);
      size += bytes.length;
    });
  } finally { await handle.close(); }
  return { path: rawName, role: "raw", size, sha256: digest.digest("hex") };
}

async function previousBytes(entry, old) {
  const filename = filePath(old.dir, entry.path);
  await checkedFile(filename);
  const bytes = await readFile(filename);
  if (bytes.length !== entry.size || contentHash(bytes) !== entry.sha256) throw new Error("Archived attachment failed its integrity check.");
  return bytes;
}

async function stageConversation({ stage, target, stem, old, source, options, signal, rawSuffix }) {
  const previous = old ? await verifyFiles(old.dir, signal, rawSuffix) : null;
  const rawEntry = await writeRawFile(stage, stem + rawSuffix, source.writeRaw, signal);
  checkLength(path.join(target, stem + ".metadata.json"));
  const limit = Math.min(140, pathLimit - Math.max(stage.length, target.length) - "/images/".length);
  function attachmentName(prefix, name) {
    const ext = path.extname(name);
    const suffix = ext.length <= 12 && /^\.[a-z0-9]+$/i.test(ext) ? ext : "";
    const base = suffix ? name.slice(0, -suffix.length) : name;
    return archiveName(prefix + base, limit - suffix.length) + suffix;
  }
  const loadAttachment = async (attachment, index) => {
    try {
      const current = await source.loadAttachment(attachment, index);
      if (!current.size) throw new Error("Empty attachment");
      return current;
    } catch (error) {
      if (!attachment.identity || !previous) throw error;
      const matches = previous.manifest.attachments.filter(record => record.identity === attachment.identity && record.path);
      const current = matches.filter(record => record.status === "saved");
      const candidates = (current.length ? current : matches).map(record => previous.entries.get(record.path));
      if (!candidates.length || new Set(candidates.map(entry => entry.sha256)).size !== 1) throw error;
      const blob = new Blob([await previousBytes(candidates[0], old)], { type: attachment.mime || (attachment.image ? "image/unknown" : "") });
      blob.recovered = true;
      return blob;
    }
  };
  const exported = await splitSessionFiles(source.session, options, loadAttachment, null, signal, {
    stem, rawEntry, attachmentName: (index, name) => attachmentName((index + 1) + "-", name)
  });
  const resultManifest = JSON.parse(exported.files.pop().content);
  if (previous) {
    // Keep an earlier copy even when the new rollout no longer references it
    // or when the file at the original location now contains different bytes.
    const referenceKey = (record, entry) => JSON.stringify([record.identity, entry.sha256]);
    const newFiles = new Map(resultManifest.files.map(entry => [entry.path, entry]));
    const retained = new Set(resultManifest.attachments.filter(record => record.path)
      .map(record => referenceKey(record, newFiles.get(record.path))));
    const copied = new Map();
    for (const record of previous.manifest.attachments) {
      signal.throwIfAborted();
      if (!record.path) continue;
      const entry = previous.entries.get(record.path);
      const key = referenceKey(record, entry);
      if (retained.has(key)) continue;
      retained.add(key);
      if (!copied.has(record.path)) {
        const name = record.path.split("/")[0] + "/" + attachmentName("retained-" + (copied.size + 1) + "-", path.basename(record.path).replace(/^retained-\d+-/, ""));
        await put(stage, name, await previousBytes(entry, old));
        copied.set(record.path, name);
        resultManifest.files.push({ ...entry, path: name });
      }
      resultManifest.attachments.push({ identity: record.identity, label: record.label, mime: record.mime,
        visible: false, status: "retained", path: copied.get(record.path) });
    }
  }
  for (const file of exported.files) {
    const bytes = typeof file.content === "string" ? file.content : Buffer.from(file.content);
    await put(stage, file.filename, bytes);
  }
  await put(stage, manifestName, json(resultManifest));
  await verifyFiles(stage, signal, rawSuffix);
  return { failures: exported.failures, duplicates: exported.duplicates,
    recovered: resultManifest.attachments.filter(record => record.recovered).length };
}

async function verifyRelocation(from, to, signal) {
  await checkDirectory(from);
  for (const entry of await readdir(from, { withFileTypes: true })) {
    signal.throwIfAborted();
    const origin = path.join(from, entry.name), destination = path.join(to, entry.name);
    checkLength(destination);
    if (entry.isDirectory()) await verifyRelocation(origin, destination, signal);
    else await checkedFile(origin);
  }
}

async function updateConversation(provider, kind, source, options, signal) {
  const { session } = source;
  const { directory, rawSuffix } = providers[kind];
  const { projects, chats } = await scanArchive(provider, kind);
  const old = chats.get(session.id);
  if (old?.status === "assigned" && session.projectStatus === "unknown") {
    const diagnostic = kind === "chatgpt" ? " (" + session.projectResolution + ")" : "";
    throw new Error("The current project membership could not be verified" + diagnostic + ". The archived chat stays in its existing project.");
  }
  if (old && kind === "chatgpt") source.assertSafeUpdate(old.meta);
  const marker = { schema_version: 1, source: kind, project_id: session.projectId,
    project_status: session.projectStatus, title: session.projectTitle ?? buckets[session.projectStatus] };
  const project = projects.get(keyFor(session.projectStatus, session.projectId));
  const projectLimit = Math.min(64, Math.floor((pathLimit - provider.length - 32) / 3));
  const projectName = await availableName(provider, marker.title, projectLimit, project?.name);
  const priorProject = project && path.join(provider, project.name);
  const targetProject = path.join(provider, projectName);
  const chatLimit = Math.min(75, Math.floor((pathLimit - targetProject.length - 19) / 2));
  const chatName = await availableName(priorProject, session.title, chatLimit, old?.project === project?.name ? old?.name : undefined);
  const target = path.join(targetProject, chatName);

  await checkDirectory(provider);
  const workspace = await mkdtemp(path.join(provider, ".archive-"));
  const stage = path.join(workspace, "chat");
  const stagedProject = path.join(workspace, "project");
  const undo = [];
  let keepWorkspace = false, committed = false;
  const move = async (from, to) => {
    await moveEntry(from, to);
    undo.push(() => moveEntry(to, from));
  };
  try {
    await createDirectory(stage);
    const result = await stageConversation({ stage, target, stem: chatName, old, source, options, signal, rawSuffix });
    if (!priorProject) await createDirectory(stagedProject);
    const newMarker = path.join(priorProject ? workspace : stagedProject, projectMarker);
    await put(path.dirname(newMarker), projectMarker, json(marker));
    const renamed = priorProject && project.name !== projectName;
    if (renamed) await verifyRelocation(priorProject, targetProject, signal);
    const relative = filename => filename ? path.relative(provider, filename) : null;
    await put(workspace, "recovery.json", json({
      previous_project: relative(priorProject), destination_project: relative(targetProject),
      previous_chat: relative(old?.dir), destination_chat: relative(target)
    }));
    signal.throwIfAborted();

    if (renamed) {
      await move(priorProject, stagedProject);
      await move(stagedProject, targetProject);
    } else if (!priorProject) await move(stagedProject, targetProject);
    if (priorProject && project.marker.title !== marker.title) {
      await move(path.join(targetProject, projectMarker), path.join(workspace, "old-project.json"));
      await move(newMarker, path.join(targetProject, projectMarker));
    }
    if (old) await move(old.project === project?.name ? path.join(targetProject, old.name) : old.dir, path.join(workspace, "old-chat"));
    await move(stage, target);
    committed = true; // Cancellation applies to the next chat.
    return { ...result, workspace, saved: path.posix.join(directory, projectName, chatName) + "/" };
  } catch (error) {
    try { for (const rollback of undo.reverse()) await rollback(); }
    catch {
      keepWorkspace = true;
      const failure = new Error("Archive rollback was interrupted. The previous data is preserved under " + workspace + ". Keep the archive locked until it is recovered.", { cause: error });
      failure.keepLock = true;
      throw failure;
    }
    throw error;
  } finally {
    if (!committed && !keepWorkspace) await cleanWorkspace(workspace);
  }
}

async function cleanWorkspace(dir) {
  await checkDirectory(dir);
  await rm(dir, { recursive: true });
}

export async function projectArchiveDirectory(root, kind, codexHome) {
  if (typeof root !== "string" || !path.isAbsolute(root) || root.split(/[\\/]/).includes("..") ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(root)) || root.includes("\0")) throw new Error("Enter an absolute path to an existing local archive folder.");
  const archive = path.resolve(root);
  await checkDirectory(archive);
  const defaultHome = path.join(homedir(), ".codex");
  const sourceRoots = [defaultHome];
  if (codexHome && await inspect(codexHome)) sourceRoots.push(await realpath(codexHome));
  if (await inspect(defaultHome)) sourceRoots.push(await realpath(defaultHome));
  const provider = path.join(archive, providers[kind].directory);
  if (sourceRoots.some(source => inside(source, provider) || inside(provider, source))) {
    throw new Error("Choose an archive folder outside Codex's own storage.");
  }
  if (provider.length > 170) throw new Error("Choose an archive folder with a shorter path.");
  return provider;
}

export async function saveProjectArchive({ root, codexHome, ids, options, signal, openSession, kind = "codex", workspaceId }) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id || id.length > 200) ||
      new Set(ids).size !== ids.length) throw new Error("Choose a list of distinct chats.");
  const provider = await projectArchiveDirectory(root, kind, codexHome);
  signal.throwIfAborted();
  if (!await inspect(provider)) await createDirectory(provider);
  await checkDirectory(provider);
  const lock = path.join(provider, ".archive-lock");
  try { await createDirectory(lock); }
  catch (error) {
    if (await inspect(lock)) throw new Error("This archive is locked by another export or an interrupted update.");
    throw error;
  }

  const result = { saved: [], failures: [], warnings: [], duplicates: 0, recovered: 0 };
  let keepLock = false;
  try {
    if (kind === "chatgpt") {
      const marker = path.join(provider, "_workspace.json");
      if (await inspect(marker)) {
        const saved = await readJson(marker);
        if (saved.schema_version !== 1 || saved.workspace !== workspaceId) throw new Error("This ChatGPT archive belongs to another workspace.");
      } else {
        const contents = await readdir(provider);
        if (contents.some(name => name !== ".archive-lock")) throw new Error("An existing ChatGPT folder has no verified workspace.");
        await put(provider, "_workspace.json", json({ schema_version: 1, workspace: workspaceId }));
      }
    }
    for (const id of ids) {
      signal.throwIfAborted();
      try {
        const updated = await updateConversation(provider, kind, await openSession(id), options, signal);
        result.saved.push(updated.saved);
        result.failures.push(...updated.failures);
        result.duplicates += updated.duplicates;
        result.recovered += updated.recovered;
        try { await cleanWorkspace(updated.workspace); }
        catch {
          result.warnings.push("The export was saved. Its previous version could not be removed from " + updated.workspace + ".");
        }
      } catch (error) {
        keepLock = !!error.keepLock;
        if (!result.saved.length || signal.aborted) throw error;
        result.error = error.message;
        break;
      }
    }
    return result;
  } finally {
    if (!keepLock) {
      await checkDirectory(lock);
      await rmdir(lock);
    }
  }
}
