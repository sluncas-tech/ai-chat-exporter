import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { splitSessionFiles } from "../src/utils/splitExport.js";

it("keeps raw events separate and archives visible and technical attachments", async () => {
  const raw = '{"type":"event_msg","payload":{"secret":"technical"}}\n';
  const session = { source: "Codex", id: "test", title: "Test", messages: [
    { role: "## You", blocks: [{ type: "text", text: "Question ![image](attachment:0)" }] },
    { role: "## Codex", blocks: [{ type: "tool_result", content: "technical ![shot](attachment:1)" }, { type: "text", text: "Answer" }] }
  ], attachments: [0, 1].map(i => ({ label: i + ".png", image: true, mime: "image/png" })) };
  const result = await splitSessionFiles(session, { includeResults: true, repliesOnly: true }, async () => new Blob(["same"], { type: "image/png" }), new Blob([raw]), new AbortController().signal);
  const files = new Map(result.files.map(f => [f.filename, f.content]));
  expect(files.get("test.md")).toContain("Question");
  expect(files.get("test.md")).toContain("Answer");
  expect(files.get("test.md")).not.toContain("technical");
  expect(files.get("test.md")).toContain("images/1-0.png");
  expect(new TextDecoder().decode(files.get("test.jsonl"))).toBe(raw);
  expect(result.duplicates).toBe(1);
  const manifest = JSON.parse(files.get("manifest.json"));
  expect(manifest.attachments[1].visible).toBe(false);
  expect(manifest.attachments[1].path).toBe(manifest.attachments[0].path);
  for (const entry of manifest.files) {
    const content = files.get(entry.path);
    const bytes = typeof content === "string" ? Buffer.from(content) : Buffer.from(content);
    expect(entry.size).toBe(bytes.length);
    expect(entry.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
  }
});

it("marks unavailable attachments and refuses missing raw data", async () => {
  const session = { source: "Codex", title: "Missing", messages: [{ role: "## You", blocks: [{ type: "text", text: "![image](attachment:0)" }] }], attachments: [{ label: "missing.png" }] };
  const signal = new AbortController().signal;
  const load = async () => { throw new Error("Missing"); };
  await expect(splitSessionFiles(session, {}, load, null, signal)).rejects.toThrow("raw snapshot");
  const result = await splitSessionFiles(session, {}, load, new Blob(["{}\n"]), signal);
  expect(result.failures).toHaveLength(1);
  expect(result.files[0].content).toContain("File unavailable");
  expect(JSON.parse(result.files.at(-1).content).attachments[0].status).toBe("unavailable");
});
