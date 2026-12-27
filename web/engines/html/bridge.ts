// Runs inside the sandboxed page. Marks are CSS highlights; layers lie over the page, outside its body, and draw
// inside shadow roots, so the page's styles never reach them and its text walk never reads them.

import type { FloatDoor } from "../fold/float.ts";
import { EDGE, STRATA, type Box, type Floated, type FromPage, type LiveMark, type ToPage } from "./protocol.ts";
import { slugOf } from "../../../shared/reading/prose-slugs.ts";
import { findQuote } from "../../../shared/reading/quote.ts";
import { pageApi } from "./page-state.ts";
import { type Deck, deckOf } from "./deck.ts";
import { FOLD_CSS, clearTicks, drawTick } from "../fold/view.ts";
import { type LayerDom, type LayerItem, type Place, type Spot, THREADS, layerDrawer, tintWords } from "../fold/layers.ts";
import { compileQuote, widenQuote } from "../../../shared/reading/compile-quote.ts";
import { sentenceAround } from "../../../shared/reading/sentence.ts";

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA"]);
const OURS = "strata-fold, strata-layer";
const send = (m: FromPage) => parent.postMessage({ [STRATA]: m }, "*");

interface Walk { nodes: Text[]; starts: number[]; text: string; math: boolean }
// walked fresh each time: a page that redraws on input replaces its text nodes. KaTeX's MathML is hidden, so it is left out
function walk(math = false): Walk {
  const nodes: Text[] = [], starts: number[] = [];
  let text = "";
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n.nodeType !== 1 ? NodeFilter.FILTER_ACCEPT
      : SKIP.has((n as Element).tagName) || (!math && (n as Element).classList.contains("katex-mathml")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP,
  });
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) { nodes.push(n); starts.push(text.length); text += n.data; }
  return { nodes, starts, text, math };
}
// words picked before the walk left the MathML out may read it, so they are looked for again with it
const withMath = (wk: Walk): Walk | null => (wk.math || !document.querySelector(".katex-mathml") ? null : walk(true));

function offsetOf(wk: Walk, node: Node, off: number): number {
  if (node.nodeType === 3) {
    const i = wk.nodes.indexOf(node as Text);
    if (i >= 0) return wk.starts[i] + off;
    const m = node.parentElement?.closest(".katex-mathml");
    if (!m) return -1;
    node = m; off = m.childNodes.length;
  }
  const point = document.createRange();
  point.setStart(node, off);
  const i = wk.nodes.findIndex((n) => point.comparePoint(n, 0) >= 0);
  return i < 0 ? wk.text.length : wk.starts[i];
}

function rangeAt(wk: Walk, start: number, end: number): Range | null {
  const at = (o: number, endSide: boolean): [Text, number] | null => {
    for (let i = 0; i < wk.nodes.length; i++) {
      const s = wk.starts[i], e = s + wk.nodes[i].data.length;
      if (o < e || (endSide && o === e)) return [wk.nodes[i], Math.max(0, o - s)];
    }
    return null;
  };
  const a = at(start, false), b = at(end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  try { r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); } catch { return null; }
  return r;
}
const wordsAt = (wk: Walk, start: number, end: number, quote: string): Range | null => {
  const hit = wk.text.slice(start, end) === quote ? [start, end] : findQuote(wk.text, quote, start);
  if (hit) return rangeAt(wk, hit[0], hit[1]);
  const all = withMath(wk);
  return all ? wordsAt(all, start, end, quote) : null;
};

let marks: LiveMark[] = [], open: string | null = null;
const resolved = new Map<string, Range>();
const boxOutline = document.createElement("style");
const boxNamed = (id: string): Element | null => document.querySelector(`[data-strata-id="${CSS.escape(id)}"]`);
const H = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;

function paint() {
  resolved.clear();
  const wk = walk();
  const all: Range[] = [], noted: Range[] = [], on: Range[] = [];
  const boxes: string[] = [];
  for (const m of marks) {
    if (m.box) {
      if (boxNamed(m.box)) boxes.push(`[data-strata-id="${CSS.escape(m.box)}"]{outline:2px solid rgba(189,113,56,${m.id === open ? ".95" : m.note ? ".6" : ".35"});outline-offset:3px}`);
      continue;
    }
    const r = wordsAt(wk, m.start, m.end, m.quote);
    if (!r) continue;
    resolved.set(m.id, r);
    (m.id === open ? on : m.note ? noted : all).push(r);
  }
  boxOutline.textContent = boxes.join("\n");
  if (!H || !reg) return;
  reg.set("strata-mark", new H(...all));
  reg.set("strata-noted", new H(...noted));
  reg.set("strata-open", new H(...on));
}

