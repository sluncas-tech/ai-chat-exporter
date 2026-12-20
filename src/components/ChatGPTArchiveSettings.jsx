import { useState } from "react";

export function ChatGPTArchiveSettings() {
  const [root, setRoot] = useState(() => {
    try {
      return localStorage.getItem("ai-chat-exporter:chatgpt-root") ||
        JSON.parse(localStorage.getItem("ai-chat-exporter:options:codex") || "{}").archiveRoot || "";
    } catch { return ""; }
  });
  const [extension, setExtension] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function configure(action) {
    setBusy(true);
    setCode("");
    setStatus("");
    try {
      const response = await fetch("/api/chatgpt-archive/v1/" + action, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-AI-Exporter": "chatgpt-archive-v1" },
        body: JSON.stringify(action === "enable" ? { root: root.trim(), extension: extension.trim() } : {}),
        signal: AbortSignal.timeout(10000)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not configure ChatGPT archiving.");
      if (action === "enable") {
        setCode(result.code);
        setStatus("The code can be used once within five minutes.");
        try { localStorage.setItem("ai-chat-exporter:chatgpt-root", root.trim()); } catch { /* Optional preference. */ }
      } else setStatus("ChatGPT archive pairing revoked.");
    } catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  }

  return <section className="panel archive-settings">
    <h2>ChatGPT project archive</h2>
    <p>Choose the local archive folder and enter the installation ID shown in the extension’s ChatGPT archive settings.</p>
    <form onSubmit={event => { event.preventDefault(); void configure("enable"); }}>
      <label htmlFor="chatgpt-root">Archive folder</label>
      <input id="chatgpt-root" value={root} onChange={event => setRoot(event.target.value)} required disabled={busy} />
      <label htmlFor="chatgpt-extension">Extension installation ID</label>
      <input id="chatgpt-extension" value={extension} onChange={event => setExtension(event.target.value)} required pattern="[a-p]{32}" disabled={busy} />
      <p className="actions"><button type="submit" className="button" disabled={busy}>Create pairing code</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => configure("revoke")}>Revoke pairing</button></p>
    </form>
    {code && <><label htmlFor="chatgpt-code">Pairing code</label><input id="chatgpt-code" value={code} readOnly onFocus={event => event.target.select()} /></>}
    {status && <p role="status">{status}</p>}
  </section>;
}
