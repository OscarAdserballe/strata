import assert from "node:assert/strict";
import { chromium } from "playwright";
import { callBar, still } from "./settled.mjs";
import { book } from "./fixture-pdf.mjs";

// node tools/beside-smoke.mjs [base] [--shots dir]: a primer's own page beside its PDF, the bar that resizes it, and
// notes, asks and cards on the primer's own words.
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
const primer = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "Primer.html", base64: Buffer.from("<!doctype html><title>Primer</title><script>window.x=1</script><h1 id=own>Its own page</h1>" + ["Marked words are painted on the primer the moment they are picked.", "Noted words open a note on the primer, ready to type in.", "Asked words open a question that the primer itself answers.", "Carded words become a flashcard in the primer's own deck."].map((t) => `<p>${t}</p>`).join("")).toString("base64") });
const guide = /Receipt: (primer-\w+)/.exec(await tool("get_guide", { topic: "primer" }))[1];
await tool("apply", { board: board.id, key: key(), ops: [{ op: "set_primer", guide, source: `src_${paper.id}`, primer: `src_${primer.id}`,
  plan: { question: "What holds?", threads: [{ name: "One", gist: "It starts.", where: "p. 3" }], results: [{ claim: "It holds.", where: "p. 6" }] } }] });
const pair = paper.state.pairs.find((p) => p.resourceId === paper.id);
const open = `${base}/?board=${board.id}&pair=${pair.id}`;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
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

  // the primer is a source: each mode works on its words, and what is made there is filed under the primer
  const pf = page.frameLocator(".primer-beside iframe.html-frame:not(.arriving)");
  const mode = async (name) => { await callBar(page); await page.locator(".rbar .pick-modes").getByRole("radio", { name, exact: true }).click(); };
  const pick = async (start, name) => { await mode(name); const p = pf.locator("p", { hasText: start }).first(); await p.selectText(); await p.dispatchEvent("mouseup"); };
  const state = () => api(`/api/boards/${board.id}`);
  const marksNow = async () => (await state()).marks.filter((m) => m.resourceId === primer.id);
  const until = async (fn, what) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
  await pick("Marked words", "Highlight");
  await until(async () => (await marksNow()).some((m) => m.quote.startsWith("Marked")), "a highlight on the primer is saved under it");
  await pick("Noted words", "Note");
  await pf.locator(".fi-edit").waitFor({ timeout: 3000 });
  await pf.locator(".fi-edit").fill("said on the primer");
  await shot("4-note");
  await pf.locator(".fi-edit").press("Escape");
  await until(async () => (await marksNow()).some((m) => m.note === "said on the primer"), "a note on the primer is saved under it");
  await page.locator(".rbar-chip.notes", { hasText: "1" }).waitFor({ timeout: 3000 });
  console.log("✓ words picked on the primer beside its paper are highlighted and noted, and the bar counts the note");

  await pick("Asked words", "Ask");
  await pf.locator(".fi-q").fill("Why is that?");
  await pf.locator(".fi-q").press("Enter");
  await pf.locator(".fi-turn.claude", { hasText: "The source puts it as" }).waitFor({ timeout: 8000 });
  await shot("5-ask");
  assert.deepEqual((await state()).asks.map((a) => a.resourceId), [primer.id], "the question belongs to the primer, and it was answered from the primer's text");
  console.log("✓ a question at the primer's words is answered there, from the primer");

  await pick("Carded words", "Card");
  await pf.locator(".fi-front").fill("What do carded words become?");
  await pf.locator(".fi-back").fill("A flashcard in the primer's deck.");
  await pf.locator(".fi-keep").click();
  const made = await until(async () => (await state()).minted.find((m) => m.front.startsWith("What do carded")), "the card is saved");
  const place = (await state()).pairs.find((p) => p.resourceId === primer.id);
  assert.equal(made.pairId, place.id, "the card is filed under the primer, not the paper in hand");
  await pf.locator(".fi.card .fq", { hasText: "What do carded words become?" }).waitFor({ timeout: 5000 });
  await pf.locator(".fi.card").getByRole("button", { name: "Show answer" }).click();
  await pf.locator(".fi.card .fi-a", { hasText: "A flashcard in the primer's deck." }).waitFor({ timeout: 3000 });
  await shot("6-card");
  await pf.locator(".fi.card").getByRole("button", { name: "Got it" }).click();
  await pf.locator(".fi.card .fi-pri").waitFor({ state: "detached", timeout: 3000 });
  console.log("✓ a card written on the primer joins the primer's deck, and is asked and graded on its words");

  await page.reload({ waitUntil: "networkidle" });
  const back = await (await page.waitForSelector(".primer-beside iframe.html-frame", { timeout: 15000 })).contentFrame();
  await back.waitForFunction(() => CSS.highlights.get("strata-noted")?.size === 1 && CSS.highlights.get("strata-mark")?.size === 1, null, { timeout: 8000 });
  await page.locator(".rbar-chip.asks", { hasText: "1" }).waitFor({ timeout: 3000 });
  await page.locator(".rbar-chip.cards", { hasText: "1" }).waitFor({ timeout: 3000 });
  await pick("Marked words", "Highlight");
  await until(async () => (await marksNow()).length === 3, "a second highlight on the primer");
  await page.mouse.click(1000, 500);
  await page.keyboard.press("ControlOrMeta+z");
  await until(async () => (await marksNow()).length === 2, "undo takes back the mark made on the primer");
  await mode("Read");
  console.log("✓ all of it is there after a reload, and undo reaches a mark made on the primer");

  // the same page on its own shows the same things
  await callBar(page);
  await page.locator(".rbar-primer.on", { hasText: /^primer$/ }).click();
  await page.waitForSelector(".pagewrap iframe.html-frame");
  const alone = page.frameLocator(".pagewrap iframe.html-frame:not(.arriving)");
  await alone.locator("#own").waitFor();
  await page.waitForFunction(() => document.querySelector(".rbar-chip.notes b")?.textContent === "1" && document.querySelector(".rbar-chip.cards b")?.textContent === "1" && document.querySelector(".rbar-chip.asks b")?.textContent === "1", null, { timeout: 5000 });
  await shot("7-alone");
  await callBar(page);
  await page.locator(".rbar-primer.back").click();
  await page.waitForSelector(".primer-beside iframe.html-frame");
  console.log("✓ opened on its own, the primer holds the same note, question and card");

  await page.mouse.click(1000, 500);
  await page.keyboard.press("g");
  await page.waitForSelector(".primer-beside", { state: "detached" });
  await shot("3-away");
  await callBar(page);
  await page.locator(".rbar-primer.beside").click();
  await page.waitForSelector(".primer-beside iframe.html-frame");
  console.log("✓ g puts the primer away, and the bar's button brings it back");

  // left alone the reader's bar goes; the page under it never moves; hovering the top edge, over a primer's frame too, brings it back
  const shown = () => page.locator(".rbar").evaluate((el) => el.getBoundingClientRect().bottom > 1);
  const away = async () => { await page.waitForSelector(".rbar-top.away", { state: "attached", timeout: 6000 }); await still(page); };
  const tops = () => page.evaluate(() => [".page", ".primer-beside"].map((s) => document.querySelector(s).getBoundingClientRect().top));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".primer-beside iframe.html-frame");
  assert.ok(await shown(), "a source opens with its bar up");
  await shot("8-bar");
  const before = await tops();
  await away();
  assert.ok(!(await shown()), "left alone, the bar goes");
  assert.deepEqual(await tops(), before, "the page doesn't move when it goes");
  assert.deepEqual(before, [0, 0], "the page has the whole window");
  await shot("9-quiet");
  await page.mouse.move(300, 60);
  await page.waitForTimeout(400);
  assert.ok(!(await shown()), "a pointer near the top, on the page, doesn't call it");
  await page.mouse.move(300, 3);
  await page.waitForSelector(".rbar-top:not(.away)");
  await still(page);
  await page.waitForTimeout(4000);
  assert.ok(await shown(), "it stays while the pointer is on it");
  await page.locator(".rbar-dots").click();
  await page.mouse.move(300, 500);
  await page.waitForTimeout(1500);
  assert.ok(await shown(), "it stays while its menu is open");
  await page.mouse.click(1000, 500);
  await away();
  assert.ok(!(await shown()), "and goes once the menu is shut");
  // a hand rarely stops right on the edge: it stops a little short, or runs on into the browser's tabs
  for (const [side, x] of [["the primer", 300], ["the paper", 1000]]) for (const [how, y] of [["stopping short of the edge", 22], ["running past it", -40]]) {
    await page.mouse.move(x, 300);
    await away();
    await page.mouse.move(x, 200);
    await page.mouse.move(x, y);
    assert.ok(await page.waitForSelector(".rbar-top:not(.away)", { timeout: 1000 }).then(() => true, () => false), `${how} over ${side} calls the bar`);
  }
  await away();
  await page.mouse.move(300, 200);
  await page.mouse.move(300, 22);
  await page.waitForTimeout(3000);
  assert.ok(await shown(), "a pointer resting where it called the bar keeps it");
  await page.mouse.move(300, 400);
  await away();
  console.log("✓ stopping short of the top edge, or running past it, brings the bar back too");
  // a new tab reports a pointer at 0,0 until the mouse first moves: that is not a hover
  const fresh = await ctx.newPage();
  await fresh.goto(open, { waitUntil: "networkidle" });
  await fresh.waitForSelector(".rbar-top");
  assert.ok(await fresh.waitForSelector(".rbar-top.away", { state: "attached", timeout: 6000 }).then(() => true, () => false), "the bar goes before the mouse has ever moved");
  await fresh.close();
  // the offline banner takes the window's top, and the strip that calls the bar starts under it
  await page.evaluate(() => document.documentElement.style.setProperty("--connection-height", "44px"));
  assert.equal(Math.round(await page.locator(".rbar-top").evaluate((el) => el.getBoundingClientRect().top)), 44, "the strip sits under the offline banner");
  await page.evaluate(() => document.documentElement.style.removeProperty("--connection-height"));
  await page.keyboard.press("Alt+2");
  await page.waitForSelector(".rbar-top:not(.away)");
  await away();
  assert.deepEqual(errors, []);
  console.log("✓ the bar leaves the page alone, and hovering the top edge brings it back");
} finally { await browser.close(); }
