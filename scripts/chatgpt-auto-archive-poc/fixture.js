import assert from "node:assert/strict";

export const origin = "https://chatgpt.com";
export const project = "g-p-" + "a".repeat(32);
export const projectTitle = "Projekt Žluťoučký";
export const chats = [
  { id: "poc-prvni", title: "První konverzace", project, archived: false },
  { id: "poc-druhy", title: "Druhá konverzace", project: null, archived: false },
  { id: "poc-treti", title: "Třetí konverzace", project: null, archived: true }
];
export const fixtureSecret = "synthetic-poc-secret";
const sessionPath = "/api/auth/session";
const cookie = "poc_session=" + fixtureSecret;

export function chatUrl(chat) {
  const prefix = chat.project ? "/g/" + chat.project + "-projekt" : "";
  return origin + prefix + "/c/" + chat.id;
}

function message(id, role, text, parent) {
  return { id, author: { role }, content: { content_type: "text", parts: [text] }, parent };
}

export function fixture() {
  let expired = false;
  let wrongDocument = false;
  let historyRequests = 0;
  let inventoryFault;
  return {
    expire() { expired = true; },
    wrongDocument(value) { wrongDocument = value; },
    inventoryFault(value) { inventoryFault = value; },
    historyRequests() { return historyRequests; },
    async handle(route) {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const respond = (json, status = 200) => route.fulfill({ json, status });
      if (url.pathname === "/poc/login") {
        return route.fulfill({ contentType: "text/html", body: `
          <button>Sign in to fixture</button><output></output>
          <script>
          document.querySelector("button").onclick = async () => {
            const response = await fetch("/poc/session", {method: "POST"});
            document.querySelector("output").textContent = response.ok ? "Fixture signed in" : "Sign-in failed";
          };
          </script>` });
      }
      if (url.pathname === "/poc/session" && request.method() === "POST") {
        expired = false;
        return route.fulfill({ status: 200, headers: {
          "set-cookie": cookie + "; Path=/; Max-Age=86400; Secure; HttpOnly; SameSite=Lax"
        } });
      }
      if (url.pathname === sessionPath) {
        const headers = await request.allHeaders();
        return !expired && headers.cookie?.split("; ").includes(cookie)
          ? respond({ user: { id: "poc-user" }, account: { id: "poc-workspace", structure: "personal" }, accessToken: fixtureSecret })
          : respond({}, 401);
      }
      if (url.pathname === "/poc/inventory") {
        const cursor = url.searchParams.get("cursor");
        const rows = chats.map(chat => ({ ...chat, updatedAt: 1700000000, revision: "fixture-0" }));
        return respond(cursor
          ? { rows: inventoryFault === "short" ? [] : rows.slice(2), next: inventoryFault === "loop" ? cursor : null, total: 3 }
          : { rows: rows.slice(0, 2), next: "second", total: 3 });
      }
      const chat = chats.find(row => new URL(chatUrl(row)).pathname === url.pathname);
      if (chat) return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><title>${chat.title}</title><main>Syntetická konverzace</main>` });
      const match = url.pathname.match(/^\/backend-api\/conversations?\/([^/]+)(\/messages)?$/);
      if (match) {
        historyRequests++;
        const row = chats.find(item => item.id === match[1]);
        if (!row || expired || request.headers().authorization !== "Bearer " + fixtureSecret) return respond({}, 401);
        const question = message("q", "user", "Příliš žluťoučký kůň.", null);
        if (match[2]) return respond({ messages: [question], page_info: { has_previous_page: false } });
        return respond({
          conversation_id: wrongDocument ? "poc-jiny" : row.id,
          gizmo_id: row.project, conversation_template_id: row.project, gizmo_type: row.project ? "snorlax" : null,
          current_node: "a", create_time: 1700000000, update_time: 1700000000,
          messages: [message("a", "assistant", "Syntetická odpověď.", "q")],
          page_info: { has_previous_page: true, start_cursor: fixtureSecret },
          signed_url: "https://example.test/download?sig=" + fixtureSecret
        });
      }
      if (url.pathname === "/backend-api/gizmos/snorlax/sidebar") {
        return respond({ items: [{ gizmo: { gizmo: { id: project, display: { name: projectTitle } } } }] });
      }
      return route.fulfill({ status: 404, body: "Outside the fixture" });
    }
  };
}

export async function collectInventory(page) {
  const ids = new Map(), cursors = new Set();
  let cursor = null, total;
  do {
    assert(!cursors.has(cursor) && cursors.size < 10, "Invalid inventory cursor");
    cursors.add(cursor);
    const body = await page.evaluate(async marker => {
      const query = marker ? "?cursor=" + encodeURIComponent(marker) : "";
      const response = await fetch("/poc/inventory" + query);
      if (!response.ok) throw new Error("Inventory unavailable");
      return response.json();
    }, cursor);
    total ??= body.total;
    assert(Number.isSafeInteger(total) && total === body.total, "Inventory total changed");
    for (const chat of body.rows) {
      assert(!ids.has(chat.id), "Duplicate inventory ID");
      ids.set(chat.id, chat);
    }
    cursor = body.next;
  } while (cursor !== null);
  assert.equal(ids.size, total, "Inventory count mismatch");
  return [...ids.values()];
}

export function needsExport(entry, lastCommit, trustworthyRevision = false) {
  return !trustworthyRevision || !entry.revision || !lastCommit ||
    entry.revision !== lastCommit.revision || entry.title !== lastCommit.title ||
    entry.project !== lastCommit.project || entry.archived !== lastCommit.archived;
}
