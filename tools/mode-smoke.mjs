// The reader bar's Read / Highlight / Note / Ask / Card decides what letting go of picked words does, with no menu between.
import assert from "node:assert/strict";
import { chromium } from "playwright";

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

Read words still offer the one Mark button, so a selection made to copy stays harmless.
`;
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
  const mode = (name) => page.locator(".rbar-modes").getByRole("radio", { name, exact: true });
  await para("Highlight words").waitFor({ timeout: 15000 });

  assert.equal(await mode("Read").getAttribute("aria-checked"), "true", "a fresh reader starts in Read");
  assert.deepEqual(await page.locator(".rbar-mode").allTextContents(), ["Read", "Highlight", "Note", "Ask", "Card"]);
  console.log("✓ the bar shows Read · Highlight · Note · Ask · Card, starting in Read");

  await mode("Highlight").click();
  await drag("Highlight words");
  await until(async () => (await marksNow()).find((m) => m.quote.startsWith("Highlight")), "Highlight mode marks the words on release");
  assert.equal(await page.locator(".selmenu").count(), 0, "no menu in Highlight mode");
  assert.equal(await page.locator(".markchips").count(), 0, "no chips either");
  console.log("✓ Highlight: letting go paints the mark, with no menu or chips");

  await mode("Note").click();
  await drag("Note words");
  const editor = page.locator(".fold .fi-edit");
  await editor.waitFor({ timeout: 3000 });
  await page.keyboard.type("Typed at once");
  await page.keyboard.press("Escape");
  await until(async () => (await marksNow()).find((m) => m.quote.startsWith("Note"))?.note === "Typed at once", "the note was saved as typed");
  console.log("✓ Note: letting go opens the note, and typing goes straight in");

  await mode("Ask").click();
  await drag("Ask words");
  await page.locator(".fold .fi.asked .fi-q").waitFor({ timeout: 3000 });
  assert.equal((await marksNow()).filter((m) => m.quote.startsWith("Ask")).length, 0, "asking leaves no highlight");
  await page.keyboard.press("Escape");
  console.log("✓ Ask: letting go opens a question under the words, with no highlight");

  await page.locator(".fold .fold-shut").first().click({ timeout: 2000 }).catch(() => {});
  await mode("Card").click();
  await drag("Card words");
  await page.locator(".fold .fi.draft").waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  console.log("✓ Card: letting go opens a card under the words");

  await page.locator(".fold .fold-shut").first().click({ timeout: 2000 }).catch(() => {});
  await mode("Read").click();
  await drag("Read words");
  await page.locator(".selmenu").waitFor({ timeout: 3000 });
  assert.deepEqual(await page.locator(".selmenu button").allTextContents(), ["Mark"]);
  console.log("✓ Read: picked words still offer Mark");

  await mode("Ask").click();
  await page.reload({ waitUntil: "networkidle" });
  await para("Highlight words").waitFor({ timeout: 15000 });
  assert.equal(await mode("Ask").getAttribute("aria-checked"), "true", "the mode survives a reload");
  await mode("Read").click();
  console.log("✓ the mode is kept across a reload");

  assert.deepEqual(errors, []);
} finally { await browser.close(); await api(`/api/boards/${board.id}`, "DELETE"); }