let held: Map<Element, { top: number; tall: number }> | null = null;
function hold(on: boolean) {
  if (on) { held ??= new Map(); return; }
  const back = held;
  held = null;
  // two frames on: the pane beside us has just closed, and this window takes its new width with the next one
  if (back) requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const [el, was] of back) el.scrollTo({ top: was.top * (el.scrollHeight / was.tall), behavior: "instant" });
  }));
}

let litTimer: ReturnType<typeof setTimeout> | undefined;
function reveal(n: number, quote: string | null, slug: string | null, box: string | null) {
  const wk = walk();
  let r: Range | null = null;
  const el = box ? boxNamed(box) : null;
  if (el) { r = document.createRange(); r.selectNodeContents(el); }
  const hit = !r && quote ? findQuote(wk.text, quote) : null;
  if (hit) r = rangeAt(wk, hit[0], hit[1]);
  if (!r && slug) {
    const h = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].find((el) => el.id === slug || slugOf(el.textContent || "") === slug);
    if (h) { r = document.createRange(); r.selectNodeContents(h); }
  }
  send({ t: "revealed", n, found: !!r });
  if (!r) return;
  for (let el = r.startContainer.parentElement; el; el = el.parentElement) if (el instanceof HTMLDetailsElement) el.open = true;
  if (held) for (let el: Element | null = r.startContainer.parentElement; el; el = el.parentElement) {
    if (!held.has(el) && el.scrollHeight > el.clientHeight) held.set(el, { top: el.scrollTop, tall: el.scrollHeight });
  }
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  // the element, not the window: many pages scroll an inner container
  r.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  if (H && reg) {
    reg.set("strata-lit", new H(r));
    clearTimeout(litTimer);
    litTimer = setTimeout(() => reg.delete("strata-lit"), 2200);
  }
}

const boxOf = (b: DOMRect): Box => ({ left: b.left, top: b.top, width: b.width, height: b.height });

// a click on a box the page labelled offers it for a note, unless the click was meant for a control in it
const CONTROL = "a,button,input,select,textarea,label,summary,[contenteditable],[role=button]";
let pressed: { x: number; y: number; target: Element | null } | null = null;
function boxPicked(): Element | null {
  if (!pressed?.target || markAt(pressed.x, pressed.y) || pressed.target.closest(OURS)) return null;
  const el = pressed.target.closest("[data-strata-id]");
  return !el || pressed.target.closest(CONTROL) ? null : el;
}

// only the click itself picks a box: a later selection change (a note's own typing, a cleared pick) would pick it again
function reportSelection(click: boolean) {
  if (pressed?.target?.closest(OURS) || (!click && document.activeElement?.closest(OURS))) return;
  const sel = getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed || !sel.toString().trim()) {
    const el = click ? boxPicked() : null;
    if (!el) { send({ t: "unsel" }); return; }
    const head = el.querySelector("h1,h2,h3,h4,h5,h6,b,strong");
    const label = ((head?.textContent || el.textContent || "").replace(/\s+/g, " ").trim()).slice(0, 120) || (el.getAttribute("data-strata-id") || "");
    send({ t: "sel", start: 0, end: 0, quote: label, box: boxOf(el.getBoundingClientRect()), at: el.getAttribute("data-strata-id") });
    return;
  }
  const r = sel.getRangeAt(0), wk = walk();
  const start = offsetOf(wk, r.startContainer, r.startOffset), end = offsetOf(wk, r.endContainer, r.endOffset);
  if (start < 0 || end <= start) { send({ t: "unsel" }); return; }
  // the words a card made from this selection would sit on: grown until they are the page's alone
  const sep = blockText(wk), own = widenQuote(sep.text, sep.to(start), sep.to(end));
  send({ t: "sel", start, end, quote: wk.text.slice(start, end), box: boxOf(r.getBoundingClientRect()), own: own?.quote ?? null });
}

