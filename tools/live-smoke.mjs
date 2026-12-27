import assert from "node:assert/strict";
import { chromium } from "playwright";
import { callBar } from "./settled.mjs";

const base = process.argv[2] || "http://127.0.0.1:8804";
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const PAGE = `<!doctype html><html><head><meta name="color-scheme" content="light dark"><title>Delegation-loss curve</title>
<style>body{background:#fbfaf7}@media (prefers-color-scheme: dark){body{background:#121212}}</style><script>window.x = 1</script></head>
<body><h1>Delegation-loss curve</h1><p>Each hop loses a little.</p><ol><li>The first hop drops the brief's constraints.</li><li>The second hop drops the why.</li></ol><input type="range"><p><a id="out" href="https://example.test/elsewhere">elsewhere</a></p></body></html>`;
const board = (await api("/api/boards", "POST", { title: `Live fixture ${Date.now()}` })).board;
// dark as an OS setting, not CDP emulation: emulation reaches every frame and hides what the iframe inherits
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, args: ["--blink-settings=preferredColorScheme=0"] });
try {
  const r = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "loss.html", base64: Buffer.from(PAGE).toString("base64"), pair: true });
  const pair = r.state.pairs.find((p) => p.resourceId === r.id);
  const context = await browser.newContext({ colorScheme: null, viewport: { width: 1280, height: 860 } });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/?board=${board.id}&pair=${pair.id}`, { waitUntil: "networkidle" });
  const frame = await (await page.waitForSelector("iframe.html-frame", { timeout: 15000 })).contentFrame();
  await frame.waitForSelector("h1");
  assert.ok(await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches), "the OS prefers dark");
  const inside = await frame.evaluate(() => ({ dark: matchMedia("(prefers-color-scheme: dark)").matches, bg: getComputedStyle(document.body).backgroundColor }));
  assert.deepEqual(inside, { dark: false, bg: "rgb(251, 250, 247)" }, "a live page follows the room's light scheme, not the OS");
  assert.deepEqual(errors, []);
  console.log("✓ a live page renders light in a dark OS");
  const above = await page.evaluate(() => document.querySelector(".htmlsrc")?.firstElementChild?.className);
  assert.equal(above, "htmlsrc-body", "nothing sits above the page, as with a PDF or Markdown source");
  console.log("✓ a live page opens with no strip above it");

  // a link would load inside the sandboxed frame, where most sites refuse to be framed; it opens a tab instead
  await context.route("https://example.test/**", (route) => route.fulfill({ body: "<p>elsewhere</p>", contentType: "text/html" }));
  const [tab] = await Promise.all([context.waitForEvent("page"), frame.click("#out")]);
  await tab.waitForURL("https://example.test/elsewhere");
  assert.ok(await frame.$("#out"), "the page is still in the frame");
  await tab.close();
  console.log("✓ a link in a live page opens in a new tab, not inside the frame");

  // cards land on the page by their quotes: one inside a list item, one in a paragraph. Each still to answer opens on its
  // words by itself; the page draws the sheets over itself, never inside it, and no sheet covers another.
  const tree = { title: "Delegation-loss curve", question: "?", nodes: [{ label: "hops lose", kind: "claim", anchor: "#delegation-loss-curve", children: [] }] };
  await api(`/api/boards/${board.id}/resources/${r.id}/tree`, "PUT", { tree, cards: [
    { node: "n1", type: "flashcard", source: `quote: ${JSON.stringify("The first hop drops the brief's constraints.")}`, front: "What does the first hop drop?", back: "The constraints." },
    { node: "n1", type: "flashcard", source: `quote: ${JSON.stringify("Each hop loses a little.")}`, front: "What shape is the curve?", back: "Each hop loses a little." },
  ] });
  await page.reload({ waitUntil: "networkidle" });
  const again = await (await page.waitForSelector("iframe.html-frame", { timeout: 15000 })).contentFrame();
  await again.waitForFunction(() => CSS.highlights.get("strata-card")?.size === 2, null, { timeout: 15000 });
  await again.waitForTimeout(400);
  const sheetsNow = () => again.evaluate(() => [...document.querySelectorAll("strata-fold")].filter((h) => h.shadowRoot?.querySelector(".fi.card")).length);
  await again.waitForFunction(() => [...document.querySelectorAll("strata-fold")].filter((h) => h.shadowRoot?.querySelector(".fi.card")).length === 2, null, { timeout: 5000 });
  const laid = await again.evaluate(() => {
    const hosts = [...document.querySelectorAll("strata-fold")].filter((h) => h.shadowRoot?.querySelector(".fold"));
    const rs = hosts.map((h) => h.getBoundingClientRect());
    return {
      sheets: hosts.map((h) => ({ over: h.parentElement?.tagName === "STRATA-LAYER" && h.parentElement.parentElement === document.documentElement, q: h.shadowRoot.querySelector(".fq")?.textContent ?? "" })),
      overlap: rs.some((a, i) => rs.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)),
      inPage: document.body.querySelectorAll("strata-fold").length,
    };
  });
  assert.equal(laid.sheets.length, 2, JSON.stringify(laid));
  assert.ok(laid.sheets.every((x) => x.over) && laid.inPage === 0, "the sheets lie over the page, never inside it: " + JSON.stringify(laid));
  assert.ok(!laid.overlap, "no sheet covers another: " + JSON.stringify(laid));
  assert.match(await page.locator(".rbar-keep").textContent(), /0\/2/, "the reader's bar counts the deck");
  assert.deepEqual(errors, []);
  console.log("✓ a live page's cards open on their words by themselves, over the page, neither covering the other");

  // a note hangs off its own words, like a card: in a grid's cell, the box around them is the whole grid, far below
  const filler = Array.from({ length: 40 }, (_, i) => `Filler sentence ${i} keeps this cell tall.`).join(" ");
  const GRID = `<!doctype html><html><head><title>Grid fixture</title><script>window.x = 1</script></head><body><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
