import assert from "node:assert/strict";
import { chromium } from "playwright";

// node tools/flicker-smoke.mjs [base]: a live page swapped for another (j in Dispatch) never leaves a blank frame on screen,
// even when the next page takes as long to arrive as it does over the tailnet.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
let n = 0;
const key = () => `flicker-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "flicker smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};
const run = Date.now().toString(36);
const tid = () => "t_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
const page = (h) => `<!doctype html><html><head><style>body{background:#f3ede4;font:16px Georgia}</style></head><body><h1>${h}</h1>${"<p>Words on the page.</p>".repeat(30)}</body></html>`;

const ids = [];
// three threads in one group, so j and k walk between their pages
for (const h of ["One", "Two", "Three"]) {
  const id = tid(); ids.push(id);
  await api("/api/dashboard/tasks", "POST", { id, title: `Flicker ${run} ${h}`, body: "", area: "work", stage: "backlog" });
  await api(`/api/dashboard/tasks/${id}/send`, "POST", {});
  await tool("dashboard_post", { key: key(), id, page: page(`Page ${h}`), ask: "a", heard: "b" });
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const tab = await ctx.newPage(), errors = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  // a page arrives as late as it does over the tailnet
  await ctx.route(/\/resources\/[^/]+\/live/, async (route) => { await new Promise((r) => setTimeout(r, 600)); await route.continue(); });
  await tab.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
  await tab.locator(".db-card").filter({ hasText: `Flicker ${run} Two` }).locator(".db-open").click();
  await (await (await tab.waitForSelector(".ws-sheet iframe.html-frame", { timeout: 15000 })).contentFrame()).waitForSelector("text=Page Two");
  await tab.waitForTimeout(1500);
  // what the reader sees, every frame: is a page on top that has drawn itself?
  await tab.evaluate(() => {
    const drawn = new Set();
    addEventListener("message", (e) => { if (e.data?.["strata-live"]?.t === "ready") drawn.add(e.source); });
    for (const f of document.querySelectorAll("iframe.html-frame")) drawn.add(f.contentWindow);
    const seen = (window.__seen = []);
    const look = () => {
      const shown = [...document.querySelectorAll(".ws-sheet iframe.html-frame")].filter((f) => Number(getComputedStyle(f).opacity) > 0 && getComputedStyle(f).visibility !== "hidden");
      const top = shown.at(-1);
      seen.push(!top ? "none" : drawn.has(top.contentWindow) ? "page" : "blank");
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  // from the middle one: j, back, then k reaches the third whichever way the group is ordered
  for (const k of ["j", "k", "k"]) {
    const was = await tab.locator(".db-title").textContent();
    await tab.evaluate(() => { window.__seen.length = 0; });
    await tab.keyboard.press(k);
    await tab.waitForFunction((was) => document.querySelector(".db-title")?.textContent !== was, was, { timeout: 5000 });
    const h = (await tab.locator(".db-title").textContent()).split(" ").at(-1);
    await tab.waitForTimeout(2000);
    const seen = await tab.evaluate(() => window.__seen.slice());
    const counts = seen.reduce((a, s) => ({ ...a, [s]: (a[s] || 0) + 1 }), {});
    assert.deepEqual(Object.keys(counts), ["page"], `switching to ${h}, every frame shows a drawn page: ${JSON.stringify(counts)}`);
    assert.equal(await tab.locator(".ws-sheet iframe.html-frame").count(), 1, "one frame once the page has arrived");
    const now = await (await tab.$(".ws-sheet iframe.html-frame")).contentFrame();
    assert.ok(await now.$(`text=Page ${h}`), `the page on screen is ${h}'s`);
  }
  assert.deepEqual(errors, []);
  console.log("✓ j from one live page to the next shows a drawn page every frame, never a blank one");
} finally {
  await browser.close();
  for (const id of ids) await api(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "dropped", cleared: true }).catch(() => {});
}