// the words a question asked with "/" hangs on: those picked, else the sentence at the top of the view
function hereNow() {
  const wk = walk(), sel = getSelection();
  if (sel && sel.rangeCount && !sel.isCollapsed && sel.toString().trim()) {
    const r = sel.getRangeAt(0), start = offsetOf(wk, r.startContainer, r.startOffset), end = offsetOf(wk, r.endContainer, r.endOffset);
    if (start >= 0 && end > start) { send({ t: "here", start, end, quote: wk.text.slice(start, end) }); return; }
  }
  const line = innerHeight * 0.12, probe = document.createRange();
  const i = wk.nodes.findIndex((n) => {
    if (!n.data.trim()) return false;
    probe.selectNodeContents(n);
    const b = probe.getBoundingClientRect();
    return b.height > 0 && b.bottom > line && b.top < innerHeight;
  });
  const sep = blockText(wk), at = i < 0 ? null : sentenceAround(sep.text, sep.to(wk.starts[i]));
  if (!at) { send({ t: "here", start: 0, end: 0, quote: "" }); return; }
  const start = sep.back(at.start), end = sep.back(at.end);
  send({ t: "here", start, end, quote: wk.text.slice(start, end) });
}

function markAt(x: number, y: number): { id: string; box: Box } | null {
  for (const [id, r] of resolved) {
    for (const b of r.getClientRects()) if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return { id, box: boxOf(b) };
  }
  for (const m of marks) {
    if (!m.box || !m.note) continue;
    const b = boxNamed(m.box)?.getBoundingClientRect();
    if (b && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return { id: m.id, box: boxOf(b) };
  }
  return null;
}

// ---- layers: the reader's notes and cards, laid over the page by the words they sit on ----

const TOKENS = `.strata-root{--ink:#2a241f;--ink-soft:#58514c;--ink-faint:#857f7a;--line:#e2ded7;--card-bg:#fffdfa;--accent:#41678a;--warn:#bd7138;--good:#587c5f;--fold-sunk:#f3f0e9;
--serif:"Spectral",Georgia,"Times New Roman",serif;--sans:"IBM Plex Sans",system-ui,sans-serif;--mono:"IBM Plex Mono",ui-monospace,monospace;
font:13px/1.4 var(--sans);color:var(--ink);text-align:left;letter-spacing:normal;text-transform:none;white-space:normal;}
.strata-root.fold{position:relative;}`;
let scale = 1;
// the page can't tell our elements from its own by tag alone, so its styles are kept out by the shadow root
function shadowHost(tag: string): { host: HTMLElement; root: HTMLElement } {
  const host = document.createElement(tag);
  host.style.cssText = "display:block;margin:0;padding:0;border:0;background:none;";
  const sh = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = FOLD_CSS + TOKENS;
  const root = document.createElement("div");
  root.className = "strata-root";
  sh.append(style, root);
  // typing in a fold must not reach the page's own shortcuts
  for (const ev of ["keydown", "keyup", "keypress"]) host.addEventListener(ev, (e) => e.stopPropagation());
  return { host, root };
}

interface PageSpot extends Spot { kind: "row" | "line" | "block" | "tab" | "app"; anchor: Element; lineEnd?: { node: Text; at: number } | null; boxes?: Element[] }
const keyOf = new WeakMap<Element, string>();
let keys = 0;
const keyFor = (el: Element) => { let k = keyOf.get(el); if (!k) keyOf.set(el, k = "p" + (++keys)); return k; };
// the body's own box, not the document's scroll height: our sheets hang off the root and would flip the answer back and forth
const fillsWindow = () => getComputedStyle(document.body).overflow === "hidden" && document.body.getBoundingClientRect().bottom <= innerHeight + 2;

// the boxes between some words and the window that scroll or clip: words outside one of them are out of sight
function boxesOf(el: Element | null): Element[] {
  const out: Element[] = [];
  for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.overflowX !== "visible" || cs.overflowY !== "visible") out.push(e);
  }
  return out;
}
// the box the words scroll in, when it is wide enough to read in: a page of panes lays each pane's sheets inside it
function paneOf(spot: PageSpot, z: number): DOMRect | null {
  for (const e of spot.boxes ?? []) {
    const cs = getComputedStyle(e);
    if (!/(auto|scroll)/.test(cs.overflowY + cs.overflowX)) continue;
    const r = e.getBoundingClientRect();
    if (r.width >= 320 * z) return r;
  }
  return null;
}
function inPane(p: Place, spot: PageSpot, z: number): Place {
  const r = paneOf(spot, z);
  if (!r) return p;
  const X = scrollX, Y = scrollY, left = r.left + X, right = r.right + X;
  const ceiling = Math.max(r.top, 0) + Y, floor = Math.min(r.bottom, innerHeight) + Y;
  // the room right of the pane is a margin only while nothing of the page is drawn there
  const y = Math.min(Math.max(r.top, 0) + 40, innerHeight - 1), beside = document.elementFromPoint(Math.min(r.right + 24, innerWidth - 1), y);
  const filled = r.right + 24 < innerWidth && !!beside && beside !== document.body && beside !== document.documentElement && !beside.closest(OURS);
  return { ...p, column: { left: Math.max(p.column.left, left), right: Math.min(p.column.right, right) }, left, width: filled ? Math.min(p.width, right) : p.width, ceiling, floor };
}
const outOfBox = (spot: PageSpot, top: number, bottom: number, left: number, right: number): boolean =>
  !!spot.boxes?.some((e) => { const c = e.getBoundingClientRect(); return bottom <= c.top || top >= c.bottom || right <= c.left || left >= c.right; });

