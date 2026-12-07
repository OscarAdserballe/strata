// node tools/placement-check.mjs [base] [--write] [--scene desk|zoomed|phone] [--page prose|live|pdf|slides]: every card, ask and note opens within 40px of its words
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { pdfOf } from "./fixture-pdf.mjs";
import { serveRoom } from "./race/serve.mjs";

const argv = process.argv.slice(2);
// with no room named, a fresh one of its own
const room = argv.some((a) => /^https?:\/\//.test(a)) ? null : await serveRoom({ label: "placement", seed: false });
const base = (argv.find((a) => /^https?:\/\//.test(a)) || room.base).replace(/\/+$/, "");
const WRITE = argv.includes("--write");
const pick_ = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
const NEAR = 40;
const LIST = new URL("./placement-misses.json", import.meta.url);
const known = JSON.parse(readFileSync(LIST, "utf8"));
const DESK = { viewport: { width: 1440, height: 900 } };
// a desktop with a margin for the sheets, the same with the page zoomed to 150%, and a phone with no margin
const SCENES = { desk: { device: DESK, store: {} }, zoomed: { device: DESK, store: { "strata.pz": "1.5" } }, phone: { device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, store: {} } };

const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const KINDS = ["card", "note", "ask"];
const filler = (n, tag) => Array.from({ length: n }, (_, i) => `Filler ${tag} ${i} keeps the next passage well clear of this one, so no two sheets share a place on the page.`).join(" ");
// every item's words are its own, so the check finds them by their text alone, with no help from the app
const words = (kind, place) => `${kind} words ${place.replace(/-/g, " ")} lie exactly here`;
const LONG = (kind) => `${kind} words wrapped across lines begin near the end of one line of this passage and carry on well into the next line, so the quote is broken by a wrap`;

// ── the pages: each item is { label, kind, quote, page? }, in the order they read ──────────────────────────────
const PROSE_PLACES = ["paragraph", "list-item", "bold", "heading", "table-cell", "blockquote", "wrapped"];
function prose() {
  const items = [], out = ["# Placement fixture", "", filler(4, "intro"), ""];
  for (const kind of KINDS) for (const place of PROSE_PLACES) {
    const q = place === "wrapped" ? LONG(kind) : words(kind, place);
    items.push({ label: `prose/${kind}/${place}`, kind, quote: q });
    if (place === "paragraph") out.push(`Before them. ${q}, in a plain paragraph.`);
    else if (place === "list-item") out.push(`- A first item to lead the list.\n- ${q}, in a list item.\n- A last item.`);
    else if (place === "bold") out.push(`Inline: **${q}**, in bold.`);
    else if (place === "heading") out.push(`## ${q}`);
    else if (place === "table-cell") out.push(`| Left | Right |\n| --- | --- |\n| a cell | ${q} |`);
    else if (place === "blockquote") out.push(`> ${q}, in a quote block.`);
    else out.push(`A long one. ${q}, and then the sentence ends.`);
    out.push("", filler(5, `${kind}-${place}`), "");
  }
  for (let i = 0; i < 30; i++) out.push(filler(2, `tail-${i}`), "");
  for (const kind of KINDS) {
    items.push({ label: `prose/${kind}/far-down`, kind, quote: words(kind, "far-down") });
    out.push(`Far down: ${words(kind, "far-down")}.`, "", filler(5, `far-${kind}`), "");
  }
  // a Mermaid chart is drawn lazily, after the sheets under it are placed
  out.push("```mermaid\ngraph TD\n  A[Words] --> B[Sheet]\n  B --> C[Reader]\n  C --> D[Card]\n  D --> E[Note]\n  E --> F[Ask]\n```", "");
  for (const kind of KINDS) {
    items.push({ label: `prose/${kind}/below-late-chart`, kind, quote: words(kind, "below-late-chart") });
    out.push(`Under the chart: ${words(kind, "below-late-chart")}.`, "", filler(5, `chart-${kind}`), "");
  }
  return { name: "prose", filename: "placement.md", text: out.join("\n"), items };
}

// a live page: HTML with a script, so it runs in the sandbox, with the boxes a page can put words in
const LIVE_PLACES = ["paragraph", "list-item", "bold", "heading", "table-cell", "grid-cell", "scroll-box"];
function live() {
  const items = [], body = [`<h1>Live placement fixture</h1><p>${filler(4, "intro")}</p>`];
  for (const kind of KINDS) for (const place of LIVE_PLACES) {
    const q = words(kind, place);
    items.push({ label: `live/${kind}/${place}`, kind, quote: q });
    if (place === "paragraph") body.push(`<p>Before them. ${q}, in a plain paragraph.</p>`);
    else if (place === "list-item") body.push(`<ul><li>A first item.</li><li>${q}, in a list item.</li><li>A last item.</li></ul>`);
    else if (place === "bold") body.push(`<p>Inline: <b>${q}</b>, in bold.</p>`);
    else if (place === "heading") body.push(`<h2>${q}</h2>`);
    else if (place === "table-cell") body.push(`<table border="1"><tr><th>Left</th><th>Right</th></tr><tr><td>a cell</td><td>${q}</td></tr></table>`);
    else if (place === "grid-cell") body.push(`<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px"><div>${q}. ${filler(6, `cell-${kind}`)}</div><div>A narrow side column.</div></div>`);
    else body.push(`<div style="height:320px;overflow:auto;border:1px solid #ccc;padding:0 12px"><p>${filler(3, `box-top-${kind}`)}</p><p>${q}, inside a box that scrolls.</p><p>${filler(10, `box-end-${kind}`)}</p></div>`);
    body.push(`<p>${filler(5, `${kind}-${place}`)}</p>`);
  }
  for (let i = 0; i < 30; i++) body.push(`<p>${filler(2, `tail-${i}`)}</p>`);
  for (const kind of KINDS) {
    items.push({ label: `live/${kind}/far-down`, kind, quote: words(kind, "far-down") });
    body.push(`<p>Far down: ${words(kind, "far-down")}.</p><p>${filler(5, `far-${kind}`)}</p>`);
  }
  // the page's own script grows a block a moment after load, as a chart or a tab drawn by a script does
  body.push(`<div id="late"></div>`);
  for (const kind of KINDS) {
    items.push({ label: `live/${kind}/below-late-block`, kind, quote: words(kind, "below-late-block") });
    body.push(`<p>Under the late block: ${words(kind, "below-late-block")}.</p><p>${filler(5, `late-${kind}`)}</p>`);
  }
  const grow = `addEventListener("load", () => setTimeout(() => { const d = document.getElementById("late"); d.style.height = "260px"; d.textContent = "Drawn late by the page's script."; }, 1500))`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Live placement fixture</title><style>body{font:16px/1.5 Georgia,serif;max-width:720px;margin:24px auto;padding:0 16px}</style><script>${grow}</script></head><body>${body.join("\n")}</body></html>`;
  return { name: "live", filename: "placement.html", base64: Buffer.from(html).toString("base64"), items };
}

// a portrait PDF, three pages a kind: a line mid-page, words wrapped across lines, the top of the next page, the foot of the last
const PDF_PLACES = ["mid-page", "wrapped", "next-page-top", "last-page-foot"];
function pdf() {
  const items = [], pages = [], para = (tag) => ({ text: filler(3, tag), below: 9 });
  KINDS.forEach((kind, k) => {
    const at = { "mid-page": 3 * k + 1, wrapped: 3 * k + 1, "next-page-top": 3 * k + 2, "last-page-foot": 3 * k + 3 };
    for (const place of PDF_PLACES) items.push({ label: `pdf/${kind}/${place}`, kind, quote: place === "wrapped" ? LONG(kind) : words(kind, place), page: at[place] });
    pages.push([{ text: `Placement fixture: ${kind}`, size: 20, bold: true, above: 20, below: 16 }, para(`${kind}-a`), para(`${kind}-b`),
      { text: `Before them. ${words(kind, "mid-page")}, mid page.`, below: 9 }, para(`${kind}-c`), para(`${kind}-d`),
      { text: `A long one. ${LONG(kind)}, then it ends.`, below: 9 }, para(`${kind}-e`), para(`${kind}-f`)]);
    pages.push([{ text: `${words(kind, "next-page-top")}.`, below: 9 }, para(`${kind}-g`), para(`${kind}-h`), para(`${kind}-i`)]);
    pages.push([...["j", "k", "l", "m", "n", "o", "p", "q"].map((t) => para(`${kind}-${t}`)), { text: `${words(kind, "last-page-foot")}.`, below: 9 }]);
  });
  const built = pdfOf(pages);
  return { name: "pdf", filename: "placement.pdf", base64: built.bytes.toString("base64"), pageText: built.pageText, items };
}

// slides: a landscape deck, read a slide at a time, where a sheet lies over the slide
function slides() {
  const items = [], pages = [];
  KINDS.forEach((kind, i) => {
    pages.push([{ text: `Slide ${i + 1}`, size: 28, bold: true, above: 30, below: 22 }, { text: `- A first bullet on slide ${i + 1}`, size: 17, below: 12 },
      { text: `- ${words(kind, "bullet")}`, size: 17, below: 12 }, { text: `- A last bullet on slide ${i + 1}`, size: 17, below: 12 }]);
    items.push({ label: `slides/${kind}/bullet`, kind, quote: words(kind, "bullet"), page: i + 1 });
  });
  const built = pdfOf(pages, { slide: true });
  return { name: "slides", filename: "placement-slides.pdf", base64: built.bytes.toString("base64"), pageText: built.pageText, items };
}

// ── in the page ──────────────────────────────────────────────────────────────────────────────────────────────
// the quote's range, matched ignoring whitespace and outside any sheet; null unless it is on the page exactly once
const install = (frame) => frame.evaluate(() => {
  if (window.__words) return;
  window.__words = (quote, scope) => {
    const root = document.querySelector(scope) || document.body;
    const skip = (n) => { for (let e = n.parentElement; e; e = e.parentElement) if (/^(SCRIPT|STYLE|STRATA-FOLD|STRATA-LAYER)$/.test(e.tagName) || e.classList.contains("layer-plane") || e.classList.contains("katex-mathml")) return true; return false; };
    const at = [];
    let flat = "";
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (skip(n)) continue;
      const t = n.textContent;
      for (let i = 0; i < t.length; i++) if (!/\s/.test(t[i])) { flat += t[i]; at.push([n, i]); }
    }
    const needle = quote.replace(/\s+/g, ""), k = flat.indexOf(needle);
    if (k < 0 || flat.indexOf(needle, k + 1) >= 0) return null;
    const r = document.createRange();
    r.setStart(at[k][0], at[k][1]); r.setEnd(at[k + needle.length - 1][0], at[k + needle.length - 1][1] + 1);
    return r;
  };
  window.__box = (quote, scope) => {
    const r = window.__words(quote, scope), rs = r ? [...r.getClientRects()].filter((b) => b.width > 0 && b.height > 0) : [];
    return rs.length ? { top: Math.min(...rs.map((b) => b.top)), bottom: Math.max(...rs.map((b) => b.bottom)), x: rs[0].left + Math.min(6, rs[0].width / 2), y: rs[0].top + rs[0].height / 2 } : null;
  };
  // the sheet holding an item, in the reader's plane or a live page's layer
  window.__sheet = (id) => [...document.querySelectorAll(".layer-plane > div"), ...document.querySelectorAll("strata-fold")]
    .find((h) => (h.shadowRoot ?? h).querySelector(`.fi[data-id="${CSS.escape(id)}"]`) && getComputedStyle(h).display !== "none" && h.getBoundingClientRect().height > 0) ?? null;
});
const inFrame = async (frame, fn, arg) => { await install(frame); return frame.evaluate(fn, arg); };

// one tab on one source: finds words, picks them, and finds, opens and shuts the sheets on them
function reader(page) {
  let f = null, frame = null, scope = null;
  const self = {
    async open(fixture) {
      f = fixture;
      await page.goto(`${base}/?board=${f.board}&pair=${f.pair}`, { waitUntil: "networkidle" });
      if (f.name === "live") {
        frame = await (await page.waitForSelector("iframe.html-frame", { timeout: 15000 })).contentFrame();
        scope = "body";
        await frame.waitForSelector("h1", { timeout: 15000 });
      } else {
        frame = page.mainFrame();
        scope = f.name === "prose" ? ".page-col" : ".page";
        await page.waitForSelector(f.name === "prose" ? ".page-col.prose p" : ".slide .tlayer", { timeout: 30000 });
      }
      // past the live page's late block and the lazy chart
      await page.waitForTimeout(2500);
    },
    // brings the words a third of the way down their scroller; where they are then, in their frame's pixels
    async reach(it) {
      if (it.page) {
        await frame.evaluate((n) => document.querySelector("#pg-" + n)?.scrollIntoView({ block: "start" }), it.page);
        await frame.waitForFunction(([n, q]) => document.querySelector(`#pg-${n} .tlayer`)?.textContent.replace(/\s+/g, "").includes(q.replace(/\s+/g, "")), [it.page, it.quote], { timeout: 15000 });
      }
      for (let i = 0; i < 2; i++) {
        await inFrame(frame, ([quote, scope]) => {
          const r = window.__words(quote, scope), el = r?.startContainer.parentElement, sc = document.querySelector(".page");
          el?.scrollIntoView({ block: "center" });
          // a zoomed page scrolls in its own unzoomed pixels
          const z = sc ? sc.getBoundingClientRect().width / sc.offsetWidth || 1 : 1;
          if (sc && el && sc.contains(el)) sc.scrollTop += (r.getBoundingClientRect().top - (sc.getBoundingClientRect().top + sc.getBoundingClientRect().height / 3)) / z;
        }, [it.quote, scope]);
        await page.waitForTimeout(150);
      }
      const box = await self.still(() => inFrame(frame, ([quote, scope]) => window.__box(quote, scope), [it.quote, scope]));
      assert.ok(box, `${it.label}: the fixture's words are on the page, once`);
      return box;
    },
    // a reading taken until two in a row agree, so a sheet still gliding or a page still drawing is waited out
    async still(read) {
      let was = await read();
      for (let i = 0; i < 30; i++) {
        await page.waitForTimeout(120);
        const now = await read();
        if (JSON.stringify(now) === JSON.stringify(was)) return now;
        was = now;
      }
      return was;
    },
    // picks exactly the words and lets go, as the end of a drag does
    async pick(it) {
      const box = await self.reach(it);
      if (f.name === "live") {
        await inFrame(frame, ([quote, scope]) => { const r = window.__words(quote, scope); getSelection().removeAllRanges(); getSelection().addRange(r); r.startContainer.parentElement.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); }, [it.quote, scope]);
        return;
      }
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await inFrame(frame, ([quote, scope]) => { const r = window.__words(quote, scope); getSelection().removeAllRanges(); getSelection().addRange(r); }, [it.quote, scope]);
      await page.mouse.up();
    },
    async click(x, y) {
      if (f.name === "live") await frame.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true, composed: true, button: 0 })), [x, y]);
      else await page.mouse.click(x, y);
      await page.waitForTimeout(250);
    },
    sheet: (id) => self.still(() => inFrame(frame, (id) => { const h = window.__sheet(id); if (!h) return null; const b = h.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; }, id)),
    async shut(id) {
      await inFrame(frame, (id) => (window.__sheet(id)?.shadowRoot ?? window.__sheet(id))?.querySelector(".fold-shut")?.click(), id);
      await page.waitForTimeout(150);
    },
    // the ticks beside passages in the window, nearest these words first, and how many lie outside it
    ticks: (box) => frame.evaluate((box) => {
      const all = [...document.querySelectorAll(".ftick"), ...[...document.querySelectorAll("strata-fold")].flatMap((h) => [...(h.shadowRoot?.querySelectorAll(".ftick") ?? [])])]
        .map((t) => t.getBoundingClientRect()).filter((r) => r.height > 0);
      const shown = all.filter((r) => r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight);
      return { off: all.length - shown.length, near: shown.map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, d: Math.abs(r.top + r.height / 2 - (box.top + box.bottom) / 2) })).sort((a, b) => a.d - b.d).slice(0, 3) };
    }, box),
    locator: (css) => frame.locator(css),
  };
  return self;
}

