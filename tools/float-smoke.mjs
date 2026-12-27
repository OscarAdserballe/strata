import assert from "node:assert/strict";
import { chromium } from "playwright";
import { callBar } from "./settled.mjs";
import { book } from "./fixture-pdf.mjs";

// node tools/float-smoke.mjs [base] [--shots dir]: notes, asks and cards dragged out of the pane they were made in, over
// the primer and its paper alike, still doing there all they did on their page.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
let n = 0;
const key = () => `float-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${res.ok ? "" : await res.text()}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "float smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};

const { bytes, pageText } = book({ chapters: ["One: what a market is"], pagesPerChapter: 8 });
const { board } = await api("/api/boards", "POST", { title: `Float fixture ${Date.now()}` });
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

  const state = () => api(`/api/boards/${board.id}`);
  const until = async (fn, what) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
  const mode = async (name) => { await callBar(page); await page.locator(".rbar .pick-modes").getByRole("radio", { name, exact: true }).click(); };
  const pf = page.frameLocator(".primer-beside iframe.html-frame:not(.arriving)");
  const pick = async (start, name) => { await mode(name); const p = pf.locator("p", { hasText: start }).first(); await p.selectText(); await p.dispatchEvent("mouseup"); };
  const floats = page.locator(".float-plane > .fold");
  // by its strip, from where it is to a point on screen; `mid` runs before it is let go
  const drag = async (sheet, x, y, mid) => {
    await page.waitForTimeout(200); // the sheet has landed
    const b = await sheet.boundingBox();
    await page.mouse.move(b.x + 60, b.y + 14); await page.mouse.down();
    await page.mouse.move(b.x + 80, b.y + 20, { steps: 3 }); await page.mouse.move(x + 60, y + 14, { steps: 12 });
    await mid?.();
    await page.mouse.up(); await page.waitForTimeout(150);
  };
  const near = async (sheet, x, y, what) => { const b = await sheet.boundingBox(); assert.ok(Math.abs(b.x - x) < 4 && Math.abs(b.y - y) < 4, `${what}: at ${Math.round(b.x)},${Math.round(b.y)}, not ${x},${y}`); };

  await page.goto(open, { waitUntil: "networkidle" });
  await pf.locator("#own").waitFor();
  await page.waitForSelector(".tlayer [data-i]");
  const edge = (await page.locator(".pagewrap").boundingBox()).x;

  // from the primer, half a question typed, over the paper
  await pick("Asked words", "Ask");
  const asked = pf.locator(".fold", { has: page.locator(".fi-q") });
  await asked.locator(".fi-q").fill("Why is");
  await shot("1-asked");
  await page.waitForTimeout(250); // the sheet has landed at its full size
  const wide = (await asked.boundingBox()).width;
  await drag(asked, edge + 240, 200, () => shot("2-dragging"));
  assert.equal(await floats.count(), 1, "a sheet dragged past its pane lies over the panes");
  await near(floats, edge + 240, 200, "it lies where it was dropped");
  assert.ok(Math.abs((await floats.boundingBox()).width - wide) < 3, "at the size it had");
  assert.equal(await pf.locator(".fold .fi").count(), 0, "and no longer on the primer");
  assert.equal(await floats.locator(".fi-q").inputValue(), "Why is", "what was typed came along");
  await page.keyboard.type(" that?");
  assert.equal(await floats.locator(".fi-q").inputValue(), "Why is that?", "and the caret with it");
  await page.keyboard.press("Enter");
  await floats.locator(".fi-turn.claude", { hasText: "The source puts it as" }).waitFor();
  assert.deepEqual((await state()).asks.map((a) => a.resourceId), [primer.id], "the question still belongs to the primer");
  assert.ok(await page.locator(".float-threads path").count() > 0, "a thread runs from its words to the window");
  await shot("3-over-paper");
  console.log("✓ an ask made on the primer is dragged over the paper with what was typed, and answered there");

  await page.mouse.move(edge + 100, 700); await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
  await near(floats, edge + 240, 200, "the paper scrolls under it");
  await drag(floats, edge + 60, 60);
  await near(floats, edge + 60, 60, "it is dragged again from where it lies");
  const corner = await floats.locator(".fold-size").boundingBox(), was = await floats.boundingBox();
  await page.mouse.move(corner.x + 6, corner.y + 6); await page.mouse.down(); await page.mouse.move(corner.x + 86, corner.y - 94, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(150);
  const now = await floats.boundingBox();
  assert.ok(Math.abs(now.width - was.width - 80) < 4 && was.height - now.height > 60, `its corner resizes it: ${was.width}x${was.height} to ${now.width}x${now.height}`);
  await floats.locator(".fold-size").dblclick();
  await page.waitForTimeout(150);
  assert.ok(Math.abs((await floats.boundingBox()).width - was.width) < 4, "a double-click there gives it its usual size");
  await floats.getByRole("button", { name: "shrink to a tab" }).click();
  await floats.locator(".fold-tab").click();
  await near(floats, edge + 60, 60, "shrunk and opened, it stays");
  await drag(floats, 5000, 5000);
  const low = await floats.boundingBox();
  assert.ok(low.x + low.width <= 1401 && low.y <= 900 - 30, "it can't be lost off the screen");
  await page.setViewportSize({ width: 1200, height: 700 }); await page.waitForTimeout(200);
  const small = await floats.boundingBox();
  assert.ok(small.x + small.width <= 1201 && small.y <= 670, "nor by making the window smaller");
  await page.setViewportSize({ width: 1400, height: 900 });
  console.log("✓ over the paper it keeps its place as the paper scrolls, and moves, resizes, shrinks and stays on screen");

  await drag(floats, 20, 420);
  await until(async () => (await floats.count()) === 0, "dropped wholly on the primer, it is the primer's again");
  await near(asked, 20, 420, "where it was dropped");
  await drag(asked, edge + 100, 300);
  await floats.locator(".fi-q").fill("not sent yet");
  await floats.locator(".fold-hd").dblclick({ position: { x: 60, y: 10 }, force: true });
  await until(async () => (await floats.count()) === 0, "a double-click puts it back at its words");
  assert.equal(await asked.locator(".fi-q").inputValue(), "not sent yet", "with what was typed");
  await drag(asked, edge + 100, 300);
  await floats.getByRole("button", { name: "close", exact: true }).click();
  await until(async () => (await floats.count()) === 0, "closed there, it closes");
  assert.equal(await pf.locator(".fold .fi").count(), 0, "and doesn't open again on the primer");
  console.log("✓ dropped back on the primer, double-clicked or closed, it does as it says");

  // a note, mid-word, and a card on the primer
  await pick("Noted words", "Note");
  const noted = pf.locator(".fold", { has: page.locator(".fi-edit") });
  await noted.locator(".fi-edit").fill("half a ");
  await drag(noted, edge + 300, 120);
  await page.keyboard.type("thought");
  await page.keyboard.press("Escape");
  await until(async () => (await state()).marks.some((m) => m.resourceId === primer.id && m.note === "half a thought"), "a note finished over the paper is saved on the primer");
  await floats.locator(".fi-note", { hasText: "half a thought" }).waitFor();
  await pick("Carded words", "Card");
  const draft = pf.locator(".fold", { has: page.locator(".fi-front") });
  await draft.locator(".fi-front").fill("What do carded words become?");
  await drag(draft, edge + 300, 420);
  const over = floats.filter({ has: page.locator(".fi-front") });
  await over.locator(".fi-back").fill("A flashcard.");
  assert.equal(await over.locator(".fi-front").inputValue(), "What do carded words become?");
  await shot("4-note-and-card");
  await over.locator(".fi-keep").click();
  await until(async () => (await state()).minted.find((m) => m.front.startsWith("What do carded")), "a card finished over the paper is saved");
  console.log("✓ a note and a card are finished over the paper and saved on the primer");

  // the other way: from the paper, over the primer's frame
  await mode("Ask");
  const words = await page.evaluate(() => { const r = [...document.querySelectorAll(".tlayer [data-i]")].map((e) => e.getBoundingClientRect()).find((r) => r.width > 200 && r.top > 40 && r.bottom < 850 && document.elementFromPoint(r.x + 3, r.y + r.height / 2)?.closest(".tlayer")); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.move(words.x + 3, words.y + words.h / 2); await page.mouse.down(); await page.mouse.move(words.x + 180, words.y + words.h / 2, { steps: 6 }); await page.mouse.up();
  const mine = page.locator(".layer-plane .fold", { has: page.locator(".fi-q") });
  await mine.locator(".fi-q").fill("And the paper?");
  await drag(mine, 60, 500);
  const crossed = floats.filter({ has: page.locator(".fi-q") });
  await near(crossed, 60, 500, "a sheet of the paper lies over the primer");
  await crossed.locator(".fi-q").press("Enter");
  await crossed.locator(".fi-turn.claude .fi-say", { hasText: /\w{4}/ }).waitFor();
  await until(async () => (await state()).asks.some((a) => a.resourceId === paper.id), "it asks the paper");
  await shot("5-over-primer");
  await drag(crossed, 300, 300);
  await near(crossed, 300, 300, "it is dragged over the primer's own page");
  console.log("✓ an ask made on the paper is dragged over the primer, and answered there from the paper");

  await page.mouse.click(1380, 870);
  await page.keyboard.press("g");
  await page.waitForSelector(".primer-beside", { state: "detached" });
  await until(async () => (await floats.count()) <= 1, "putting the primer away takes its windows along");
  assert.deepEqual(errors, []);
  console.log("✓ putting the primer away takes its windows along");
} finally { await browser.close(); }
