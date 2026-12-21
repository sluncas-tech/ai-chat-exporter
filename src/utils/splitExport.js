import { generateMarkdown } from "../generators/markdown.js";
import { sanitizeFilename } from "./download.js";
import { VERSION } from "../appConfig.js";

export function splitOptions(options) {
  return { ...options, includeThinking: false, includeTools: false, includeResults: false, repliesOnly: false, attachmentFolder: true };
}

async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
}
const bytesOf = content => typeof content === "string" ? new TextEncoder().encode(content) : content;
const json = value => JSON.stringify(value, null, 2) + "\n";

export async function splitSessionFiles(session, options, loadAttachment, raw, signal, layout = {}) {
  const source = layout.rawEntry && session.source === "ChatGPT" ? "chatgpt" : "codex";
  if ((source === "codex" && session.source !== "Codex") || (!(raw instanceof Blob) && !layout.rawEntry)) throw new Error("Split export requires a verified raw snapshot.");
  const stem = layout.stem ?? sanitizeFilename(session.title, "chat-export");
  let md = generateMarkdown(session, splitOptions(options));
  const files = [], entries = [], attachments = [], failures = [], images = new Map();
  let duplicates = 0;
  async function add(filename, content, role, hash) {
    signal.throwIfAborted();
    const bytes = bytesOf(content);
    entries.push({ path: filename, role, size: bytes.byteLength, sha256: hash || await digest(bytes) });
    files.push({ filename, content });
  }
  for (const [index, attachment] of (session.attachments || []).entries()) {
    signal.throwIfAborted();
    const reference = "attachment:" + index;
    const label = String(attachment.label || "attachment");
    const record = { index, reference, label, mime: attachment.mime || null, visible: md.includes("(" + reference + ")") };
    if (attachment.identity && layout.rawEntry) record.identity = attachment.identity;
    attachments.push(record);
    try {
      const blob = await loadAttachment(attachment, index, signal);
      if (!blob.size) throw new Error("Empty attachment");
      const bytes = await blob.arrayBuffer();
      const hash = await digest(bytes);
      const isImage = attachment.image || blob.type.startsWith("image/");
      let name = label.split(/[\\/]/).filter(Boolean).pop() || "attachment";
      name = name.replace(/[:*?"<>|\p{Cc}]/gu, "-").replace(/^\.+/, "").replace(/[. ]+$/, "").slice(-160) || "attachment";
      const ext = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif" }[blob.type];
      if (isImage && ext && !name.toLowerCase().endsWith(ext)) name = name.replace(/\.[^.]+$/, "") + ext;
      const basename = layout.attachmentName ? layout.attachmentName(index, name) : (index + 1) + "-" + name;
      const filename = isImage && images.has(hash) ? images.get(hash) : (isImage ? "images/" : "files/") + basename;
      if (isImage && images.has(hash)) duplicates++;
      else {
        await add(filename, bytes, isImage ? "image" : "attachment", hash);
        if (isImage) images.set(hash, filename);
      }
      record.path = filename;
      record.status = "saved";
      md = md.replaceAll("(" + reference + ")", "(<" + filename + ">)");
      if (blob.recovered) record.recovered = true;
    } catch (error) {
      signal.throwIfAborted();
      record.status = "unavailable";
      record.error = error.message;
      failures.push(label + ": " + error.message);
      md = md.replaceAll("(" + reference + ")", "(attachment-unavailable) [File unavailable]");
    }
  }
  await add(stem + ".md", md, "conversation");
  if (layout.rawEntry) entries.push(layout.rawEntry);
  else await add(stem + ".jsonl", await raw.arrayBuffer(), "raw");
  await add(stem + ".metadata.json", json({
    schema_version: 1, source, conversation_id: session.id || null, title: session.title,
    created_at: session.startedAt || null, updated_at: session.endedAt || null, exported_at: new Date().toISOString(),
    message_count: session.messages.filter(m => m.blocks.some(b => b.type === "text" && b.text?.trim())).length,
    project_id: session.projectId ?? null, project_title: session.projectTitle ?? null,
    project_status: session.projectStatus ?? "unknown", raw_format: source === "codex" ? "jsonl" : "json", exporter_version: VERSION,
    export_formats: { markdown: true, raw_data: true },
    ...(source === "codex" ? { history_status: "unknown", history_basis: "discovered rollout pages", raw_parts: session.rawParts || [],
      raw_normalization: "UTF-8 lines joined with LF" } : {
      ...session.history, observed_project_id: session.observedProjectId, project_resolution: session.projectResolution
    }),
    warnings: [...(session.warnings || []), ...failures]
  }), "metadata");
  files.sort((a, b) => Number(b.filename === stem + ".md") - Number(a.filename === stem + ".md"));
  files.push({ filename: "manifest.json", content: json({ schema_version: 1, files: entries, attachments }) });
  signal.throwIfAborted();
  return { files, failures, duplicates };
}
