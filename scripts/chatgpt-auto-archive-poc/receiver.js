import assert from "node:assert/strict";
import { createServer } from "node:http";
import { archiveChatGPT } from "../../server/chatgptArchive.js";
import { chatGPTArchiveMiddleware } from "../../server/chatgptArchiveApi.js";

// Faults are selected through the test runner's IPC, outside the HTTP API.
assert.equal(typeof process.send, "function", "Start this receiver from run.js");
let beginFailures = 0;
let pauseCommit = false;
let release;
process.on("message", ({ failures, pause, resume }) => {
  if (resume) {
    release?.();
  } else {
    beginFailures = failures;
    pauseCommit = pause;
  }
  process.send({ type: "configured" });
});

const archive = chatGPTArchiveMiddleware({
  async save(root, input, signal) {
    if (pauseCommit) {
      process.send({ type: "before-save" });
      await new Promise(resolve => { release = resolve; });
      pauseCommit = false;
      signal.throwIfAborted();
    }
    return archiveChatGPT(root, input, signal);
  }
});

const server = createServer((req, res) => {
  const action = req.url.split("/").at(-1);
  if (action === "begin") {
    process.send({ type: "begin", at: Date.now() });
    if (beginFailures > 0) {
      beginFailures--;
      req.resume();
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Synthetic outage" }));
      return;
    }
  }
  res.once("finish", () => {
    if (action === "commit") process.send({ type: "commit", status: res.statusCode });
  });
  void archive(req, res, () => { res.writeHead(404).end(); });
});
server.listen(Number(process.argv[2]), "127.0.0.1", () => {
  process.send({ type: "listening", port: server.address().port });
});