// ── seeding ──────────────────────────────────────────────────────────────────────────────────────────────────
const board = (await api("/api/boards", "POST", { title: `Placement fixture ${Date.now()}` })).board;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const fixtures = [prose(), live(), pdf(), slides()];
const results = [], errors = [];
try {
  for (const f of fixtures) {
    const r = await api(`/api/boards/${board.id}/resources`, "POST", { filename: f.filename, pair: true, ...(f.text ? { text: f.text } : { base64: f.base64, pageText: f.pageText }) });
    f.board = board.id;
    f.resource = r.id;
    // cards come the way an agent writes them: a tree, and cards on verbatim quotes
    const cards = f.items.filter((it) => it.kind === "card");
    const tree = { title: f.name, question: "Where do the sheets open?", nodes: [{ label: "placement", kind: "claim", anchor: "#placement-fixture", children: [] }] };
    await api(`/api/boards/${board.id}/resources/${r.id}/tree`, "PUT", { tree, cards: cards.map((it) => ({
      node: "n1", type: "flashcard", source: `${it.page ? `p. ${it.page} · ` : ""}quote: ${JSON.stringify(it.quote)}`, front: `Which sheet is ${it.label}?`, back: it.label,
    })) });
    const pair = (await api(`/api/boards/${board.id}`)).pairs.find((p) => p.resourceId === r.id);
    f.pair = pair.id;
    const deck = await api(`/api/decks/${pair.deck}`);
    for (const it of cards) it.id = deck.cards.find((c) => c.back === it.label)?.id ?? null;
  }

  // notes and asks are made as the reader makes them: the bar's mode, then words picked; a tab a source, side by side
  await Promise.all(fixtures.map(async (f) => {
    const seeding = await browser.newContext({ ...DESK, serviceWorkers: "block" });
    const page = await seeding.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const mode = (name) => page.locator(".rbar-modes").getByRole("radio", { name, exact: true }).click();
    const tab = reader(page);
    await tab.open(f);
    await mode("Note");
    for (const it of f.items.filter((x) => x.kind === "note")) {
      const made = page.waitForResponse((res) => res.request().method() === "POST" && /\/marks$/.test(res.url()), { timeout: 8000 });
      await tab.pick(it);
      it.id = (await (await made).json()).id;
      const edit = tab.locator(".fi-edit:visible").first();
      await edit.waitFor({ timeout: 8000 });
      const saved = page.waitForResponse((res) => res.request().method() === "PATCH" && res.url().includes(it.id), { timeout: 8000 });
      await edit.fill(`note on ${it.label}`);
      await edit.press("Escape");
      await saved;
    }
    await mode("Ask");
    for (const it of f.items.filter((x) => x.kind === "ask")) {
      await tab.pick(it);
      const q = tab.locator(".fi.asked:not(:has(.fi-turn)) .fi-q:visible").first();
      await q.waitFor({ timeout: 8000 });
      await q.fill(`where is ${it.label}?`);
      const asked = page.waitForResponse((res) => res.request().method() === "POST" && /\/chat$/.test(res.url()), { timeout: 15000 });
      await q.press("Enter");
      const res = await asked;
      it.id = JSON.parse(res.request().postData()).ask.id;
      await res.finished();
      await page.waitForTimeout(300);
      await tab.shut(it.id);
    }
    await mode("Read");
    await seeding.close();
  }));

  // ── on a fresh load in each scene, a tab a source side by side: first every sheet that opened by itself, among the
  // others, then each one alone, top to bottom ─────────────────────────────────────────────────────────────────────
  for (const [scene, { device, store }] of Object.entries(SCENES)) await Promise.all(fixtures.map(async (f) => {
    if ((pick_("--scene") && pick_("--scene") !== scene) || (pick_("--page") && pick_("--page") !== f.name)) return;
    // a fresh profile: no sheet the seeding opened, moved or shut is remembered
    const context = await browser.newContext({ ...device, serviceWorkers: "block" });
    await context.addInitScript((store) => { try { for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); } catch { /* no storage */ } }, store);
    const view = await context.newPage();
    view.on("pageerror", (e) => errors.push(e.message));
    const t = reader(view);
    await t.open(f);
    const verdict = (label, kind, w, s, how, off = 0) => {
      // nearest edge to nearest edge: a sheet under its words, beside them in the margin, or over them
      const gap = s ? Math.max(0, s.top - w.bottom, w.top - s.bottom) : null;
      const side = !s ? "" : s.top >= w.bottom ? "below" : s.bottom <= w.top ? "above" : "level with";
      results.push({ label, page: f.name, kind, ok: gap !== null && gap <= NEAR, gap, why: gap === null ? `never opened: not by itself, nor from its words, nor from a tick in the window${off ? ` (${off} tick${off > 1 ? "s" : ""} outside it)` : ""}` : `${Math.round(gap)}px ${side} its words, opened ${how}` });
    };
    for (const it of f.items) {
      if (!it.id) continue;
      const w = await t.reach(it), s = await t.sheet(it.id);
      if (s) verdict(`${it.label} @${scene} among others`, it.kind, w, s, "by itself");
    }
    for (const it of f.items) {
      const label = `${it.label} @${scene}`;
      if (!it.id) { results.push({ label, page: f.name, kind: it.kind, ok: false, why: "never saved" }); continue; }
      let w = await t.reach(it), s = await t.sheet(it.id), how = "by itself";
      if (!s) { await t.click(w.x, w.y); s = await t.sheet(it.id); how = "from its words"; }
      // what doesn't open from its words has a tick beside its passage
      let off = 0;
      if (!s) { const ticks = await t.ticks(w); off = ticks.off; for (const tick of ticks.near) { await t.click(tick.x, tick.y); s = await t.sheet(it.id); if (s) { how = "from a tick"; break; } } }
      if (s) { w = await t.reach(it); s = await t.sheet(it.id) ?? s; }
      verdict(label, it.kind, w, s, how, off);
      if (!s && process.env.SHOTS) await view.screenshot({ path: `${process.env.SHOTS}/${label.replace(/[^a-z0-9]+/gi, "_")}.png` });
      // shut, so the next sheet down lies where it would alone
      if (s) await t.shut(it.id);
    }
    await context.close();
  }));
} finally {
  await browser.close();
  await api(`/api/boards/${board.id}`, "DELETE").catch(() => {});
  await room?.stop();
}

