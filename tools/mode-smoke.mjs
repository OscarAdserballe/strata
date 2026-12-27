// The reader bar's Read / Highlight / Note / Ask / Card decides what picking words, or tapping a bare highlight, does; no button pops up between.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { callBar } from "./settled.mjs";

const base = process.argv[2] || "http://127.0.0.1:8804";
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const ESSAY = `# Modes fixture

Highlight words are painted the moment the drag lets go, with nothing to press after it.

Note words open a margin note straight away, so typing starts without another click.

Ask words open a question under them at once, and leave no highlight behind them.

Card words open a card written from the passage, formatted before it is kept.

Read words stay a plain selection, so a selection made to copy stays harmless.

Tapped words are highlighted first, then tapped in each mode to see what a tap does.
`;
const PAGE = `<!doctype html><html><head><title>Live modes</title><script>window.x = 1</script></head>
<body><h1>Live modes</h1><p id="lead">A live page takes the bar's mode the same way as any other source of the room.</p><input type="range"></body></html>`;
// the old Mark button and the chips under a mark: gone everywhere
const OLD = ".selmenu, .markchips";
const board = (await api("/api/boards", "POST", { title: `Modes fixture ${Date.now()}` })).board;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const marksNow = async () => (await api(`/api/boards/${board.id}`)).marks;
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) assert.fail(what); await new Promise((r) => setTimeout(r, 100)); }
};
try {
  const essay = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "modes.md", text: ESSAY, pair: true });
  const pair = essay.state.pairs.find((p) => p.resourceId === essay.id);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/?board=${board.id}&pair=${pair.id}`, { waitUntil: "networkidle" });
  const para = (words) => page.locator(".page-col.prose p", { hasText: words });
  const drag = async (words) => {
    const box = await para(words).boundingBox();
    await page.mouse.move(box.x + 2, box.y + 10); await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 10, { steps: 6 }); await page.mouse.up();
  };
  const mode = (name) => page.locator(".rbar .pick-modes").getByRole("radio", { name, exact: true });
  const pick = async (name) => { await callBar(page); await mode(name).click(); };
  const shut = () => page.locator(".fold .fold-shut").first().click({ timeout: 2000 }).catch(() => {});
  await para("Highlight words").waitFor({ timeout: 15000 });

  assert.equal(await mode("Read").getAttribute("aria-checked"), "true", "a fresh reader starts in Read");
  assert.deepEqual(await page.locator(".rbar .pick-mode").allTextContents(), ["Read", "Highlight", "Note", "Ask", "Card"]);
  console.log("✓ the bar shows Read · Highlight · Note · Ask · Card, starting in Read");

  // the highlight paints before its save answers
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route(`**/api/boards/${board.id}/marks`, async (route) => { if (route.request().method() === "POST") await held; await route.continue(); });
  await pick("Highlight");
  await drag("Highlight words");
  await page.locator(".page-col.prose .mk[data-mark]").first().waitFor({ timeout: 1000 });
  release();
  await until(async () => (await marksNow()).find((m) => m.quote.startsWith("Highlight")), "Highlight mode marks the words on release");
  await page.unroute(`**/api/boards/${board.id}/marks`);
  assert.equal(await page.locator(OLD).count(), 0, "no menu or chips in Highlight mode");
  console.log("✓ Highlight: letting go paints the mark before it is saved, with no menu or chips");

  await pick("Note");
  await drag("Note words");
  const editor = page.locator(".fold .fi-edit");
  await editor.waitFor({ timeout: 3000 });
  await page.keyboard.type("Typed at once");
  await page.keyboard.press("Escape");
  await until(async () => (await marksNow()).find((m) => m.quote.startsWith("Note"))?.note === "Typed at once", "the note was saved as typed");
  console.log("✓ Note: letting go opens the note, and typing goes straight in");

  await pick("Ask");
  await drag("Ask words");
  await page.locator(".fold .fi.asked .fi-q").waitFor({ timeout: 3000 });
  assert.equal((await marksNow()).filter((m) => m.quote.startsWith("Ask")).length, 0, "asking leaves no highlight");
  await page.keyboard.press("Escape");
  console.log("✓ Ask: letting go opens a question under the words, with no highlight");

  await shut();
  await pick("Card");
  await drag("Card words");
  const draft = page.locator(".fold .fi.draft");
  await draft.waitFor({ timeout: 3000 });
  assert.equal(await draft.locator(".fi-format").count(), 1, "the card is formatted before it is kept");
  await page.keyboard.press("Escape");
  console.log("✓ Card: letting go opens a card under the words");

  await shut();
  await pick("Read");
  await drag("Read words");
  await page.waitForTimeout(500);
  assert.equal(await page.locator(`${OLD}, .pickconfirm`).count(), 0, "Read offers nothing over picked words");
  assert.ok((await page.evaluate(() => getSelection().toString())).startsWith("Read"), "the words stay selected, to copy");
  assert.equal((await marksNow()).filter((m) => m.quote.startsWith("Read")).length, 0, "and nothing is marked");
  console.log("✓ Read: picked words stay a plain selection, with no button over them");

  // a bare highlight tapped does what the mode does: Ask asks, Card writes a card, the rest open its note with remove
  await page.mouse.click(30, 450);
  await pick("Highlight");
  await drag("Tapped words");
  const tapped = await until(async () => (await marksNow()).find((m) => m.quote.startsWith("Tapped")), "the tapped words were marked");
  const tap = () => page.locator(`.mk[data-mark="${tapped.id}"]`).first().click();
  await pick("Ask");
  await tap();
  await page.locator(".fold .fi.asked .fi-q").waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await shut();
  await pick("Card");
  await tap();
  await draft.waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await shut();
  assert.equal(await page.locator(OLD).count(), 0, "a tap brings up no chips");
  console.log("✓ a highlight tapped in Ask asks, and in Card writes a card, at its words");

  await pick("Read");
  await tap();
  await editor.waitFor({ timeout: 3000 });
  await page.locator(".fold .fi-rm").dispatchEvent("mousedown");
  await until(async () => !(await marksNow()).some((m) => m.id === tapped.id), "remove took the mark back on the server");
  assert.equal(await page.locator(`.mk[data-mark="${tapped.id}"]`).count(), 0, "…and from the page");
  console.log("✓ a highlight tapped in Read opens its note, and remove there takes it back");

  await pick("Ask");
  await page.reload({ waitUntil: "networkidle" });
  await para("Highlight words").waitFor({ timeout: 15000 });
  assert.equal(await mode("Ask").getAttribute("aria-checked"), "true", "the mode survives a reload");
  console.log("✓ the mode is kept across a reload");

  // a live page in the room takes the mode too
  const live = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "live.html", base64: Buffer.from(PAGE).toString("base64"), pair: true });
  const livePair = live.state.pairs.find((p) => p.resourceId === live.id);
  await page.goto(`${base}/?board=${board.id}&pair=${livePair.id}`, { waitUntil: "networkidle" });
  await pick("Note");
  const frame = page.frameLocator("iframe.html-frame");
  await frame.locator("#lead").waitFor({ timeout: 15000 });
  await frame.locator("#lead").selectText();
  await frame.locator("#lead").dispatchEvent("mouseup");
  await frame.locator(".fi-edit").waitFor({ timeout: 3000 });
  await until(async () => (await marksNow()).find((m) => m.resourceId === live.id), "the live mark was saved");
  assert.equal(await page.locator(OLD).count(), 0);
  await pick("Read");
  console.log("✓ a live page in the room: Note mode opens the note at once, with no menu");
  assert.deepEqual(errors, []);

  // a phone: the handles are still moving when the selection lands, so the mode's verb waits under the words for a tap
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.addInitScript(() => { try { localStorage.setItem("strata.pickMode", "note"); } catch { /* no storage */ } });
  const tp = await phone.newPage();
  tp.on("pageerror", (e) => errors.push(e.message));
  await tp.goto(`${base}/?board=${board.id}&pair=${pair.id}`, { waitUntil: "networkidle" });
  const readP = tp.locator(".page-col.prose p", { hasText: "Read words" });
  await readP.waitFor({ timeout: 15000 });
  await readP.scrollIntoViewIfNeeded();
  const selBottom = await readP.evaluate((p) => {
    const t = p.firstChild, r = document.createRange();
    r.setStart(t, 0); r.setEnd(t, Math.min(24, t.length));
    getSelection().removeAllRanges(); getSelection().addRange(r);
    return r.getBoundingClientRect().bottom;
  });
  const confirm = tp.locator(".pickconfirm");
  await confirm.waitFor({ timeout: 3000 });
  assert.ok((await confirm.boundingBox()).y >= selBottom, "on a phone, the verb sits under the picked words");
  assert.deepEqual(await confirm.locator("button").allTextContents(), ["Note"], "…and names the mode");
  await confirm.getByRole("button", { name: "Note", exact: true }).tap();
  await tp.locator(".fold .fi-edit").waitFor({ timeout: 3000 });
  assert.equal(await tp.locator(OLD).count(), 0);
  await phone.close();
  console.log("✓ on a phone, the mode's verb sits under the picked words, clear of the native menu");
  assert.deepEqual(errors, []);
} finally { await browser.close(); await api(`/api/boards/${board.id}`, "DELETE"); }
