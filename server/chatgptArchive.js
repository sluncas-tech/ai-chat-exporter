import "../chrome-extension/chatgptArchiveData.js";
import "../chrome-extension/chatgptConversation.js";
import { saveProjectArchive } from "./projectArchive.js";

const { limits, redact, cleanText, projectFor, projectId, conversationId, digest } = globalThis.AIChatGPTArchiveData;
const graph = globalThis.ChatGPTConversationGraph;

function date(seconds) {
  const ms = typeof seconds === "number" ? seconds * 1000 : NaN;
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : null;
}

export function prepareChatGPTArchive(input) {
  const { id, workspace, raw, title, routeProject, projectTitle, sidebarStatus, messages, attachments } = input ?? {};
  if (!conversationId(id) || !digest(workspace) || (routeProject != null && !projectId(routeProject)) ||
      typeof title !== "string" || !title.trim() || title.length > 512 || !Array.isArray(messages) ||
      !messages.length || messages.length > limits.messages || !Array.isArray(attachments) || attachments.length > limits.attachments) {
    throw new Error("Invalid ChatGPT archive metadata.");
  }
  const cleanRaw = redact(raw);
  if (!cleanRaw || !["paginated_active_history", "mapping_response"].includes(cleanRaw.scope)) throw new Error("Missing ChatGPT raw history.");
  let body, visible, fallback = false, pages = 1;
  if (cleanRaw.scope === "paginated_active_history") {
    const sourcePages = cleanRaw.pages;
    if (!Array.isArray(sourcePages) || !sourcePages.length || sourcePages.length > limits.pages ||
        sourcePages.some((p, index) => !Array.isArray(p?.messages) || p.messages.some(message => !conversationId(message?.id)) ||
          p.page_info?.has_previous_page !== (index < sourcePages.length - 1) ||
          (Object.hasOwn(p, "conversation_id") && p.conversation_id !== id))) throw new Error("The ChatGPT history pages are incomplete or inconsistent.");
    body = sourcePages[0];
    pages = sourcePages.length;
    const merged = graph.conversationFromPaginatedMessages(id, body, sourcePages.map(page => page.messages));
    visible = graph.activeMessages(merged);
    fallback = merged.__paginatedConversationPage.usedCurrentNodeFallback;
  } else {
    body = cleanRaw.graph;
    visible = graph.activeMessages(body);
  }
  if (body?.conversation_id !== id || !visible.length || visible.length !== messages.length ||
      messages.some((message, index) => message?.id !== visible[index].id || message?.role !== visible[index].role ||
        typeof message.text !== "string" || message.text.length > limits.raw)) throw new Error("The ChatGPT active branch could not be verified.");

  const rawText = JSON.stringify(cleanRaw);
  if (Buffer.byteLength(rawText) > limits.raw) throw new Error("ChatGPT raw history exceeds the archive limit.");
  const attachmentInfo = attachments.map(item => {
    if (!item || typeof item.label !== "string" || !item.label.trim() || item.label.length > 512 ||
        (item.identity != null && !digest(item.identity)) || (item.data != null &&
          (typeof item.data !== "string" || item.data.length > Math.ceil(limits.attachment / 3) * 4 ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data) || item.data.length % 4))) throw new Error("Invalid ChatGPT archive attachment.");
    const mime = typeof item.mime === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(item.mime) ? item.mime : "application/octet-stream";
    return { label: cleanText(item.label), identity: item.identity ?? null, mime, image: item.image === true,
      available: typeof item.data === "string" };
  });
  const session = {
    id, source: "ChatGPT", title: cleanText(title).trim(), startedAt: date(body.create_time), endedAt: date(body.update_time),
    ...projectFor(cleanRaw, routeProject, projectTitle, sidebarStatus), attachments: attachmentInfo,
    messages: messages.map(({ role, text }) => ({ role, blocks: [{ type: "text", text: cleanText(text) }] })),
    history: {
      history_status: fallback ? "active_chain_fallback" : "active_chain_verified",
      history_basis: "ChatGPT web response", markdown_scope: "active_branch",
      raw_scope: cleanRaw.scope, raw_page_count: pages, source_workspace: workspace,
      raw_redactions: ["authentication_fields", "access_urls", "sensitive_identifiers", "pagination_cursors"],
      source_url: "https://chatgpt.com/c/" + id
    }
  };
  if (!session.title) throw new Error("Missing ChatGPT conversation title.");
  return {
    session, workspace,
    writeRaw: write => write(rawText + "\n"),
    assertSafeUpdate(old) {
      if ((old.updated_at && (!session.endedAt || old.updated_at > session.endedAt)) ||
          messages.length < old.message_count ||
          (old.history_status === "active_chain_verified" && fallback) ||
          (old.raw_scope === "mapping_response" && cleanRaw.scope !== "mapping_response")) {
        throw new Error("This ChatGPT snapshot would replace a stronger archived copy.");
      }
    },
    loadAttachment: async (_, index) => {
      const current = attachmentInfo[index];
      if (!current.available) throw new Error("Source attachment is unavailable.");
      const bytes = Buffer.from(attachments[index].data, "base64");
      if (bytes.length > limits.attachment || bytes.toString("base64") !== attachments[index].data) {
        throw new Error("Invalid ChatGPT archive attachment bytes.");
      }
      return new Blob([bytes], { type: current.mime });
    }
  };
}

export async function archiveChatGPT(root, input, signal) {
  const source = prepareChatGPTArchive(input);
  const result = await saveProjectArchive({
    root, codexHome: process.env.CODEX_HOME, kind: "chatgpt", workspaceId: source.workspace,
    ids: [source.session.id], options: {}, signal, openSession: async () => source
  });
  return { ...result, projectDiagnostic: { status: source.session.projectStatus, reason: source.session.projectResolution } };
}