// ── the verdict ──────────────────────────────────────────────────────────────────────────────────────────────
results.sort((a, b) => a.label.localeCompare(b.label));
// within this of the line, fonts and runners can tip it either way: it neither adds a miss nor takes one off the list
const DOUBT = 10;
const doubtful = (r) => r.gap != null && Math.abs(r.gap - NEAR) <= DOUBT;
for (const r of results) console.log(`${r.ok ? "ok  " : "MISS"} ${r.label.padEnd(46)} ${r.why}${doubtful(r) ? "  (near the line)" : ""}`);
const misses = results.filter((r) => !r.ok).map((r) => r.label);
console.log(`\n${"".padEnd(8)}${KINDS.map((k) => k.padStart(8)).join("")}   (misses / items)`);
for (const f of fixtures) console.log(f.name.padEnd(8) + KINDS.map((k) => {
  const all = results.filter((r) => r.page === f.name && r.kind === k);
  return `${all.filter((r) => !r.ok).length}/${all.length}`.padStart(8);
}).join(""));
console.log(`\n${misses.length} of ${results.length} open more than ${NEAR}px from their words, or never open`);
if (errors.length) console.log("page errors:", [...new Set(errors)]);
const measured = new Set(results.map((r) => r.label));
if (WRITE) {
  const list = [...known.filter((m) => !measured.has(m)), ...misses].sort();
  writeFileSync(LIST, JSON.stringify(list, null, 2) + "\n");
  console.log(`wrote ${list.length} misses to tools/placement-misses.json`);
  process.exit(0);
}
const added = results.filter((r) => !r.ok && !known.includes(r.label) && !doubtful(r)).map((r) => r.label);
const mended = results.filter((r) => r.ok && known.includes(r.label) && !doubtful(r)).map((r) => r.label);
if (added.length) console.error(`\nnew misses, not in tools/placement-misses.json:\n  ${added.join("\n  ")}`);
if (mended.length) console.error(`\nlanding now but still listed in tools/placement-misses.json, so take them off:\n  ${mended.join("\n  ")}`);
if (!added.length && !mended.length) console.log("the misses are the ones listed in tools/placement-misses.json, no more and no fewer");
process.exit(added.length || mended.length ? 1 : 0);
