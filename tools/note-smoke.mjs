import assert from "node:assert/strict";
import { chromium } from "playwright";

// node tools/note-smoke.mjs [base]: writing a note on a Dispatch page keeps one box, steady, until you leave it.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
let n = 0;
const key = () => `note-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "note smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};
const run = Date.now().toString(36);
const id = "t_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
// every Dispatch page labels its parts, so a drag that ends past the words lands inside a labelled box
const PAGE = `<!doctype html><html><head><style>body{font:15px/1.5 sans-serif;padding:28px}.pipe{display:grid;grid-template-columns:1fr 1fr;gap:12px}</style></head><body>
<h1>Note smoke</h1><div class="pipe" data-strata-id="mechanism"><div><b>Before</b><ol><li id="words">remove the page on screen</li><li>add an empty frame</li></ol></div><div><b>After</b><p>add the next page unseen</p></div></div>
<div data-strata-id="other" id="other"><p>Another labelled part of the page.</p></div>${"<p>Words on the page.</p>".repeat(20)}</body></html>`;
await api("/api/dashboard/tasks", "POST", { id, title: `Note smoke ${run}`, body: "", area: "work", stage: "backlog" });
await api(`/api/dashboard/tasks/${id}/send`, "POST", {});
await tool("dashboard_post", { key: key(), id, page: PAGE, ask: "a", heard: "b" });

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("strata.pickMode", "note"); } catch { } });
  const tab = await ctx.newPage(), errors = [], made = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  tab.on("request", (r) => { if (r.method() === "POST" && /\/marks$/.test(r.url())) made.push(r.url()); });
  await tab.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
  await tab.locator(".db-card").filter({ hasText: `Note smoke ${run}` }).locator(".db-open").click();
  const frame = await (await tab.waitForSelector(".ws-sheet iframe.html-frame", { timeout: 15000 })).contentFrame();
  await frame.waitForSelector("#words");
  await tab.waitForTimeout(800);

  // every frame from the drag on: the box being written, the same element in the same place
  await frame.evaluate(() => {
    const seen = (window.__seen = new Set());
    const look = () => {
      const host = [...document.querySelectorAll("strata-fold")].find((h) => h.shadowRoot?.querySelector("textarea"));
      const r = host?.getBoundingClientRect();
      if (host || seen.size) seen.add(host ? `${(host.__n ??= Math.random().toString(36).slice(2, 6))}@${Math.round(r.left)},${Math.round(r.top + scrollY)}` : "none");
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  // drag across the words and on past their end, as a hand does
  const w = await (await frame.$("#words")).boundingBox();
  await tab.mouse.move(w.x + 2, w.y + 8); await tab.mouse.down();
  await tab.mouse.move(w.x + w.width + 40, w.y + 8, { steps: 8 }); await tab.mouse.up();
  await frame.waitForFunction(() => [...document.querySelectorAll("strata-fold")].some((h) => h.shadowRoot?.querySelector("textarea")), null, { timeout: 5000 });
  // a pause to think, then writing with pauses: each is longer than the page's selection settles
  await tab.waitForTimeout(1200);
  for (const part of ["the boxes ", "flicker when ", "I pause"]) { await tab.keyboard.type(part, { delay: 90 }); await tab.waitForTimeout(1500); }
  const seen = await frame.evaluate(() => [...window.__seen]);
  assert.equal(seen.length, 1, `one box, never closed, replaced or moved while writing: ${seen.join(" ")}`);
  const value = await frame.evaluate(() => [...document.querySelectorAll("strata-fold")].map((h) => h.shadowRoot?.querySelector("textarea")?.value).find((v) => v != null));
  assert.equal(value, "the boxes flicker when I pause", "every letter typed is in the box");
  assert.equal(made.length, 1, `one note made, not one per pause: ${made.length}`);
  console.log("✓ a note on a Dispatch page keeps one steady box while you write and pause");

  // a click on a labelled part, with nothing selected, still offers that part whole
  await tab.keyboard.press("Escape");
  await tab.mouse.click(10, 10);
  await tab.waitForTimeout(600);
  const before = made.length;
  const o = await (await frame.$("#other")).boundingBox();
  await tab.mouse.click(o.x + o.width - 20, o.y + o.height / 2);
  await tab.waitForTimeout(1500);
  assert.equal(made.length, before + 1, "a click on a labelled part offers it for one note");
  assert.deepEqual(errors, []);
  console.log("✓ a click on a labelled part still offers it for a note, once");
} finally {
  await browser.close();
  await api(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "dropped", cleared: true }).catch(() => {});
}