function hiddenPanel(n: Node): HTMLElement | null {
  for (let e: HTMLElement | null = n.nodeType === 1 ? n as HTMLElement : n.parentElement; e && e !== document.body; e = e.parentElement) {
    if (e.hidden || getComputedStyle(e).display === "none") return e;
  }
  return null;
}
function lineEnd(r: Range, pre: Element): { node: Text; at: number } | null {
  const w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  let n = r.endContainer.nodeType === 3 ? r.endContainer as Text : null, from = n ? r.endOffset : 0;
  if (!n) { w.currentNode = r.endContainer; n = w.nextNode() as Text | null; }
  else w.currentNode = n;
  for (; n; n = w.nextNode() as Text | null, from = 0) { const i = n.data.indexOf("\n", from); if (i >= 0) return { node: n, at: i + 1 }; }
  return null;
}
// where the page may part: under a table row, after a line of code, or after the nearest block that stacks in its column
function boundary(r: Range): PageSpot | null {
  let el: Element | null = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer as Element : r.commonAncestorContainer.parentElement;
  if (!el) return null;
  const tr = el.closest("tr");
  if (tr) return { key: keyFor(tr), block: tr as HTMLElement, kind: "row", anchor: tr };
  const pre = el.closest("pre");
  if (pre) {
    const upTo = document.createRange(); upTo.setStart(pre, 0); upTo.setEnd(r.endContainer, r.endOffset);
    return { key: keyFor(pre) + ":" + upTo.toString().split("\n").length, block: pre as HTMLElement, kind: "line", anchor: pre, lineEnd: lineEnd(r, pre) };
  }
  const svg = el.closest("svg");
  if (svg) el = svg;
  for (; el && el !== document.body; el = el.parentElement) {
    const p = el.parentElement;
    if (!p) break;
    const cs = getComputedStyle(el), ps = getComputedStyle(p), pd = ps.display;
    const blocky = !cs.display.startsWith("inline") && cs.position !== "absolute" && cs.position !== "fixed" && cs.float === "none";
    const stacks = pd === "block" || pd === "flow-root" || pd === "list-item" || (pd.includes("flex") && ps.flexDirection.startsWith("column")) || (pd.includes("grid") && ps.gridTemplateColumns.split(" ").length < 2);
    if (blocky && stacks && el.tagName !== "SUMMARY") return { key: keyFor(el), block: el as HTMLElement, kind: "block", anchor: el };
  }
  return null;
}

// a card names its place by a quote or a heading's slug; one that names neither sits at the page's first words
// a card sits on its quote, compiled against the page's words like everywhere else, and nowhere if it doesn't compile
function cardRange(quote: string, wk = walk()): Range | null {
  const sep = blockText(wk), r = compileQuote(quote, { text: sep.text });
  if (r.ok) return rangeAt(wk, sep.back(r.at.start), sep.back(r.at.end));
  const all = withMath(wk);
  return all ? cardRange(quote, all) : null;
}

// the walk joins text nodes as they stand, so "<h1>Curve</h1><p>Each" reads "CurveEach": a quote is read with blocks apart
const BLOCKS = "p,li,dt,dd,h1,h2,h3,h4,h5,h6,pre,blockquote,td,th,caption,figcaption,div,section,article,header,footer,aside,nav,main,summary,label,button,option";
function blockText(wk: Walk): { text: string; back: (at: number) => number; to: (at: number) => number } {
  const starts: number[] = [];
  let text = "", last: Element | null = null;
  wk.nodes.forEach((n, i) => {
    const b = n.parentElement?.closest(BLOCKS) ?? null;
    if (i && b !== last) text += "\n";
    last = b; starts.push(text.length); text += n.data;
  });
  const back = (at: number): number => {
    let i = starts.length - 1;
    while (i > 0 && starts[i] > at) i--;
    return i < 0 ? at : wk.starts[i] + Math.min(at - starts[i], wk.nodes[i].data.length);
  };
  const to = (at: number): number => {
    let i = wk.starts.length - 1;
    while (i > 0 && wk.starts[i] > at) i--;
    return i < 0 ? at : starts[i] + (at - wk.starts[i]);
  };
  return { text, back, to };
}

