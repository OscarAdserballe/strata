import assert from "node:assert/strict";
import { chromium } from "playwright";
import { atRest, callBar, settled, still } from "./settled.mjs";
import { book } from "./fixture-pdf.mjs";

// node tools/choose-smoke.mjs [base] [--shots dir]: choosing a deck's keeps one card at a time, beside its source or alone.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
let n = 0;
const key = () => `choose-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${res.ok ? "" : await res.text()}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "choose smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};
const b64 = (s) => Buffer.from(s).toString("base64");
const tree = (cards) => ({ tree: { title: "Fixture", question: "?", nodes: [{ label: "One idea", kind: "claim", anchor: "p. 3", children: [] }] },
  cards: cards.map((c) => ({ node: "n1", type: "flashcard", ...c })) });

const { bytes, pageText } = book({ chapters: ["One: what a market is"], pagesPerChapter: 8 });
const { board } = await api("/api/boards", "POST", { title: `Choose fixture ${Date.now()}` });
const paper = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "paper.pdf", base64: Buffer.from(bytes).toString("base64"), pageText, pair: true });
const primer = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "Primer.html", base64: b64("<!doctype html><title>Primer</title><script>window.x=1</script><h1 id=own>Its own page</h1>" + "<p>The primer goes on for a while.</p>".repeat(60)) });
const guide = /Receipt: (primer-\w+)/.exec(await tool("get_guide", { topic: "primer" }))[1];
await tool("apply", { board: board.id, key: key(), ops: [{ op: "set_primer", guide, source: `src_${paper.id}`, primer: `src_${primer.id}`,
  plan: { question: "What holds?", threads: [{ name: "One", gist: "It starts.", where: "p. 3" }], results: [{ claim: "It holds.", where: "p. 6" }] } }] });
const words = (page, from, many = 9) => pageText[page - 1].split(" ").slice(from, from + many).join(" ");
// written out of page order, as a deck made idea by idea is
const at = [[8, 1], [5, 130], [5, 1], [10, 60], [6, 1]];
await api(`/api/boards/${board.id}/resources/${paper.id}/tree`, "PUT", tree(at.map(([p, w]) =>
  ({ source: `p. ${p} · quote: ${JSON.stringify(words(p, w))}`, front: `What does page ${p} say at word ${w}?`, back: `It says: ${words(p, w)}` }))));
const inOrder = [[5, 1], [5, 130], [6, 1], [8, 1], [10, 60]];
const pair = (await api(`/api/boards/${board.id}`)).pairs.find((p) => p.resourceId === paper.id);
assert.ok(pair.deck, "the paper has a deck");
const kept = async () => (await api(`/api/decks/${pair.deck}/keeps`)).ids ?? [];
const open = `${base}/?board=${board.id}&pair=${pair.id}`;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null;
  const asked = () => page.locator(".ch-one .q").textContent();
  const is = async ([p, w], why) => { await page.locator(".ch-one .q", { hasText: `page ${p} say at word ${w}?` }).waitFor().catch(() => {}); assert.equal(await asked(), `What does page ${p} say at word ${w}?`, why); };
  // the washed words, on screen and clear of the cards
  const lit = (p, on = page) => on.waitForFunction((p) => {
    const r = [...(CSS.highlights.get("strata-pick") ?? [])][0], b = r?.getBoundingClientRect(), pane = document.querySelector(".page").getBoundingClientRect();
    return !!b && b.height > 0 && b.top >= pane.top && b.bottom <= pane.bottom && b.left >= pane.left && r.startContainer.parentElement.closest(".slide")?.dataset.page === String(p);
  }, p, { timeout: 8000 });
  const panes = () => page.evaluate(() => { const c = document.querySelector(".choose-at")?.getBoundingClientRect(), s = document.querySelector(".pagewrap").getBoundingClientRect(); return { cards: c && [Math.round(c.left), Math.round(c.right)], source: [Math.round(s.left), Math.round(s.right)] }; });
  const top = () => page.locator(".page").evaluate((el) => el.scrollTop / el.scrollHeight);

  await page.goto(open, { waitUntil: "networkidle" });
  await page.waitForSelector(".primer-beside iframe.html-frame");
  await page.waitForSelector(".slide canvas");
  await page.locator(".page").evaluate((el) => { el.scrollTop = el.scrollHeight * 0.1; });
  await atRest(page);
  const place = await top(), before = await panes();
  await shot("before");
  await callBar(page);
  await page.locator(".rbar-keep").click();
  await is(inOrder[0], "the first card is the first in the paper, not in the deck");
  await lit(5);
  const two = await panes();
  assert.ok(two.cards[0] === 0 && Math.abs(two.cards[1] - before.source[0]) < 14 && two.source[0] === before.source[0], `the cards take the primer's place: ${JSON.stringify({ before, two })}`);
  assert.equal(await page.locator(".primer-beside").evaluate((el) => getComputedStyle(el).visibility), "hidden");
  assert.equal(new URL(page.url()).searchParams.get("view"), "keeps");
  await page.mouse.move(700, 600);
  await page.waitForSelector(".rbar-top.away"); await still(page);
  await shot("two-panes");
  console.log("✓ with Beside on, the cards take the primer's place and the source shows the card's own words");

  // keep, leave, and each card's words follow down the paper
  await page.keyboard.press("s");
  await is(inOrder[1], "s keeps the card and goes on"); await lit(5);
  await page.keyboard.press("x");
  await is(inOrder[2], "x leaves it and goes on"); await lit(6);
  await page.locator(".ch-two .yes").click();
  await is(inOrder[3], "the button keeps it too"); await lit(8);
  assert.match(await page.locator(".ch-n").textContent(), /^2 of 5 kept$/);
  await page.keyboard.press("ArrowUp");
  await is(inOrder[2], "up goes back one");
  assert.ok(await page.locator(".ch-two .yes.was").count(), "…with the earlier choice ringed");
  await page.keyboard.press("x");
  await is(inOrder[3]);
  await settled(page);
  assert.equal((await kept()).length, 1, "leaving a kept card lets it go on the server");
  assert.equal(await page.evaluate(() => document.querySelectorAll(".fold .fi.card").length), 0, "no card's sheet lies over the source while choosing");
  console.log("✓ s keeps, x leaves, up goes back, and the paper follows each card");

  // Beside off: one pane; on again: two, at the same card
  await page.keyboard.press("g");
  await page.waitForSelector(".choose-at.alone");
  const one = await panes();
  assert.deepEqual(one.cards, [0, 1440], "alone, the cards have the whole window");
  await is(inOrder[3], "the card stays");
  await shot("one-pane");
  await page.keyboard.press("s");
  await is(inOrder[4], "keys work alone too");
  await page.locator(".ch-beside").click();
  await page.waitForSelector(".choose-at:not(.alone)");
  await is(inOrder[4]); await lit(10);
  console.log("✓ Beside switches between one pane and two, and the card stays");

  // a reload comes back to the same card, with what was left still left
  await page.reload({ waitUntil: "networkidle" });
  await is(inOrder[4], "a reload comes back to the card");
  assert.equal(await page.locator(".ch-dashes .left").count(), 2, "the cards left are still marked");
  await lit(10);
  await page.keyboard.press("s");
  await page.locator(".ch-end h3", { hasText: "You kept 3 of 5." }).waitFor();
  await shot("end");
  await page.keyboard.press("ArrowUp");
  await is(inOrder[4], "up from the end is the last card");
  await page.keyboard.press("ArrowDown");
  await page.locator(".ch-kept button").first().click();
  await page.locator(".ch-end h3", { hasText: "You kept 2 of 5." }).waitFor();
  await settled(page);
  assert.equal((await kept()).length, 2);
  console.log("✓ a reload comes back to the card, and the end lists what was kept");

  // a kept set slow to arrive: a card already kept is still let go by x
  const slow = (route) => route.request().method() === "GET" ? new Promise((ok) => setTimeout(ok, 2500)).then(() => route.continue()) : route.continue();
  const dash = await page.locator(".ch-dashes button").evaluateAll((all) => all.findIndex((b) => b.classList.contains("kept")));
  await page.route("**/api/decks/*/keeps", slow);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".ch-dashes button").nth(dash).click();
  await page.keyboard.press("x");
  for (let k = 0; k < 40 && (await kept()).length !== 1; k++) await page.waitForTimeout(100);
  assert.equal((await kept()).length, 1, "x lets a kept card go before the kept set has been read");
  await page.unroute("**/api/decks/*/keeps", slow);
  console.log("✓ a card is let go even while the kept set is still on its way");

  // the whole list is a step in, and Done a step out
  await page.getByRole("button", { name: "All cards", exact: true }).click();
  await page.waitForSelector(".bench-at .bench-deck .kpcard");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".choose-at .choose");
  await page.locator(".ch-done").click();
  await page.waitForSelector(".choose-at", { state: "detached" });
  assert.equal(new URL(page.url()).searchParams.get("view"), null);
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".primer-beside")).visibility === "visible");
  assert.equal(await page.evaluate(() => CSS.highlights.get("strata-pick")?.size ?? 0), 0, "the wash goes with the cards");
  console.log("✓ All cards opens the list, and Done goes back to reading with the primer beside it");

  // from reading: choosing and coming back leaves the page where it was
  await page.locator(".page").evaluate((el, at) => { el.scrollTop = el.scrollHeight * at; }, place);
  await atRest(page);
  await page.keyboard.press("r");
  await page.locator(".ch-end, .ch-one").first().waitFor();
  await page.locator(".ch-dashes button").nth(3).click();
  await is(inOrder[3], "a dash is its card"); await lit(8);
  await page.goBack();
  await page.waitForSelector(".choose-at", { state: "detached" });
  await atRest(page);
  assert.ok(Math.abs(await top() - place) < 0.01, `Back leaves the page where it was: ${place} → ${await top()}`);
  console.log("✓ r opens the cards, a dash goes to its card, and Back leaves the page where it was");

  // from the project page the source opens with them
  await page.goto(`${base}/?board=${board.id}`, { waitUntil: "networkidle" });
  const src = page.locator(".pp-src", { hasText: "paper" }).first();
  await src.hover(); await src.locator(".tl-more").click();
  await src.getByRole("button", { name: "choose what to keep", exact: true }).click();
  await page.locator(".choose-at .choose .ch-dashes").waitFor();
  await page.waitForSelector(".slide canvas");
  assert.deepEqual(errors, []);
  console.log("✓ from the project page, the source opens with its cards beside it");

  // a source with no primer, drawn as prose and as a live page
  for (const [name, text, frame] of [
    ["notes.md", `# Notes\n\n${"Filler comes first here. ".repeat(80)}\n\nThe second line sits further down the page.\n\n${"More filler follows it. ".repeat(120)}\n\nThe last line closes the whole page.\n`, false],
    ["live.html", `<!doctype html><title>Live</title><script>window.x=1</script><h1>Live</h1><p>${"Filler comes first here. ".repeat(80)}</p><p>The second line sits further down the page.</p><p>${"More filler follows it. ".repeat(900)}</p><p>The last line closes the whole page.</p>`, true]]) {
    const r = await api(`/api/boards/${board.id}/resources`, "POST", { filename: name, base64: b64(text), pair: true });
    const quote = (q) => `quote: ${JSON.stringify(q)}`;
    await api(`/api/boards/${board.id}/resources/${r.id}/tree`, "PUT", { ...tree([
      { source: quote("The last line closes the whole page."), front: "The last one?", back: "Last." },
      { source: quote("The second line sits further down the page."), front: "The second one?", back: "Second." }]),
      tree: { title: "F", question: "?", nodes: [{ label: "One idea", kind: "claim", anchor: "§1", children: [] }] } });
    const p2 = (await api(`/api/boards/${board.id}`)).pairs.find((p) => p.resourceId === r.id);
    await page.goto(`${base}/?board=${board.id}&pair=${p2.id}`, { waitUntil: "networkidle" });
    const on = frame ? await (await page.waitForSelector("iframe.html-frame")).contentFrame() : page;
    const at = () => frame ? on.evaluate(() => scrollY) : page.locator(".page").evaluate((el) => el.scrollTop);
    if (frame) await on.evaluate(() => scrollTo(0, 120)); else await page.locator(".page").evaluate((el) => { el.scrollTop = 120; });
    await page.waitForTimeout(300);
    const before = await at();
    await page.keyboard.press("r");
    const seen = (q) => on.waitForFunction((q) => { const w = [...(CSS.highlights.get("strata-pick") ?? [])][0], b = w?.getBoundingClientRect(); return !!b && w.toString().startsWith(q) && b.top > 0 && b.bottom < innerHeight; }, q);
    await page.locator(".ch-one .q", { hasText: "The second one?" }).waitFor(); await seen("The second line");
    await page.keyboard.press("s"); await seen("The last line");
    const w = await panes();
    assert.ok(w.cards[1] <= w.source[0] + 14 && w.cards[1] > 300, `${name}: two panes with no primer: ${JSON.stringify(w)}`);
    await shot(name);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".choose-at", { state: "detached" });
    assert.deepEqual(await panes().then((x) => x.source), [0, 1440], `${name}: the page has the window back`);
    await page.waitForTimeout(400);
    assert.ok(before > 0 && Math.abs(await at() - before) < 60, `${name}: the page is where it was being read: ${before} → ${await at()}`);
  }
  assert.deepEqual(errors, []);
  console.log("✓ a source with no primer makes room for the cards, as Markdown and as a live page");
} finally { await browser.close(); }
