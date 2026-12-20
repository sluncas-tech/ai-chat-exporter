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

  function projectName(sidebar, key) {
    if (!projectId(key) || !Array.isArray(sidebar?.items)) return null;
    const matches = sidebar.items.filter(item => item?.gizmo?.gizmo?.id === key);
    const title = matches[0]?.gizmo?.display?.name ?? matches[0]?.gizmo?.gizmo?.display?.name;
    return matches.length === 1 && typeof title === "string" && title.trim() ? cleanText(title.trim().slice(0, 512)) : null;
  }

  function projectFor(body, routeProject, name) {
    const unknown = { projectStatus: "unknown", projectId: null, projectTitle: null };
    if (!body || !["gizmo_id", "gizmo_type", "conversation_template_id"].every(key => Object.hasOwn(body, key))) return unknown;
    const { gizmo_id: id, gizmo_type: type, conversation_template_id: template } = body;
    if (id === null && type === null && template === null && !routeProject && body.project_id == null) {
      return { ...unknown, projectStatus: "unassigned" };
    }
    if (type !== "snorlax" || !projectId(id) || id !== template || (routeProject && routeProject !== id) ||
        (body.project_id != null && body.project_id !== id) || typeof name !== "string" || !name.trim()) return unknown;
    return { projectStatus: "assigned", projectId: id, projectTitle: cleanText(name.slice(0, 512)).trim() };
  }

  function route(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !["chatgpt.com", "chat.openai.com"].includes(parsed.hostname) ||
          parsed.port || parsed.username || parsed.password) return null;
      const match = parsed.pathname.match(/^\/(?:g\/([^/]+)\/)?c\/([^/]+)\/?$/);
      if (!match || !conversationId(match[2])) return null;
      return { id: match[2], project: (match[1]?.match(/^(g-p-[a-f0-9]{32})(?:-|$)/i) || [])[1] || null };
    } catch { return null; }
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

  return { limits, cleanText, redact, projectName, projectFor, route, conversationId, projectId, digest, assetUrl };
})();