const sheets = new Map<string, { host: HTMLElement; root: HTMLElement }>();
let overlay: { host: HTMLElement; root: HTMLElement } | null = null;
function ticksRoot(): HTMLElement {
  if (!overlay || !overlay.host.isConnected) {
    overlay = shadowHost("strata-layer");
    overlay.host.style.cssText += "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483000;";
    document.documentElement.append(overlay.host);
  }
  return overlay.root;
}
// the sheets lie on their own plane over the page, in the document's coordinates, so they scroll with it
let plane: HTMLElement | null = null;
function planeEl(): HTMLElement {
  if (!plane || !plane.isConnected) {
    plane = document.createElement("strata-layer");
    plane.style.cssText = "display:block;position:absolute;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483001;";
    document.documentElement.append(plane);
  }
  return plane;
}

let ticked: { wrap: HTMLElement; spot: PageSpot; css: string }[] = [];
function tickCss(spot: PageSpot): string {
  const z = scale || 1, b = spot.block.getBoundingClientRect();
  // a passage's tick hangs off its column's edge; a tab's or a box's sits on its corner
  const edge = spot.kind === "tab" || spot.kind === "app" ? b.right + 30 : Math.max(b.right, spot.block.parentElement?.getBoundingClientRect().right ?? b.right);
  const off = outOfBox(spot, b.top, b.bottom, b.left, b.right) ? "display:none;" : "";
  return `position:absolute;left:${(b.left + scrollX) / z}px;top:${(b.top + scrollY) / z}px;width:${Math.max(1, edge - b.left) / z}px;height:${b.height / z}px;pointer-events:none;${off}`;
}
// words that move without the document (a box scrolling on its own, a font landing) are followed once a frame
let following = 0;
function follow() {
  if (following || !layerItems.length) return;
  following = requestAnimationFrame(() => {
    following = 0;
    // read every tick's place before the drawer moves anything, and write them after it has
    const css = ticked.map((t) => tickCss(t.spot));
    drawer.follow();
    ticked.forEach((t, i) => { if (t.css !== css[i]) t.wrap.style.cssText = t.css = css[i]; });
  });
}
const sized = new ResizeObserver(() => follow());

