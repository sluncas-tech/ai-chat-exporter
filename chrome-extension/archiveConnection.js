/* Loopback transport for the extension's privileged contexts. */
globalThis.AIChatGPTArchiveConnection = (() => {
  const pattern = "http://127.0.0.1/*";
  const storageKey = "chatgptArchivePair";
  const { limits } = globalThis.AIChatGPTArchiveData;
  const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  const hash = async bytes => hex(await crypto.subtle.digest("SHA-256", bytes));
  async function post(port, endpoint, content, signal, extra = {}) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid local app port.");
    const json = !(content instanceof Blob);
    const response = await fetch("http://127.0.0.1:" + port + "/api/chatgpt-archive/v1/" + endpoint, {
      method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
      headers: { "Content-Type": json ? "application/json" : "application/octet-stream", "X-AI-Exporter": "chatgpt-archive-v1", ...extra },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(10000),
      body: json ? JSON.stringify(content) : content
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "The local archive rejected the request.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function pair(port, code) {
    const data = await post(port, "pair", { code });
    if (data.protocol !== 1 || typeof data.key !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(data.key)) {
      throw new Error("The local server did not confirm the expected archive protocol.");
    }
    await chrome.storage.session.set({ [storageKey]: { port, key: data.key } });
  }
  async function paired() {
    return (await chrome.storage.session.get(storageKey))[storageKey];
  }

  async function upload(payload, signal, settings) {
    if (!settings) throw new Error("Pair the extension with the local app.");
    const blob = new Blob([JSON.stringify(payload)]);
    if (!blob.size || blob.size > limits.payload) throw new Error("ChatGPT archive exceeds the 64 MiB transfer limit.");
    const checksum = await hash(await blob.arrayBuffer());
    const headers = { "X-Archive-Pair": settings.key, "X-Archive-Upload": crypto.randomUUID() };
    async function send(operation, value, extra = {}) {
      for (let attempt = 0;; attempt++) {
        signal.throwIfAborted();
        try { return await post(settings.port, operation, value, signal, { ...headers, ...extra }); }
        catch (error) {
          if (signal.aborted || attempt === 2 || (error.status && error.status !== 409 && error.status < 500)) throw error;
          await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 750));
        }
      }
    }
    try {
      const begin = await send("begin", { size: blob.size, sha256: checksum });
      const chunks = Math.ceil(blob.size / limits.chunk);
      if (!begin.completed) {
        if (!Number.isInteger(begin.next) || begin.next < 0 || begin.next > chunks) throw new Error("Unexpected archive position.");
        for (let index = begin.next; index < chunks; index++) {
          const value = blob.slice(index * limits.chunk, (index + 1) * limits.chunk);
          const acknowledgement = await send("chunk", value, { "X-Archive-Index": String(index) });
          if (acknowledgement.next !== index + 1) throw new Error("Unexpected archive acknowledgement.");
        }
      }
      return await send("commit", {});
    } catch (error) {
      await post(settings.port, "cancel", {}, AbortSignal.timeout(2500), headers).catch(() => {});
      throw error;
    }
  }

  return { hash, pair, paired, upload, pattern };
})();
