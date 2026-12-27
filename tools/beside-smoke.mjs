import assert from "node:assert/strict";
import { chromium } from "playwright";
import { book } from "./fixture-pdf.mjs";

// node tools/beside-smoke.mjs [base] [--shots dir]: a primer's own page beside its PDF, and the bar that resizes it.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
let n = 0;
const key = () => `beside-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${res.ok ? "" : await res.text()}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "beside smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};

const { bytes, pageText } = book({ chapters: ["One: what a market is"], pagesPerChapter: 8 });
const { board } = await api("/api/boards", "POST", { title: `Beside fixture ${Date.now()}` });
const paper = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "paper.pdf", base64: Buffer.from(bytes).toString("base64"), pageText, pair: true });
const primer = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "Primer.html", base64: Buffer.from("<!doctype html><title>Primer</title><script>window.x=1</script><h1 id=own>Its own page</h1>").toString("base64") });
const guide = /Receipt: (primer-\w+)/.exec(await tool("get_guide", { topic: "primer" }))[1];
await tool("apply", { board: board.id, key: key(), ops: [{ op: "set_primer", guide, source: `src_${paper.id}`, primer: `src_${primer.id}`,
  plan: { question: "What holds?", threads: [{ name: "One", gist: "It starts.", where: "p. 3" }], results: [{ claim: "It holds.", where: "p. 6" }] } }] });
const pair = paper.state.pairs.find((p) => p.resourceId === paper.id);
const open = `${base}/?board=${board.id}&pair=${pair.id}`;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null;

  await page.goto(open, { waitUntil: "networkidle" });
  const own = await (await page.waitForSelector(".primer-beside iframe.html-frame", { timeout: 15000 })).contentFrame();
  await own.waitForSelector("#own");
  const gap = await page.evaluate(() => { const o = document.querySelector(".primer-beside").getBoundingClientRect(), f = document.querySelector(".primer-beside iframe").getBoundingClientRect(); return [f.left - o.left, f.top - o.top, o.right - f.right, o.bottom - f.bottom]; });
  assert.ok(gap.every((g) => Math.abs(g) < 3), `the page fills the column, with nothing around it: ${gap}`);
  await shot("1-open");
  console.log("✓ a PDF with a primer opens with the primer's own page beside it, edge to edge");

  // the bar follows the pointer both ways, over the primer's frame too, and the width is remembered
  const wide = () => page.locator(".primer-beside").evaluate((el) => el.getBoundingClientRect().width);
  const drag = async (by) => {
    const b = await page.locator(".split").boundingBox(), x = b.x + b.width / 2;
    await page.mouse.move(x, 450); await page.mouse.down();
    await page.mouse.move(x + by, 450, { steps: 12 }); await page.mouse.up();
  };
  const w0 = await wide();
  await drag(250);
  const w1 = await wide();
  assert.ok(Math.abs(w1 - w0 - 250) < 4, `dragged 250 wider: ${w0} → ${w1}`);
  await shot("2-wide");
  await drag(-200);
  const w2 = await wide();
  assert.ok(Math.abs(w1 - w2 - 200) < 4, `dragged 200 narrower, across the primer's frame: ${w1} → ${w2}`);
  await page.mouse.move(400, 500);
  assert.equal(await wide(), w2, "let go, the bar stays put");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".primer-beside iframe.html-frame");
  assert.ok(Math.abs(await wide() - w2) < 2, "the width is remembered");
  console.log("✓ the bar resizes the column both ways, over the primer's page too, and is remembered");
  await page.mouse.click(1000, 500);
  await page.keyboard.press("g");
  await page.waitForSelector(".primer-beside", { state: "detached" });
  await shot("3-away");
  await page.locator(".rbar-primer.beside").click();
  await page.waitForSelector(".primer-beside iframe.html-frame");
  assert.deepEqual(errors, []);
  console.log("✓ g puts the primer away, and the bar's button brings it back");
} finally { await browser.close(); }