const pageDom: LayerDom = {
  spotOf(it: LayerItem): PageSpot | null {
    let r: Range | null = null;
    const boxEl = it.anchor.box ? boxNamed(it.anchor.box) : null;
    if (boxEl) { r = document.createRange(); r.selectNode(boxEl); }
    else if (it.kind === "card") r = cardRange(it.anchor.quote);
    else r = wordsAt(walk(), it.anchor.start, it.anchor.end, it.anchor.quote);
    if (!r) return null;
    const tint = boxEl ? null : r;
    const hp = hiddenPanel(r.startContainer.nodeType === 1 && boxEl ? boxEl : r.startContainer);
    if (hp) {
      const tab = hp.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(hp.id)}"]`) : null;
      return tab ? { key: "tab:" + hp.id, block: tab, kind: "tab", anchor: tab, hidden: true, tint } : null;
    }
    const el = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer as Element : r.commonAncestorContainer.parentElement;
    const boxes = boxesOf(boxEl ?? el);
    if (fillsWindow()) {
      const at = boxEl ?? el!;
      return { key: "app:" + keyFor(at), block: at as HTMLElement, kind: "app", anchor: at, tint, boxes };
    }
    if (boxEl) return { key: keyFor(boxEl), block: boxEl as HTMLElement, kind: "block", anchor: boxEl, boxes };
    // everything hangs off its own words; the block around them only says how wide the column is
    const at = boundary(r);
    if (at) return { ...at, key: "w:" + it.id, tint, words: true, boxes };
    return el ? { key: "w:" + it.id, block: el as HTMLElement, kind: "block", anchor: el, tint, words: true, boxes } : null;
  },
  place(s: Spot) {
    const spot = s as PageSpot, z = scale || 1, X = scrollX, Y = scrollY;
    sized.observe(spot.block);
    const b = spot.block.getBoundingClientRect();
    if (spot.words && spot.tint) {
      const rs = [...spot.tint.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rs.length) return null;
      const top = Math.min(...rs.map((r) => r.top)), bottom = Math.max(...rs.map((r) => r.bottom)), last = rs.filter((r) => r.bottom > bottom - 2);
      const left = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right));
      const wide = b.width >= 320 * z ? b : (spot.block.parentElement ?? spot.block).getBoundingClientRect();
      return inPane({
        passage: { top: top + Y, bottom: bottom + Y, left: left + X, right: right + X },
        column: { left: wide.left + X, right: wide.right + X },
        hang: { x: Math.min(...last.map((r) => r.left)) + X, y: bottom + Y },
        width: document.documentElement.clientWidth, unit: z, perClient: 1,
        clipped: outOfBox(spot, top, bottom, left, right),
      }, spot, z);
    }
    let bottom = b.bottom;
    // a card on a heading asks about the section under it: its sheet lies after that text, not over it
    if (/^H[1-6]$/.test(spot.block.tagName)) {
      let end: Element = spot.block;
      for (let n = spot.block.nextElementSibling; n && !/^H[1-6]$/.test(n.tagName); n = n.nextElementSibling) if (!n.matches(OURS)) end = n;
      if (end !== spot.block) bottom = end.getBoundingClientRect().bottom;
    }
    // a line of code: the sheet lies under that line, not under the whole block
    if (spot.kind === "line" && spot.lineEnd) {
      const at = document.createRange();
      at.setStart(spot.lineEnd.node, Math.min(spot.lineEnd.at, spot.lineEnd.node.length)); at.collapse(true);
      const lr = at.getClientRects()[0];
      if (lr && lr.top > b.top) bottom = lr.top;
    }
    const wide = spot.kind === "row" ? spot.block.closest("table") : b.width >= 320 * z ? null : spot.block.parentElement;
    const c = wide && wide !== document.documentElement ? wide.getBoundingClientRect() : b;
    const width = document.documentElement.clientWidth;
    const at: Place = {
      passage: { top: b.top + Y, bottom: bottom + Y, left: b.left + X, right: b.right + X },
      column: { left: c.left + X, right: c.right + X },
      width, unit: z, perClient: 1,
      // a page that fills the window doesn't scroll: its sheet stays where it can be seen
      dock: spot.kind === "app" ? Math.min(bottom + 8 * z, innerHeight * 0.55) + Y : undefined,
      clipped: outOfBox(spot, b.top, bottom, b.left, b.right),
    };
    return spot.kind === "app" ? at : inPane(at, spot, z);
  },
  sheet(key) {
    const had = sheets.get(key);
    if (had && had.host.isConnected) { if (key !== THREADS) had.root.style.zoom = String(scale); return had; }
    const made = shadowHost("strata-fold");
    made.host.style.cssText += "position:absolute;left:0;top:0;";
    if (key !== THREADS) made.root.style.zoom = String(scale);
    planeEl().append(made.host);
    sheets.set(key, made);
    return made;
  },
  closeExcept(keep) {
    for (const [k, g] of sheets) if (!keep.has(k)) { g.host.remove(); sheets.delete(k); }
  },
  tint: (t) => tintWords(document, t),
  tick(s, kinds, peek, openIt) {
    const spot = s as PageSpot, root = ticksRoot();
    root.style.zoom = String(scale || 1);
    const css = tickCss(spot), wrap = document.createElement("div");
    root.append(wrap);
    drawTick(wrap, spot.key, kinds, peek, () => { if (spot.kind === "tab") spot.block.click(); openIt(); });
    wrap.style.cssText = css;
    ticked.push({ wrap, spot, css });
    for (const t of wrap.querySelectorAll<HTMLElement>(".ftick")) {
      t.style.pointerEvents = "auto";
      if (spot.kind === "tab" || spot.kind === "app") { t.style.bottom = "auto"; t.style.top = "-6px"; }
    }
  },
  clearTicks() { ticked = []; if (overlay) { clearTicks(overlay.root); overlay.root.replaceChildren(); } },
  surface: () => document,
  float: () => (floats ? door : null),
  view: () => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight, toClient: (x, y) => [x - scrollX, y - scrollY], toPlane: (x, y) => [x + scrollX, y + scrollY] }),
};
// the page can't draw outside its frame: a sheet dragged out of it is drawn by the room
let floats = false;
const door: FloatDoor = {
  lift: (key, at, typed) => send({ t: "lift", key, at, typed }),
  drag: (key, x, y) => send({ t: "drag", key, x, y }),
  drop: (key) => send({ t: "drop", key }),
  set: (list) => send({ t: "floats", list }),
  tie: (list) => send({ t: "ties", list }),
};
function floated(key: string, d: Floated): void {
  const b = drawer.back;
  if (d.act === "shut") b.shut(key, d.typed);
  else if (d.act === "mini") b.mini(key, d.on);
  else if (d.act === "size") b.size(key, d.size);
  else if (d.act === "home") b.home(key, d.typed);
  else if (d.act === "land") b.land(key, d.at, d.typed);
  else b.act(key, d.act, d.args);
}
const drawer = layerDrawer(pageDom);
let layerItems: LayerItem[] = [];
const intents = {
  edit: (id: string) => send({ t: "layer", intent: "edit", id }),
  leave: (id: string, text: string) => send({ t: "layer", intent: "leave", id, text }),
  remove: (id: string) => send({ t: "layer", intent: "remove", id }),
  reply: (id: string, text: string) => send({ t: "layer", intent: "reply", id, text }),
  show: (id: string) => send({ t: "layer", intent: "show", id }),
  later: (id: string) => send({ t: "layer", intent: "later", id }),
  grade: (id: string, got: boolean) => send({ t: "layer", intent: "grade", id, got }),
  format: (id: string, text: string, back: string) => send({ t: "layer", intent: "format", id, text, back }),
  keep: (id: string, text: string, back: string) => send({ t: "layer", intent: "keep", id, text, back }),
  discard: (id: string) => send({ t: "layer", intent: "discard", id }),
  ask: (id: string, text: string) => send({ t: "layer", intent: "ask", id, text }),
  again: (id: string) => send({ t: "layer", intent: "again", id }),
};
// our own sheets going in or out must not wake the observer that redraws them
let redrawing = false;
function drawLayers() {
  sized.disconnect(); sized.observe(document.documentElement); sized.observe(document.body);
  redrawing = true;
  try { drawer.draw(layerItems, intents); } finally { queueMicrotask(() => { redrawing = false; }); }
}

