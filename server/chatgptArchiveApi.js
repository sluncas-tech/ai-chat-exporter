import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { archiveChatGPT } from "./chatgptArchive.js";
import { checkDirectory, checkedFile } from "./archivePaths.js";
import { projectArchiveDirectory } from "./projectArchive.js";

const { limits, digest } = globalThis.AIChatGPTArchiveData;
const prefix = "/api/chatgpt-archive/v1/";
const code = () => randomBytes(24).toString("base64url");
const secret = (supplied, expected) => typeof supplied === "string" && /^[A-Za-z0-9_-]{32}$/.test(supplied) &&
  !!expected && timingSafeEqual(Buffer.from(supplied, "ascii"), Buffer.from(expected, "ascii"));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const pairTTL = 5 * 60 * 1000;
const uploadTTL = 2 * 60 * 1000;
const uuid = value => typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new Error("ChatGPT archive request is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export function chatGPTArchiveMiddleware({ save = archiveChatGPT } = {}) {
  let invitation, paired, upload;
  const receipts = new Map();

  async function cleanup(item) {
    if (!item) return;
    clearTimeout(item.timer);
    await checkDirectory(item.dir);
    await rm(item.dir, { recursive: true });
  }
  async function dropUpload() {
    const item = upload;
    if (!item) return;
    upload = undefined;
    item.abort.abort();
    clearTimeout(item.timer);
    if (!item.busy) await cleanup(item);
  }
  function renew(item) {
    clearTimeout(item.timer);
    item.timer = setTimeout(() => {
      if (upload === item) void dropUpload().catch(() => {});
    }, uploadTTL);
    item.timer.unref();
  }

  return async (req, res, next) => {
    if (!req.url.startsWith(prefix)) return next();
    const action = req.url.slice(prefix.length);
    const host = "127.0.0.1:" + req.socket.localPort;
    const origin = req.headers.origin;
    const send = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(data));
    };
    if (req.method !== "POST" || req.socket.localAddress !== "127.0.0.1" || req.headers.host !== host ||
        req.headers["x-ai-exporter"] !== "chatgpt-archive-v1") return send(403, { error: "Local ChatGPT archive access denied." });
    const control = ["enable", "revoke", "status"].includes(action);
    if (control ? origin !== "http://" + host : !/^chrome-extension:\/\/[a-p]{32}$/.test(origin ?? "")) {
      return send(403, { error: "Local ChatGPT archive origin denied." });
    }
    const isChunk = action === "chunk";
    if (req.headers["content-type"] !== (isChunk ? "application/octet-stream" : "application/json")) {
      return send(415, { error: "Unexpected ChatGPT archive content type." });
    }
    try {
      if (control) {
        const input = JSON.parse(await body(req, 4096));
        if (action === "status") return send(200, { paired: !!paired, protocol: 1 });
        if (action === "revoke") {
          invitation = paired = undefined;
          receipts.clear();
          await dropUpload();
          return send(200, { paired: false });
        }
        if (typeof input.extension !== "string" || !/^[a-p]{32}$/.test(input.extension)) throw new Error("Enter the installation ID shown in the extension.");
        const provider = await projectArchiveDirectory(input.root, "chatgpt", process.env.CODEX_HOME);
        paired = undefined;
        receipts.clear();
        await dropUpload();
        invitation = { origin: "chrome-extension://" + input.extension, root: path.dirname(provider), code: code(), expiry: Date.now() + pairTTL };
        return send(200, { code: invitation.code });
      }
      if (action === "pair") {
        const input = JSON.parse(await body(req, 4096));
        if (!invitation || origin !== invitation.origin || Date.now() > invitation.expiry || !secret(input.code, invitation.code)) {
          return send(403, { error: "Pairing was not approved or the code expired." });
        }
        paired = { origin, root: invitation.root, key: code() };
        invitation = undefined;
        return send(200, { key: paired.key, protocol: 1 });
      }
      const authorization = paired;
      if (!authorization || origin !== authorization.origin || !secret(req.headers["x-archive-pair"], authorization.key)) {
        return send(403, { error: "Pair this extension in the local app." });
      }
      const id = req.headers["x-archive-upload"];
      if (!uuid(id)) throw new Error("Invalid ChatGPT upload ID.");

      if (action === "begin") {
        const spec = JSON.parse(await body(req, 4096));
        if (!Number.isInteger(spec.size) || spec.size <= 0 || spec.size > limits.payload || !digest(spec.sha256)) {
          throw new Error("Invalid ChatGPT upload size or checksum.");
        }
        if (paired !== authorization) return send(403, { error: "Pairing was revoked." });
        const previous = receipts.get(id);
        if (previous) {
          if (previous.sha256 !== spec.sha256 || previous.size !== spec.size) throw new Error("ChatGPT upload identity was reused.");
          return send(200, { completed: true });
        }
        if (upload) {
          if (upload.id !== id || upload.size !== spec.size || upload.sha256 !== spec.sha256) return send(409, { error: "Another ChatGPT upload is active." });
          return send(200, { next: upload.chunks.length });
        }
        // Reserve before doing asynchronous filesystem work.
        const item = { id, size: spec.size, sha256: spec.sha256, chunks: [], received: 0, busy: true, abort: new AbortController() };
        upload = item;
        try {
          await checkDirectory(authorization.root);
          item.dir = await mkdtemp(path.join(authorization.root, ".chatgpt-upload-"));
          item.file = path.join(item.dir, "payload.json");
          item.abort.signal.throwIfAborted();
          renew(item);
          return send(200, { next: 0 });
        } catch (error) {
          if (upload === item) upload = undefined;
          if (item.dir) await cleanup(item);
          throw error;
        } finally { item.busy = false; }
      }
      if (action === "commit" && receipts.has(id)) return send(200, receipts.get(id).result);
      const item = upload;
      if (!item || item.id !== id) return send(409, { error: "This ChatGPT upload is no longer active." });
      if (action === "cancel") {
        await dropUpload();
        return send(200, { cancelled: true });
      }
      if (item.busy) return send(409, { error: "ChatGPT upload is busy. Retry shortly." });

      item.busy = true;
      renew(item);
      try {
        if (isChunk) {
          const index = Number(req.headers["x-archive-index"]);
          if (!Number.isInteger(index) || index < 0 || index > item.chunks.length) throw new Error("Out-of-order ChatGPT upload chunk.");
          const bytes = await body(req, limits.chunk);
          item.abort.signal.throwIfAborted();
          const hash = sha(bytes);
          if (index < item.chunks.length) {
            if (item.chunks[index] !== hash) throw new Error("A repeated ChatGPT chunk differs.");
            return send(200, { next: item.chunks.length });
          }
          if (bytes.length !== Math.min(limits.chunk, item.size - item.received) || !bytes.length) throw new Error("Invalid ChatGPT chunk length.");
          if (index) await checkedFile(item.file);
          else await checkDirectory(item.dir);
          await appendFile(item.file, bytes, { flag: index ? "a" : "ax", mode: 0o600 });
          item.chunks.push(hash);
          item.received += bytes.length;
          return send(200, { next: item.chunks.length });
        }
        if (action === "commit") {
          await body(req, 4096);
          if (item.received !== item.size) throw new Error("The ChatGPT upload is incomplete.");
          await checkedFile(item.file);
          const bytes = await readFile(item.file);
          if (bytes.length !== item.size || sha(bytes) !== item.sha256) throw new Error("The ChatGPT upload failed its checksum.");
          item.abort.signal.throwIfAborted();
          const result = await save(authorization.root, JSON.parse(bytes.toString("utf8")), item.abort.signal);
          if (paired === authorization) {
            receipts.set(id, { size: item.size, sha256: item.sha256, result });
            if (receipts.size > 64) receipts.delete(receipts.keys().next().value);
          }
          return send(200, result);
        }
        return send(404, { error: "Unknown ChatGPT archive operation." });
      } finally {
        item.busy = false;
        if (upload !== item || action === "commit") {
          if (upload === item) upload = undefined;
          await cleanup(item);
        }
      }
    } catch (error) {
      if (!res.headersSent) send(400, { error: error instanceof SyntaxError ? "Invalid ChatGPT archive JSON." : error.message });
    }
  };
}