<div>The grid note sits on these words. ${filler}</div><div>A narrow side column.</div></div></body></html>`;
  const g = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "grid.html", base64: Buffer.from(GRID).toString("base64"), pair: true });
  const gPair = g.state.pairs.find((p) => p.resourceId === g.id);
  await page.goto(`${base}/?board=${board.id}&pair=${gPair.id}`, { waitUntil: "networkidle" });
  const gf = await (await page.waitForSelector("iframe.html-frame", { timeout: 15000 })).contentFrame();
  await gf.waitForSelector("div");
  const quote = "The grid note sits on these words.", start = await gf.evaluate((q) => document.body.textContent.indexOf(q), quote);
  assert.ok(start >= 0);
  await api(`/api/boards/${board.id}/marks`, "POST", { resourceId: g.id, start, end: start + quote.length, quote, note: "a note on the grid's words" });
  await page.reload({ waitUntil: "networkidle" });
  const gf2 = await (await page.waitForSelector("iframe.html-frame", { timeout: 15000 })).contentFrame();
  await gf2.waitForFunction(() => CSS.highlights.get("strata-noted")?.size === 1, null, { timeout: 15000 });
  const at = await gf2.evaluate(() => {
    const r = [...CSS.highlights.get("strata-noted")][0], rs = [...r.getClientRects()], x = rs[0].left + 4, y = rs[0].top + rs[0].height / 2;
    document.elementFromPoint(x, y).dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, composed: true, button: 0 }));
    return { top: rs[0].top, bottom: Math.max(...rs.map((b) => b.bottom)), grid: document.body.firstElementChild.getBoundingClientRect().bottom };
  });
  await gf2.waitForFunction(() => [...document.querySelectorAll("strata-fold")].some((h) => h.shadowRoot?.querySelector(".fi.note")), null, { timeout: 5000 });
  const sheetTop = await gf2.evaluate(() => [...document.querySelectorAll("strata-fold")].find((h) => h.shadowRoot?.querySelector(".fi.note")).getBoundingClientRect().top);
  assert.ok(at.grid - at.bottom > 200, "the fixture's grid reaches far below the words: " + JSON.stringify(at));
  // in the margin beside its words when the page leaves one, else just under them; never under the grid
  const near = (sheetTop > at.bottom && sheetTop - at.bottom < 40) || Math.abs(sheetTop - at.top) < 40;
  assert.ok(near, `the note's sheet lies by its words, not under the grid: ${JSON.stringify({ ...at, sheetTop })}`);
  assert.deepEqual(errors, []);
  console.log("✓ a note in a grid's cell hangs just under its words, as a card does");

  // a page that scrolls inside its own box: an Ask's sheet stays on its words as the box scrolls, hides while they are
  // out of it, and quotes KaTeX as it reads, not its hidden MathML
  const para = (i) => `<p>Paragraph ${i} of the boxed primer keeps its box tall enough to scroll a long way.</p>`;
  const KATEX = `<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>Δ</mi></mrow><annotation encoding="application/x-tex">\\Delta</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">Δ</span></span>`;
  const BOXED = `<!doctype html><html><head><title>Boxed primer</title><style>html,body{height:100%;margin:0}#box{height:100%;overflow:auto;padding:0 24px;max-width:600px}</style><script>window.x = 1</script></head>
<body><div id="box">${[0, 1, 2].map(para).join("")}<p id="asked">The asked words sit on ${KATEX} here in the box.</p>${Array.from({ length: 60 }, (_, i) => para(i + 3)).join("")}</div></body></html>`;
  const bx = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "boxed.html", base64: Buffer.from(BOXED).toString("base64"), pair: true });
  const bxPair = bx.state.pairs.find((p) => p.resourceId === bx.id);
  await page.goto(`${base}/?board=${board.id}&pair=${bxPair.id}`, { waitUntil: "networkidle" });
  const bf = page.frameLocator("iframe.html-frame");
  await bf.locator("#asked").waitFor({ timeout: 15000 });
  // Ask mode: letting go of picked words opens a question under them
  await callBar(page);
  await page.locator(".rbar .pick-modes").getByRole("radio", { name: "Ask", exact: true }).click();
  await bf.locator("#asked").selectText();
  await bf.locator("#asked").dispatchEvent("mouseup");
  const bframe = await (await page.waitForSelector("iframe.html-frame")).contentFrame();
  await bframe.waitForFunction(() => [...document.querySelectorAll("strata-fold")].some((h) => h.shadowRoot?.querySelector(".fi.asked")), null, { timeout: 5000 });
  const where = () => bframe.evaluate(() => {
    const host = [...document.querySelectorAll("strata-fold")].find((h) => h.shadowRoot?.querySelector(".fi.asked"));
    const words = document.createRange(); words.selectNodeContents(document.getElementById("asked"));
    const dots = [...document.querySelectorAll("strata-fold.fold-threads")].flatMap((t) => [...t.shadowRoot.querySelectorAll("circle")]);
    return {
      shown: !!host && getComputedStyle(host).display !== "none", sheet: host?.getBoundingClientRect().top ?? null, words: words.getBoundingClientRect().top,
      dot: dots[0] ? dots[0].getBoundingClientRect().top : null, quote: host?.shadowRoot.querySelector(".fi.asked i")?.textContent ?? "",
    };
  });
  const scrollBox = async (y) => { await bframe.evaluate((to) => { document.getElementById("box").scrollTop = to; }, y); await bframe.waitForTimeout(150); };
  const before = await where();
  assert.ok(before.shown && before.dot !== null, "the asked words open their sheet and its thread: " + JSON.stringify(before));
  assert.match(before.quote, /sit on Δ here/, "the quote reads KaTeX as shown: " + before.quote);
  assert.doesNotMatch(before.quote, /\\Delta|ΔΔ/, "…not its hidden MathML: " + before.quote);
  await scrollBox(80);
  const moved = await where();
  assert.ok(moved.shown && Math.abs(moved.words - (before.words - 80)) < 2, "the words scrolled with their box: " + JSON.stringify({ before, moved }));
  assert.ok(Math.abs((moved.sheet - moved.words) - (before.sheet - before.words)) < 2, "the sheet followed its words: " + JSON.stringify({ before, moved }));
  assert.ok(Math.abs((moved.dot - moved.words) - (before.dot - before.words)) < 2, "…and so did its thread: " + JSON.stringify({ before, moved }));
  await scrollBox(3000);
  assert.equal((await where()).shown, false, "the sheet hides while its words are scrolled out of their box");
  await scrollBox(0);
  const back = await where();
  assert.ok(back.shown && Math.abs((back.sheet - back.words) - (before.sheet - before.words)) < 2, "…and comes back on them: " + JSON.stringify({ before, back }));
  assert.deepEqual(errors, []);
  console.log("✓ an Ask's sheet follows its words as a box inside the page scrolls, and hides while they are out of it");

  // a page of two panes that scroll side by side: each Ask's sheet stays in its own pane and inside the window, and the
  // page under the panes never scrolls
  const pane = (id, n) => `<section id="${id}">${Array.from({ length: n }, (_, i) => `<p>${id} paragraph ${i} says enough to wrap across a line or two of its pane.</p>`).join("")}</section>`;
  const PANES = `<!doctype html><html><head><title>Two panes</title><style>html,body{height:100%;margin:0}body{display:grid;grid-template-columns:42% 1fr}section{overflow:auto;padding:16px 24px}</style><script>window.x = 1</script></head>
<body>${pane("left", 30)}${pane("right", 80)}</body></html>`;
  const tp = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "panes.html", base64: Buffer.from(PANES).toString("base64"), pair: true });
  await page.goto(`${base}/?board=${board.id}&pair=${tp.state.pairs.find((p) => p.resourceId === tp.id).id}`, { waitUntil: "networkidle" });
  const pf = await (await page.waitForSelector("iframe.html-frame")).contentFrame();
  await pf.locator("#right p").nth(14).waitFor({ timeout: 15000 });
  const askOn = async (sel, text) => {
    await pf.locator(sel).selectText();
    await pf.locator(sel).dispatchEvent("mouseup");
    const input = pf.locator("strata-fold textarea:visible, strata-fold input[type=text]:visible").last();
    await input.fill(text); await input.press("Enter");
    await pf.waitForFunction((n) => [...document.querySelectorAll("strata-fold:not(.fold-threads)")].filter((h) => getComputedStyle(h).display !== "none").length >= n, text === "left?" ? 1 : 2, { timeout: 8000 });
    await pf.waitForTimeout(400);
  };
  await askOn("#left p:nth-of-type(3)", "left?");
  await askOn("#right p:nth-of-type(15)", "right?");
  const panes = () => pf.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
    const sheets = [...document.querySelectorAll("strata-fold:not(.fold-threads)")].filter((h) => getComputedStyle(h).display !== "none").map(box).sort((a, b) => a.left - b.left);
    return { sheets, left: box(document.getElementById("left")), right: box(document.getElementById("right")), words: box(document.querySelector("#right p:nth-of-type(15)")), still: document.documentElement.scrollHeight <= innerHeight + 2 && scrollY === 0, h: innerHeight };
  });
  const two = await panes();
  assert.equal(two.sheets.length, 2, "both sheets are open: " + JSON.stringify(two));
  assert.ok(two.sheets[0].right <= two.left.right + 1, "the left pane's sheet stays in its pane, off the right one: " + JSON.stringify(two));
  assert.ok(two.sheets[1].left >= two.right.left - 1, "the right pane's sheet stays in its pane: " + JSON.stringify(two));
  assert.ok(two.sheets.every((s) => s.bottom <= two.h + 1), "neither sheet hangs below the window: " + JSON.stringify(two));
  assert.ok(two.still, "the page under the panes doesn't scroll: " + JSON.stringify(two));
  await pf.evaluate(() => { document.getElementById("right").scrollTop += 60; });
  await pf.waitForTimeout(200);
  const after = await panes();
  assert.ok(Math.abs((after.sheets[1].top - after.words.top) - (two.sheets[1].top - two.words.top)) < 2, "the right sheet follows its words: " + JSON.stringify({ two, after }));
  assert.ok(Math.abs(after.sheets[0].top - two.sheets[0].top) < 1, "…and the left one stays on its own: " + JSON.stringify({ two, after }));
  assert.deepEqual(errors, []);
  console.log("✓ on a page of panes, each Ask's sheet stays in its own pane and the page under them never scrolls");

  // an app that fills the window and redraws itself: a conversation's sheet hanging low made the page read as scrolling,
  // so every redraw swapped the sheet for a new empty one elsewhere, and the follow-up being typed was lost
  const APP = PANES.replace("body{", "body{overflow:hidden;").replace("<body>", `<body><script>setInterval(() => { document.getElementById("left").dataset.t = Date.now(); document.getElementById("left").firstElementChild.textContent = "left " + Date.now(); }, 200)</script>`);
  const ap = await api(`/api/boards/${board.id}/resources`, "POST", { filename: "app.html", base64: Buffer.from(APP).toString("base64"), pair: true });
  await page.goto(`${base}/?board=${board.id}&pair=${ap.state.pairs.find((p) => p.resourceId === ap.id).id}`, { waitUntil: "networkidle" });
  const af = await (await page.waitForSelector("iframe.html-frame")).contentFrame();
  await af.locator("#right p").nth(14).waitFor({ timeout: 15000 });
  await af.locator("#right p:nth-of-type(15)").selectText();
  await af.locator("#right p:nth-of-type(15)").dispatchEvent("mouseup");
  const line = af.locator("strata-fold textarea.fi-q").last();
  await line.fill("what do these words say?"); await line.press("Enter");
  await af.waitForFunction(() => [...document.querySelectorAll("strata-fold")].some((h) => h.shadowRoot?.querySelectorAll(".fi-turn").length >= 2), null, { timeout: 8000 });
  await af.waitForTimeout(600);
  await af.evaluate(() => { window.__sheet = [...document.querySelectorAll("strata-fold")].find((h) => h.shadowRoot?.querySelector(".fi.asked")); });
  await line.click();
  await page.keyboard.type("and the follow-up?", { delay: 80 });
  await af.waitForTimeout(800);
  const typed = await af.evaluate(() => {
    const now = [...document.querySelectorAll("strata-fold")].find((h) => h.shadowRoot?.querySelector(".fi.asked"));
    return { same: now === window.__sheet, value: now?.shadowRoot.querySelector(".fi-q")?.value ?? null, focused: now?.shadowRoot.activeElement?.tagName ?? null };
  });
  assert.deepEqual(typed, { same: true, value: "and the follow-up?", focused: "TEXTAREA" }, "the sheet being typed in stays put, with its words and the caret");
  assert.deepEqual(errors, []);
  console.log("✓ on an app that fills the window and redraws itself, a follow-up being typed stays in its sheet");
} finally { await browser.close(); await api(`/api/boards/${board.id}`, "DELETE"); }