const style = document.createElement("style");
style.textContent = `::highlight(strata-mark){background-color:rgba(255,214,64,.42)}
::highlight(strata-card){background-color:rgba(64,120,200,.13);text-decoration:underline dotted 2px rgba(65,103,138,.75)}
::highlight(strata-card-done){text-decoration:underline solid 2px rgba(88,124,95,.6)}
::highlight(strata-card-on){background-color:rgba(64,120,200,.26);text-decoration:underline solid 2px rgba(43,80,114,.95)}
::highlight(strata-pick){background-color:rgb(255,231,140)}
::highlight(strata-ask){background-color:rgba(42,36,31,.09)}
::highlight(strata-noted){background-color:rgba(255,224,110,.45);text-decoration:underline 2px rgba(214,170,40,.8)}
::highlight(strata-open){background-color:rgba(255,206,60,.62);text-decoration:underline 2px rgba(170,120,20,.95)}
::highlight(strata-lit){background-color:rgba(90,150,255,.35)}
[data-strata-id]:hover{outline:1px dashed rgba(189,113,56,.45);outline-offset:3px}`;
document.head.appendChild(style);
document.head.appendChild(boxOutline);

// opened on its own (no reader around it) the page has nowhere to keep state
const state = pageApi(parent !== window ? send : null);
(window as Window & { strata?: unknown }).strata = state.api;

addEventListener("message", (e: MessageEvent) => {
  if (e.source !== parent) return;
  const m = (e.data || {})[STRATA] as ToPage | undefined;
  if (!m) return;
  if (state.hear(m)) return;
  if (m.t === "marks") { marks = m.marks; open = m.open; paint(); drawLayers(); }
  else if (m.t === "layers") { layerItems = m.items; scale = m.scale || 1; floats = !!m.floats; if (m.fresh) drawer.forget(); drawLayers(); }
  else if (m.t === "float") { redrawing = true; try { floated(m.key, m.did); } finally { queueMicrotask(() => { redrawing = false; }); } }
  else if (m.t === "reveal") reveal(m.n, m.quote, m.slug, m.box ?? null);
  else if (m.t === "hold") hold(m.on);
  else if (m.t === "clear") getSelection()?.removeAllRanges();
  else if (m.t === "here") hereNow();
  else if (m.t === "deck") { if (deck) deck.say(m.end); else if (!decked && !fillsWindow()) { decked = true; deck = deckOf(deckDoor, m.at, m.end); } }
  else if (m.t === "step") deck?.step(m.by);
});

