import assert from "node:assert/strict";
import { chromium } from "playwright";
import { book } from "./fixture-pdf.mjs";
import { compileQuote, quoteAnchor } from "../shared/reading/compile-quote.ts";

// node tools/beside-smoke.mjs [base] [--shots dir]: the concept tree beside a PDF with a primer: claims jump to their words and take notes.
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
// a page's running head and first words are what is its own: the fixture repeats its paragraphs
const wordsOn = (p) => pageText[p - 1].split(/\s+/).filter(Boolean).slice(0, 14).join(" ");
const placed = (p) => { const r = compileQuote(wordsOn(p), { pages: pageText }); assert.ok(r.ok, r.error); return quoteAnchor(wordsOn(p), r.at); };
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
  assert.equal(await page.locator(".pb-faces button").allTextContents().then((t) => t.join()), "primer", "a source with no tree offers no tree");
  console.log("✓ a source with no tree yet shows its primer's own page beside it");

  const tree = { title: "Markets", question: "What holds a market together?", nodes: [{ label: "Repetition holds a market together", kind: "synthesis", anchor: placed(3), questions: ["What holds it?"], children: [
    { label: "The one-shot game falls apart", kind: "concept", anchor: placed(4), questions: ["Why?"], children: [] },
    { label: "Patience is what repetition buys", kind: "mechanism", anchor: placed(7), questions: ["What does it buy?"], children: [
      { label: "Punishment never reached still works", kind: "concept", anchor: "section-one-p9", excerpt: wordsOn(9), questions: ["How?"], children: [] }] }] }] };
  await api(`/api/boards/${board.id}/resources/${paper.id}/tree`, "PUT", { tree, cards: [{ node: "n1.1", type: "flashcard", source: placed(4), front: "Why does it fall apart?", back: "Nobody waits." }] });
  await page.goto(open, { waitUntil: "networkidle" });
  await page.waitForSelector('.primer-beside [data-claim="n1.2"]', { timeout: 15000 });
  assert.equal(await page.locator(".pb-q").textContent(), "What holds a market together?");
  await shot("1-open");

  // a claim lands on its own words, and the claim being read lights
  const claim = (id) => page.locator(`.primer-beside [data-claim="${id}"] > .trow`);
  const inView = () => page.evaluate(() => {
    const h = CSS.highlights.get("strata-claim"), r = h && [...h][0]?.getBoundingClientRect(), s = document.querySelector(".page").getBoundingClientRect();
    return !!r && r.height > 0 && r.top >= s.top && r.bottom <= s.bottom;
  });
  await claim("n1.2").locator(".tanchor").click();
  await page.waitForFunction(() => CSS.highlights.has("strata-claim"), null, { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.ok(await inView(), "the claim's words are washed, in view");
  await page.waitForSelector('.tnode.here[data-claim="n1.2"]', { timeout: 5000 });
  await shot("2-claim");
  console.log("✓ a claim jumps to its own words, and lights while its page is read");

  // a claim under a shut one, placed by its page and excerpt as generated trees are, takes a note on its words
  await claim("n1.2").locator(".tclaim").click();
  await claim("n1.2.1").hover();
  await claim("n1.2.1").locator(".tnotebtn").click();
  const box = page.locator(".page .fold textarea");
  await box.waitFor({ timeout: 8000 });
  await page.keyboard.type("does this survive noise?");
  await page.waitForTimeout(300);
  await shot("3-writing");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-claim="n1.2.1"] .tnotes button', { timeout: 8000 });
  const marks = async () => (await api(`/api/boards/${board.id}`)).marks.filter((m) => m.resourceId === paper.id);
  await page.waitForTimeout(500);
  const [m, ...more] = await marks();
  assert.equal(more.length, 0, "one note, one mark");
  assert.equal(m.note, "does this survive noise?");
  assert.equal(m.page, 9);
  assert.ok(m.rects.length > 0 && m.quote.startsWith("One, page"), JSON.stringify(m));
  await shot("4-noted");
  // asked again, the same words open the same note
  await claim("n1.2.1").hover();
  await claim("n1.2.1").locator(".tnotebtn").click();
  await page.waitForTimeout(1500);
  assert.equal((await marks()).length, 1, "the note already there opens; no second mark is made");
  console.log("✓ a note on a claim is a note on its words in the paper, and shows under the claim");

  await page.keyboard.press("Escape");
  await page.locator(".pb-faces button", { hasText: "primer" }).click();
  await (await (await page.waitForSelector(".primer-beside iframe.html-frame")).contentFrame()).waitForSelector("#own");
  await shot("5-primer");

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
  await shot("6-wide");
  await drag(-200);
  const w2 = await wide();
  assert.ok(Math.abs(w1 - w2 - 200) < 4, `dragged 200 narrower, across the primer's frame: ${w1} → ${w2}`);
  await page.mouse.move(400, 500);
  assert.equal(await wide(), w2, "let go, the bar stays put");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".primer-beside iframe.html-frame");
  assert.ok(Math.abs(await wide() - w2) < 2, "the width is remembered");
  console.log("✓ the bar resizes the column both ways, over the primer's page too, and is remembered");
  await page.locator(".pb-ico", { hasText: "✕" }).click();
  await page.waitForSelector(".primer-beside", { state: "detached" });
  await page.keyboard.press("g");
  await page.waitForSelector(".primer-beside");
  assert.deepEqual(errors, []);
  console.log("✓ the primer's page is the other face, and g puts the column away and back");
} finally { await browser.close(); }
