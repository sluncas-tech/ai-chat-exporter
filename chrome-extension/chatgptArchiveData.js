/* Shared ChatGPT archive format. Browser scripts and the local server load this file. */
globalThis.AIChatGPTArchiveData = (() => {
  const limits = Object.freeze({ chunk: 1024 * 1024, payload: 64 * 1024 * 1024, raw: 24 * 1024 * 1024,
    pages: 400, messages: 20000, attachments: 256, attachment: 16 * 1024 * 1024 });
  const conversationId = id => typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id) &&
    !["constructor", "prototype"].includes(id);
  const projectId = id => typeof id === "string" && /^g-p-[a-f0-9]{32}$/i.test(id);
  const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const sensitiveKey = /^(?:authorization|bearer|cookies?|setcookie|headers?|.*token|apikey|password|csrf|accountid|userid|signature|signedurl|email|owner|deviceid|openaiaccountid|chatgptaccountid|statsigpayload|startcursor|endcursor)$/i;
  const cleanText = value => String(value)
    .replace(/(?:https?:\/\/|blob:|data:)[^\s<>"'\\\x60]+/gi, url => {
      if (/^(?:blob:|data:)/i.test(url)) return "[local reference removed]";
      const urlEnd = /[),.!;]+$/.exec(url)?.[0] || "";
      try {
        const parsed = new URL(url.slice(0, url.length - urlEnd.length));
        if (parsed.username || parsed.password || /(?:^|\.)(?:oaiusercontent\.com|blob\.core\.windows\.net)$/i.test(parsed.hostname) ||
            [...parsed.searchParams.keys()].some(key => /sig|token|credential|(?:^|-)key|auth|expires|policy/i.test(key)) ||
            /\/(?:backend-api|api)\/.+(?:download|auth|token)/i.test(parsed.pathname)) return "[access URL removed]" + urlEnd;
        return parsed.origin + parsed.pathname + urlEnd;
      } catch {
        return "[URL removed]" + urlEnd;
      }
    })
    .replace(/(?:^|(?<=[\s("'<>]))\/(?:backend-api|api)\/[^\s"'<>]+/gi, "[access URL removed]")
    .replace(/((?:file-service|sediment):\/\/[a-z0-9_-]+)\?[^\s"'<>)]*/gi, "$1")
    .replace(/(?:^|\n)[ \t]*(?:cookie|set-cookie|authorization|x-api-key)[ \t]*:[^\n]*/gi, "\n[authorization removed]")
    .replace(/\bBearer[ \t]+[A-Za-z0-9._~+/=-]+/gi, "[authorization removed]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, "[token removed]");

  function redact(value, maxLength = limits.raw) {
    let count = 0, characters = 0;
    function visit(input, depth) {
      if (++count > 750000 || depth > 64) throw new Error("ChatGPT archive data exceeds structural limits.");
      if (typeof input === "string") {
        characters += input.length;
        if (characters > maxLength) throw new Error("ChatGPT archive text exceeds its size limit.");
        return cleanText(input);
      }
      if (!input || typeof input !== "object") return input;
      if (Array.isArray(input)) return input.map(item => visit(item, depth + 1));
      const output = {};
      for (const [key, val] of Object.entries(input)) {
        if (!sensitiveKey.test(key.replace(/[^a-z0-9]/gi, "")) && !["__proto__", "constructor", "prototype"].includes(key)) {
          output[key] = visit(val, depth + 1);
        }
      }
      return output;
    }
    return visit(value, 0);
  }

  const projectFields = ["gizmo_id", "gizmo_type", "conversation_template_id"];
  const sidebarFailures = [
    "sidebar_project_missing", "sidebar_name_missing", "sidebar_name_conflict",
    "sidebar_access_denied", "sidebar_rate_limited", "sidebar_http_error",
    "sidebar_invalid_response", "sidebar_timeout", "sidebar_unavailable"
  ];

  function projectHistory(raw, routeProject) {
    const pages = raw?.scope === "paginated_active_history" && Array.isArray(raw.pages) ? raw.pages : [];
    const first = raw?.scope === "mapping_response" ? raw.graph : pages[0];
    if (!first || !projectFields.every(key => Object.hasOwn(first, key))) return { code: "history_project_fields_missing" };
    const { gizmo_id: id, gizmo_type: type, conversation_template_id: template } = first;
    // A continuation only contributes evidence for fields it actually contains.
    if (pages.slice(1).some(page => projectFields.some(key => Object.hasOwn(page, key) && page[key] !== first[key]) ||
        (page.project_id != null && page.project_id !== id))) return { code: "history_project_conflict" };
    if ((routeProject && routeProject !== id) || (first.project_id != null && first.project_id !== id) ||
        (type === "snorlax" && id !== template)) return { code: "history_project_conflict" };
    if (id === null && type === null && template === null) return { code: "confirmed_unassigned" };
    if (type !== "snorlax" || !projectId(id)) return { code: "history_project_type_unknown" };
    return { code: "verified_project_id", id };
  }

  function projectFor(raw, routeProject, name, sidebarStatus) {
    const history = projectHistory(raw, routeProject);
    const unknown = { projectStatus: "unknown", projectId: null, projectTitle: null, observedProjectId: history.id ?? null };
    if (history.code === "confirmed_unassigned") {
      return { ...unknown, projectStatus: "unassigned", projectResolution: history.code };
    }
    if (!history.id) return { ...unknown, projectResolution: history.code };
    const title = typeof name === "string" ? cleanText(name.slice(0, 512)).trim() : "";
    if (!title || sidebarFailures.includes(sidebarStatus)) {
      return { ...unknown, projectResolution: sidebarFailures.includes(sidebarStatus) ? sidebarStatus : "sidebar_name_missing" };
    }
    return { ...unknown, projectStatus: "assigned", projectId: history.id, projectTitle: title, projectResolution: "sidebar_project_verified" };
  }

  function sidebarProject(sidebar, id) {
    if (!Array.isArray(sidebar?.items)) return { status: "sidebar_invalid_response" };
    const matches = sidebar.items.filter(item => item?.gizmo?.gizmo?.id === id);
    if (!matches.length) return { status: "sidebar_project_missing" };
    const names = new Set(matches.flatMap(({ gizmo }) => [gizmo.display?.name, gizmo.gizmo.display?.name])
      .filter(name => typeof name === "string" && name.trim()).map(name => cleanText(name.trim().slice(0, 512))));
    if (names.size > 1) return { status: "sidebar_name_conflict" };
    if (!names.size) return { status: "sidebar_name_missing" };
    return { status: "sidebar_project_verified", title: [...names][0] };
  }

  async function lookupSidebarProject(id, { origin, resources, headers, signal, fetchImpl = globalThis.fetch }) {
    if (!projectId(id)) throw new Error("ChatGPT project ID is not verified.");
    const fallback = "/backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5";
    let observed;
    for (const resource of [...resources].reverse()) {
      try {
        const url = new URL(resource.name);
        if (url.origin !== origin || !/^\/backend-api\/gizmos\/(?:snorlax\/)?sidebar\/?$/.test(url.pathname)) continue;
        const count = url.searchParams.get("conversations_per_gizmo");
        const query = new URLSearchParams({ conversations_per_gizmo: /^(?:[0-9]|1[0-9]|20)$/.test(count ?? "") ? count : "5" });
        observed = url.pathname.replace(/\/$/, "") + "?" + query;
        break;
      } catch { /* Ignore unusable resource entries. */ }
    }
    let failure = { status: "sidebar_unavailable" };
    // A readable catalog gives more information than a later transport error.
    const evidence = { sidebar_name_missing: 2, sidebar_project_missing: 1 };
    const noteFailure = match => {
      if ((evidence[match.status] ?? 0) >= (evidence[failure.status] ?? 0)) failure = match;
    };
    for (const route of new Set([observed, fallback].filter(Boolean))) {
      signal.throwIfAborted();
      const timeout = AbortSignal.timeout(6000);
      try {
        const response = await fetchImpl(new URL(route, origin), { headers, credentials: "same-origin", redirect: "error", cache: "no-store",
          signal: AbortSignal.any([signal, timeout]) });
        if (response.status === 401 || response.status === 403) return { status: "sidebar_access_denied" };
        if (response.status === 429) return { status: "sidebar_rate_limited" };
        if (!response.ok) {
          noteFailure({ status: "sidebar_http_error" });
          continue;
        }
        let catalog;
        const reader = response.body.getReader(), chunks = [];
        let size = 0;
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 2 * 1024 * 1024) break;
            chunks.push(value);
          }
          if (size <= 2 * 1024 * 1024) catalog = JSON.parse(await new Blob(chunks).text());
        } catch { /* Report malformed or interrupted sidebar data without its content. */ }
        finally { await reader.cancel().catch(() => {}); }
        signal.throwIfAborted();
        const match = timeout.aborted ? { status: "sidebar_timeout" } : sidebarProject(catalog, id);
        if (match.status === "sidebar_project_verified" || match.status === "sidebar_name_conflict") return match;
        noteFailure(match);
      } catch {
        signal.throwIfAborted();
        noteFailure({ status: timeout.aborted ? "sidebar_timeout" : "sidebar_unavailable" });
      }
    }
    return failure;
  }

  function route(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !["chatgpt.com", "chat.openai.com"].includes(parsed.hostname) ||
          parsed.port || parsed.username || parsed.password) return null;
      const match = parsed.pathname.match(/^\/(?:g\/([^/]+)\/)?c\/([^/]+)\/?$/);
      if (!match || !conversationId(match[2])) return null;
      return { id: match[2], origin: parsed.origin, project: (match[1]?.match(/^(g-p-[a-f0-9]{32})(?:-|$)/i) || [])[1] || null };
    } catch { return null; }
  }

  function archiveSenderMismatch(sender, request, approved, extensionId) {
    if (!approved) return "no_authorization";
    if (request.archive !== true || request.runId !== approved.runId || request.transferId !== approved.transferId) return "run";
    if (sender.id !== extensionId) return "extension";
    if (sender.tab?.id !== approved.tabId) return "tab";
    if (sender.frameId !== 0) return "frame";
    if (!approved.documentId || sender.documentId !== approved.documentId) return "document";
    if (sender.documentLifecycle !== "active") return "lifecycle";
    if (sender.origin !== approved.origin) return "origin";
    // Chrome can keep sender.url at the document's initial URL after
    // pushState/replaceState. The tab snapshot carries its current route.
    const current = route(sender.tab.url);
    if (!current || current.origin !== approved.origin || current.id !== approved.id) return "conversation";
    return null;
  }

  function assetUrl(value, pageOrigin) {
    if (typeof value !== "string" || !value) return false;
    try {
      const url = new URL(value, pageOrigin);
      if (url.protocol === "data:") return /^data:(?:image|audio|video|application|text)\//i.test(value);
      if (url.protocol === "blob:") return url.origin === pageOrigin;
      return url.protocol === "https:" && !url.port && !url.username && !url.password &&
        (url.origin === pageOrigin || /(?:^|\.)(?:oaiusercontent\.com|blob\.core\.windows\.net)$/i.test(url.hostname));
    } catch { return false; }
  }

  return { limits, cleanText, redact, projectHistory, projectFor, lookupSidebarProject, route, archiveSenderMismatch, conversationId, projectId, digest, assetUrl };
})();
