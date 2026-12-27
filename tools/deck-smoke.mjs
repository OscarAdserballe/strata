import assert from "node:assert/strict";
import { chromium } from "playwright";
import { callBar, settled, still, until } from "./settled.mjs";
import { book } from "./fixture-pdf.mjs";

// node tools/deck-smoke.mjs [base] [--shots dir]: a primer read a part at a time beside its paper, full screen, and find.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
let n = 0;
const key = () => `deck-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${res.ok ? "" : await res.text()}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "deck smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};
const b64 = (s) => Buffer.from(s).toString("base64");

const { bytes, pageText } = book({ chapters: ["One: what a market is"], pagesPerChapter: 8 });
const { board } = await api("/api/boards", "POST", { title: `Deck fixture ${Date.now()}` });
const guide = /Receipt: (primer-\w+)/.exec(await tool("get_guide", { topic: "primer" }))[1];
const withPrimer = async (name, html) => {
  const paper = await api(`/api/boards/${board.id}/resources`, "POST", { filename: `${name}.pdf`, base64: Buffer.from(name === "paper" ? bytes : book({ chapters: ["Two: another market"], pagesPerChapter: 3 }).bytes).toString("base64"), pageText, pair: true });
  const primer = await api(`/api/boards/${board.id}/resources`, "POST", { filename: `Primer ${name}.html`, base64: b64(html) });
  await tool("apply", { board: board.id, key: key(), ops: [{ op: "set_primer", guide, source: `src_${paper.id}`, primer: `src_${primer.id}`,
    plan: { question: "What holds?", threads: [{ name: "One", gist: "It starts.", where: "p. 3" }], results: [{ claim: "It holds.", where: "p. 6" }] } }] });
  return { paper, primer };
};
const long = "This part says one thing about the market and then stops. ";
const parts = ["What it asks", "How it looks", "The tall part", "What it finds", "Terms to keep"];
const { paper, primer } = await withPrimer("paper", `<!doctype html><title>Primer</title><style>body{max-width:640px;margin:0 auto;padding:30px;font:16px/1.5 sans-serif}</style><script>window.x=1</script>
  <header><h1>The market, first</h1><p>What holds a market together?</p></header>${parts.map((t, i) => `<section data-strata-id="s${i}"><h2><span>${i + 1}</span> ${t}</h2>${`<p>${long.repeat(i === 2 ? 8 : 2)}</p>`.repeat(i === 2 ? 14 : 2)}<p>Closing words of part ${i + 2}.</p></section>`).join("")}`);
const small = await withPrimer("short", "<!doctype html><title>Short</title><script>window.x=1</script><h1>Short</h1><h2>One</h2><p>A line of its own.</p><h2>Two</h2><p>Another line of its own.</p>");
await api(`/api/boards/${board.id}/resources/${paper.id}/tree`, "PUT", { tree: { title: "Fixture", question: "?", nodes: [{ label: "One idea", kind: "claim", anchor: "p. 3", children: [] }] },
  cards: [5, 6, 8].map((p) => ({ node: "n1", type: "flashcard", source: `p. ${p} · quote: ${JSON.stringify(pageText[p - 1].split(" ").slice(1, 10).join(" "))}`, front: `What does page ${p} say?`, back: "It says so." })) });
const pairs = (await api(`/api/boards/${board.id}`)).pairs;
const open = (r) => `${base}/?board=${board.id}&pair=${pairs.find((p) => p.resourceId === r.id).id}`;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null;
  const frame = async (where = ".primer-beside") => (await page.waitForSelector(`${where} iframe.html-frame:not(.arriving):not(.leaving)`, { timeout: 15000 })).contentFrame();
  const ui = (f, fn, arg) => f.evaluate(([src, arg]) => {
    const s = [...document.querySelectorAll("strata-layer")].map((x) => x.shadowRoot).find((r) => r?.querySelector(".toc"));
    return s ? new Function("s", "arg", `return (${src})(s, arg)`)(s, arg) : null;
  }, [String(fn), arg]);
  const number = (f) => ui(f, (s) => s.querySelector(".step span").textContent);
  const at = async (f, want, why) => {
    await until(async () => (await number(f)) === String(want), { what: `part ${want}: ${why}`, timeout: 5000 });
    await until(() => f.evaluate(() => { const y = scrollY; return new Promise((r) => setTimeout(() => r(scrollY === y), 120)); }), { what: "the page to rest" });
  };
  const heads = (f) => f.evaluate(() => [...document.querySelectorAll("h1,h2")].filter((h) => { const b = h.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }).map((h) => h.textContent.trim()));

  await page.goto(open(paper), { waitUntil: "networkidle" });
  let f = await frame();
  await at(f, 1, "a primer opens at its first part");
  assert.deepEqual(await heads(f), ["The market, first"], "the opening has the pane to itself");
  assert.deepEqual(await ui(f, (s) => [...s.querySelectorAll(".toc button")].map((b) => b.getAttribute("aria-label"))), ["The market, first", ...parts.map((t, i) => `${i + 1} ${t}`)]);
  await shot("1-opening");
  const top = () => page.locator(".page").evaluate((el) => el.scrollTop);
  const paperAt = await top();
  await page.keyboard.press("ArrowRight");
  await at(f, 2, "→ in the room goes on");
  assert.deepEqual(await heads(f), ["1 What it asks"], "one part at a time");
  await page.keyboard.press("ArrowLeft");
  await at(f, 1, "← goes back");
  assert.equal(await top(), paperAt, "the paper stays where it was");
  console.log("✓ a primer beside its paper opens as a deck, and ← → step it while the paper stays put");

  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await at(f, 6, "quick presses are all counted, past a tall part too");
  await f.evaluate(() => { window.went = []; addEventListener("scroll", () => window.went.push(scrollY)); });
  await page.keyboard.press("ArrowLeft");
  await at(f, 5, "and back");
  assert.equal(await f.evaluate(() => new Set(window.went).size), 1, "a step is a jump, with nothing in between");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await at(f, 1, "to the opening");

  await page.mouse.move(300, 500);
  await page.mouse.wheel(0, 120);
  await at(f, 2, "one push of the wheel is one part");
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 120); await at(f, 3, "the next push, the next part");
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 120); await at(f, 4, "and on to the tall part");
  const start = await f.evaluate(() => scrollY);
  await page.waitForTimeout(800);
  await page.mouse.wheel(0, 200);
  await until(() => f.evaluate((y) => scrollY > y + 50, start), { what: "a tall part to scroll" });
  assert.equal(await number(f), "4", "a part taller than the pane scrolls within itself");
  await shot("2-tall");
  await page.mouse.move(8, 450);
  await until(() => ui(f, (s) => getComputedStyle(s.querySelector(".toc span")).opacity === "1"), { what: "the list of parts to open" });
  await shot("3-list");
  await page.mouse.click(60, 450 + 32);
  await until(async () => (await number(f)) !== "4", { what: "a line of the list to open its part" });
  await page.mouse.move(700, 600);
  await until(() => ui(f, (s) => getComputedStyle(s.querySelector(".toc span")).opacity === "0"), { what: "the list to close when the pointer leaves it" });
  console.log("✓ one push is one part, a tall part scrolls within itself, and the ticks open the list of parts");

  // a mark made on a later part is where it was put, and leads back there
  await page.mouse.click(1000, 500);
  await ui(f, (s) => s.querySelectorAll(".toc button")[4].click());
  await at(f, 5, "a tick is its part");
  await page.keyboard.press("Alt+3");
  const p = f.locator("p", { hasText: "Closing words of part 5." });
  await p.selectText(); await p.dispatchEvent("mouseup");
  await f.locator(".fi-edit").fill("said in the fifth part");
  await f.locator(".fi-edit").press("Escape");
  await until(async () => (await api(`/api/boards/${board.id}`)).marks.some((m) => m.note === "said in the fifth part"), { what: "the note to be saved" });
  await page.keyboard.press("Alt+1");
  await settled(page);
  assert.equal(await number(f), "5", "writing a note leaves the part in view");
  await shot("4-note");
  await page.goto(open(small.paper), { waitUntil: "networkidle" });
  f = await frame();
  await f.waitForSelector("h1");
  await page.waitForTimeout(300);
  assert.equal(await number(f), null, "a primer that fits its pane stays one page");
  console.log("✓ a note lands on its part, and a primer that fits the pane is left as it is");

  // the last part leads to the cards, in the primer's place, and the primer is still at that part after
  await page.goto(open(paper), { waitUntil: "networkidle" });
  f = await frame();
  await at(f, 1, "a fresh visit starts at the opening");
  for (let i = 2; i <= 6; i++) { await page.keyboard.press("ArrowRight"); await at(f, i, "→ to the end"); }
  await shot("5-last");
  const end = await ui(f, (s) => { const b = s.querySelector(".end"), r = b.getBoundingClientRect(); return { text: b.textContent, seen: !b.hidden && r.top > 0 && r.bottom < innerHeight, x: r.left + 20, y: r.top + 10 }; });
  assert.deepEqual([end.text, end.seen], ["Choose which of the 3 cards to keep", true]);
  const box = await page.locator(".primer-beside iframe").boundingBox();
  await page.mouse.click(box.x + end.x, box.y + end.y);
  await page.locator(".choose-at .ch-one").waitFor();
  await shot("6-cards");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".choose-at", { state: "detached" });
  await at(f, 6, "the primer is where it was left");
  await callBar(page);
  await page.locator(".rbar-primer.on", { hasText: /^primer$/ }).click();
  const alone = await frame(".pagewrap");
  await at(alone, 6, "opened on its own, the primer goes on from the same part");
  assert.equal(await ui(alone, (s) => s.querySelector(".end").textContent), "Choose which of the 3 cards to keep", "its last part names the paper's cards, not its own");
  await page.keyboard.press("ArrowLeft");
  await at(alone, 5, "and steps the same way");
  await callBar(page);
  await page.locator(".rbar-primer.back").click();
  f = await frame();
  await at(f, 5, "back beside its paper, at the part it was left at");
  console.log("✓ the last part opens the cards in the primer's place, and the primer keeps its part");

  await callBar(page);
  await page.locator(".rbar-primer.on", { hasText: /^primer$/ }).click();
  const again = await frame(".pagewrap");
  await at(again, 5, "on its own once more");
  await ui(again, (s) => s.querySelector(".end").click());
  await page.locator(".choose-at .ch-one").waitFor();
  await page.waitForSelector(".slide canvas");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".choose-at", { state: "detached" });
  f = await frame();
  await at(f, 5, "beside its paper again, at the same part");
  console.log("✓ on its own, a primer's last part opens its paper with the paper's cards");

  const full = () => page.evaluate(() => !!document.fullscreenElement);
  await page.mouse.click(1000, 500);
  await page.keyboard.press("f");
  await until(full, { what: "f to fill the screen" });
  assert.equal(await page.locator(".findbar").count(), 0);
  await page.keyboard.press("f");
  await until(async () => !(await full()), { what: "f to give the screen back" });
  await page.mouse.click(box.x + box.width / 2, 860);
  await page.keyboard.press("f");
  await until(full, { what: "f pressed inside the primer to fill the screen" });
  await page.keyboard.press("ArrowRight");
  await at(f, 6, "the arrows work inside the primer too");
  await page.keyboard.press("f");
  await until(async () => !(await full()), { what: "f inside the primer to give it back" });
  await page.mouse.click(1000, 500);
  await page.keyboard.press("Control+f");
  await page.locator(".findbar input").waitFor();
  // opening the bar selects what is in it a moment later, which would swallow a letter typed before
  await page.waitForTimeout(150);
  await page.keyboard.type("fff");
  assert.equal(await page.locator(".findbar input").inputValue(), "fff", "f typed in a field is a letter");
  assert.equal(await full(), false);
  await page.keyboard.press("Escape");
  await callBar(page);
  await page.locator(".rbar-dots").click();
  await page.locator(".rbar-menu button", { hasText: "Full screen" }).click();
  await until(full, { what: "the menu to fill the screen" });
  await page.keyboard.press("f");
  await until(async () => !(await full()), { what: "f to leave" });
  assert.deepEqual(await page.locator(".slide .no").evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent)), ["1", "2", "3"], "a page wears its number and nothing else");
  await still(page);
  assert.deepEqual(errors, []);
  console.log("✓ f fills the screen from the paper, the primer and the menu; ⌘F finds; a page wears only its number");
} finally { await browser.close(); }