let deck: Deck | null = null, decked = false;
const deckDoor = {
  part: (at: number, of: number) => send({ t: "part", at, of }),
  end: () => send({ t: "end" }),
  laid: (top: number, bottom: number) => Math.max(0, ...[...sheets.values()].map((s) => s.root.getBoundingClientRect())
    .filter((b) => b.height > 0 && b.top + scrollY >= top && b.top + scrollY < bottom).map((b) => b.bottom + scrollY)),
};

// keys pressed in the frame never reach the room: "/" asks here and "f" fills the screen, as they do outside
addEventListener("keydown", (e) => {
  if ((e.key !== "/" && e.key !== "f") || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
  const t = e.target instanceof Element ? e.target : null;
  if (t && (t.closest(OURS) || t.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])"))) return;
  e.preventDefault();
  if (e.key === "f") send({ t: "key", key: "f" }); else hereNow();
});
let near = false;
addEventListener("pointermove", (e) => {
  const was = near;
  near = e.clientY < EDGE && !e.buttons;
  if (near && !was) send({ t: "near", y: e.clientY });
}, { passive: true });
document.documentElement.addEventListener("mouseleave", () => { near = false; });
addEventListener("pointerdown", (e) => {
  pressed = null;
  if (!(e.target instanceof Element && e.target.closest(OURS))) send({ t: "press" });
}, true);
addEventListener("mouseup", (e) => { pressed = { x: e.clientX, y: e.clientY, target: e.target instanceof Element ? e.target : null }; setTimeout(() => reportSelection(true), 0); });
let selT: ReturnType<typeof setTimeout> | undefined;
// touch has no mouseup: follow the handles, and speak once they settle
document.addEventListener("selectionchange", () => { clearTimeout(selT); selT = setTimeout(() => reportSelection(false), 320); });
// a link loaded inside the frame meets the other site's frame-ancestors refusal, so it opens a tab instead
addEventListener("click", (e) => {
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!a || e.defaultPrevented || a.closest(OURS) || a.hasAttribute("download")) return;
  const to = new URL(a.href, location.href);
  if (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search) return;
  if (!/^https?:$/.test(to.protocol)) return;
  e.preventDefault();
  window.open(to.href, "_blank", "noopener");
});
addEventListener("click", (e) => {
  if (e.target instanceof Element && e.target.closest(OURS)) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;
  const hit = markAt(e.clientX, e.clientY);
  if (hit) send({ t: "mark", id: hit.id, box: hit.box });
});
// a redraw after input can move the words a mark sits on
let redraw: ReturnType<typeof setTimeout> | undefined;
const ours = (n: Node) => n.nodeType === 3 || (n.nodeType === 1 && ((n as Element).matches(OURS) || !!(n as Element).querySelector(OURS)));
new MutationObserver((ms) => {
  if (!marks.length && !layerItems.length) return;
  if (redrawing && ms.every((m) => m.type === "attributes" || [...m.addedNodes, ...m.removedNodes].every(ours))) return;
  clearTimeout(redraw);
  redraw = setTimeout(() => { paint(); drawLayers(); }, 150);
}).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "open", "aria-selected"] });
let resized: ReturnType<typeof setTimeout> | undefined;
addEventListener("resize", () => { follow(); clearTimeout(resized); resized = setTimeout(drawLayers, 120); });
// the window's own scroll carries the plane with it; only a box scrolling inside the page moves words off their sheets
addEventListener("scroll", (e) => { if (e.target !== document) follow(); }, { capture: true, passive: true });
addEventListener("load", () => follow(), true);
document.fonts?.addEventListener("loadingdone", () => follow());

// the page's own height, never the frame's, so a host may fit the frame to it without a loop
let tall = 0;
new ResizeObserver(() => {
  const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
  if (h !== tall) { tall = h; send({ t: "height", h }); }
}).observe(document.documentElement);

send({ t: "ready", words: walk().text.split(/\s+/).filter(Boolean).length });
// shown only once drawn, so a page never stands blank or in fallback fonts in front of the reader; a slow image doesn't hold it
const loaded = document.readyState === "complete" ? null : new Promise((r) => addEventListener("load", r, { once: true }));
void Promise.race([Promise.all([loaded, document.fonts?.ready]), new Promise((r) => setTimeout(r, 1500))])
  .then(() => requestAnimationFrame(() => requestAnimationFrame(() => send({ t: "painted" }))));
