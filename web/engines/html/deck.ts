// A long page read a part at a time: every part gets at least a screen of its own, and the window steps between them.
// Nothing in the page moves or hides, so marks, sheets and the page's own scripts work as they do on the plain page.

import { type Glide, HELD, glide } from "./glide.ts";

export interface DeckDoor {
  /** the part in view, whenever it changes */
  part(at: number, of: number): void;
  /** the button after the last part */
  end(): void;
  /** the lowest edge, in the document, of what the reader laid over the page between two heights */
  laid(top: number, bottom: number): number;
}

const FIGURE = "svg,img,canvas,table,input,video,button";
const TOP = 0.1, FOOT = 64, GUTTER = 50;
const HEAD = /^H[1-6]$/;

const words = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** a heading as it reads: a number or a tag set beside its words stands apart from them */
function title(el: Element | null): string {
  const out: string[] = [], w = el && document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let apart = true;
  while (w?.nextNode()) {
    const n = w.currentNode as Text, p = n.parentElement!;
    const box = p !== el && getComputedStyle(p).display !== "inline";
    out.push(box || apart ? " " : "", n.data);
    apart = box;
  }
  return out.join("").replace(/\s+/g, " ").trim();
}
const seen = (el: Element) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
const ours = (el: Element) => el.tagName.startsWith("STRATA-");

/** Where a page's parts begin, below its opening: at the blocks its main headings head, as deep as they stack in one column. */
function startsIn(el: Element, head: string): Element[] {
  const out: Element[] = [];
  for (const c of el.children) {
    if (ours(c) || !seen(c) || c.closest("details")) continue;
    if (c.matches(head)) { out.push(c); continue; }
    const n = [...c.querySelectorAll(head)].filter(seen).length;
    if (n === 1) out.push(c);
    else if (n > 1) { const inner = startsIn(c, head); out.push(...(inner.length > 1 && stacked(inner) ? inner : [c])); }
    else if (c.matches("section,article") && c.getBoundingClientRect().height > (c.querySelector("h3,h4") ? 300 : 160)) out.push(c);
  }
  return out;
}
// each below the one before: side by side, two headings are one part
function stacked(els: Element[]): boolean {
  const b = els.map((e) => e.getBoundingClientRect());
  return b.every((r, i) => !i || r.top >= b[i - 1].top + 8) && b.every((r) => r.left < b[0].left + 40);
}

interface Part { el: Element; name: string }

function between(a: Element | null, b: Element | null): Range {
  const r = document.createRange();
  if (a) r.setStartBefore(a); else r.setStart(document.body, 0);
  if (b) r.setEndBefore(b); else r.setEnd(document.body, document.body.childNodes.length);
  return r;
}
function weigh(a: Element | null, b: Element | null): { text: number; figure: boolean } {
  const f = between(a, b).cloneContents();
  for (const x of f.querySelectorAll("script,style,template,noscript")) x.remove();
  return { text: words(f as unknown as Element).length, figure: !!f.querySelector(FIGURE) };
}

/** The page's parts in reading order, or none when it has too few to step through. */
function partsOf(): Part[] {
  const h2 = startsIn(document.body, "h2");
  let at = h2.length >= 2 ? h2 : startsIn(document.body, "h2,h3");
  if (at.length < 2 || !stacked(at)) return [];
  // a part much taller than the screen parts again at its own subheadings
  const tall = innerHeight * 1.25;
  at = at.flatMap((el, i) => {
    const top = el.getBoundingClientRect().top, end = at[i + 1]?.getBoundingClientRect().top ?? document.body.getBoundingClientRect().bottom;
    if (end - top < tall) return [el];
    const own = HEAD.test(el.tagName) ? siblings(el, at[i + 1] ?? null).flatMap((s) => (s.matches("h3") ? [s] : startsIn(s, "h3"))) : startsIn(el, "h3");
    const cuts = own.filter((e) => e !== el && !(e.querySelector("h2")) && e.getBoundingClientRect().top > top + 8);
    return cuts.length && stacked(cuts) ? [el, ...cuts] : [el];
  });
  const opening = weigh(null, at[0]);
  const starts: (Element | null)[] = opening.text > 0 || opening.figure ? [null, ...at] : [...at];
  // a heading alone goes with what follows it, and a line or two with what came before
  for (let i = 0; i < starts.length; i++) {
    const w = weigh(starts[i], starts[i + 1] ?? null), title = words(headOf(starts[i], starts[i + 1] ?? null)).length;
    if (i + 1 < starts.length && i > 0 && !w.figure && w.text - title < 24) { starts.splice(i + 1, 1); i--; }
    else if (i > 1 && !w.figure && w.text < 90) { starts.splice(i, 1); i -= 2; }
  }
  return starts.map((el, i) => {
    const name = title(headOf(el, starts[i + 1] ?? null)) || label(el) || words(el).slice(0, 60);
    return { el: el ?? first(), name: name.length > 64 ? name.slice(0, 62).trimEnd() + "…" : name };
  });
}
// a part without a heading is called by the short line it opens with
function label(el: Element | null): string {
  const c = el?.firstElementChild;
  return !c || getComputedStyle(c).display === "inline" ? "" : words(c).length <= 64 ? words(c) : label(c);
}
const first = (): Element => [...document.body.children].find((c) => !ours(c) && seen(c)) ?? document.body;
function siblings(el: Element, until: Element | null): Element[] {
  const out: Element[] = [];
  for (let n = el.nextElementSibling; n && n !== until && !(until && n.contains(until)); n = n.nextElementSibling) out.push(n);
  return out;
}
function headOf(a: Element | null, b: Element | null): Element | null {
  const all = [...(a ?? document.body).ownerDocument.querySelectorAll("h1,h2,h3,h4")].filter(seen);
  const after = (h: Element) => !a || a === h || a.contains(h) || !!(a.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING);
  const before = (h: Element) => !b || (b !== h && !b.contains(h) && !!(b.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_PRECEDING));
  return all.find((h) => after(h) && before(h)) ?? null;
}

const CSS_UI = `:host{all:initial}
.toc{position:fixed;left:0;top:50%;transform:translateY(-50%);max-height:100vh;z-index:1;display:flex;flex-direction:column;justify-content:center;min-width:38px;padding:12px 6px 12px 14px;box-sizing:border-box;font:400 14px/1 "IBM Plex Sans",system-ui,sans-serif}
button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer}
.toc button{display:flex;align-items:center;flex:0 1 22px;min-height:7px;text-align:left;color:#6a6f77;white-space:nowrap}
.toc i{width:11px;height:2px;border-radius:2px;background:#d8dbdf;flex:none;transition:background .2s,width .2s}.toc .on i{background:#5b616a;width:17px}
.toc span{opacity:0;width:0;overflow:hidden;text-overflow:ellipsis;transition:opacity .15s}
.toc.open,.toc:focus-within{background:var(--page);box-shadow:0 0 22px 14px var(--page);padding-right:16px}
.toc.open button,.toc:focus-within button{flex-basis:32px;min-height:18px}
.toc.open span,.toc:focus-within span{opacity:1;width:auto;max-width:min(46ch,70vw);margin-left:12px;line-height:1.4}
.toc .on span,.toc button:hover span{color:#16181b}.toc button:hover i{background:#5b616a}
.step{position:fixed;right:12px;bottom:10px;display:flex;align-items:center;gap:4px;border-radius:99px;background:rgba(255,255,255,.86);color:#8f949b;font:400 12px/1 "IBM Plex Sans",system-ui,sans-serif}
.step button{padding:8px;font-size:15px}.step button:hover{color:#23262b}.step button:disabled{opacity:.3;cursor:default}
.end{position:absolute;padding:10px 15px;border:1px solid #c6cad0;border-radius:8px;background:#fff;color:#23262b;font:500 14.5px/1.2 "IBM Plex Sans",system-ui,sans-serif;white-space:nowrap}.end:hover{background:#f5f6f7}
:focus-visible{outline:2px solid #41678a;outline-offset:2px;border-radius:3px}
@media print{.toc,.step,.end{display:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

export interface Deck {
  /** steps by parts; false when this page isn't a deck */
  step(by: number): boolean;
  /** the words after the last part, or none */
  say(end: string | null): void;
  /** something laid over the page moved or grew */
  settle(): void;
}

/** Turns the page into a deck opened at part `at`, or returns null when it has too few parts or already fits. */
export function deckOf(door: DeckDoor, at: number, end: string | null): Deck | null {
  const root = document.documentElement;
  if (root.scrollHeight < innerHeight * 1.3) return null;
  const parts = partsOf();
  if (parts.length < 3) return null;

  const host = document.createElement("strata-layer"), ui = host.attachShadow({ mode: "open" });
  host.style.cssText = "display:block;position:absolute;left:0;top:0;width:0;height:0;z-index:2147482000;";
  const css = document.createElement("style"); css.textContent = CSS_UI;
  const toc = document.createElement("nav"); toc.className = "toc"; toc.setAttribute("aria-label", "parts");
  const ticks = parts.map((p, i) => {
    const b = document.createElement("button"), s = document.createElement("span");
    b.setAttribute("aria-label", p.name); s.textContent = p.name;
    b.append(document.createElement("i"), s);
    b.onclick = () => { go(i); b.blur(); };
    toc.append(b);
    return b;
  });
  // not :hover: a pointer that jumps from the list out of the frame can leave no event behind, so a still one closes it too
  let shut: ReturnType<typeof setTimeout> | undefined;
  const list = (open: boolean) => { clearTimeout(shut); toc.classList.toggle("open", open); if (open) shut = setTimeout(() => list(false), 3000); };
  toc.addEventListener("pointermove", () => list(true));
  toc.addEventListener("pointerleave", () => list(false));
  const step = document.createElement("div"), up = document.createElement("button"), no = document.createElement("span"), down = document.createElement("button");
  step.className = "step"; up.textContent = "↑"; down.textContent = "↓";
  up.setAttribute("aria-label", "previous part"); down.setAttribute("aria-label", "next part");
  up.onclick = () => go(cur - 1); down.onclick = () => go(cur + 1);
  step.append(up, no, down);
  const last = document.createElement("button");
  last.className = "end"; last.hidden = true; last.onclick = () => door.end();
  ui.append(css, toc, step, last);
  host.style.setProperty("--page", [document.body, root].map((e) => getComputedStyle(e).backgroundColor).find((c) => c !== "rgba(0, 0, 0, 0)") ?? "#fff");
  root.append(host);
  const bare = document.createElement("style");
  bare.textContent = "html{scrollbar-width:none;overflow-anchor:none;scroll-behavior:auto!important}html::-webkit-scrollbar{display:none}";
  document.head.append(bare);

  const own = parts.map((p) => (p.el as HTMLElement).style.getPropertyValue("margin-top"));
  let tops: number[] = [], ends: number[] = [], drawn = 0, wide = 0, high = 0;
  let cur = Math.max(0, Math.min(parts.length - 1, at)), pressed = false;
  const topOf = (el: Element) => el.getBoundingClientRect().top + scrollY;
  const low = () => Math.max(...[...document.body.children].filter((c) => !ours(c) && seen(c)).map((c) => c.getBoundingClientRect().bottom + scrollY), 0);

  function lay(): void {
    const into = tops.length ? scrollY - tops[cur] : 0;
    root.style.padding = "";
    parts.forEach((p, i) => (p.el as HTMLElement).style.setProperty("margin-top", own[i]));
    const left = Math.min(...parts.map((p) => p.el.getBoundingClientRect().left));
    if (left < GUTTER) root.style.paddingLeft = `${GUTTER - left}px`;
    const vh = innerHeight, lead = Math.round(vh * TOP);
    const gap = parts.map((p) => parseFloat(getComputedStyle(p.el).marginTop) || 0);
    const was = parts.map((p) => topOf(p.el));
    // the page's own padding under its last words is no part of what the last part holds
    const words = between(parts[parts.length - 1].el, null).getBoundingClientRect(), foot = words.height ? Math.min(low(), words.bottom + scrollY) : low();
    const tall = was.map((t, i) => Math.max(0, (i + 1 < was.length ? was[i + 1] - gap[i + 1] : foot) - t));
    const button = last.hidden ? 0 : 74;
    tops = []; ends = [];
    const want: number[] = [];
    let y = 0;
    tall.forEach((h, i) => {
      const under = h + (i === tall.length - 1 ? button : 0);
      // the opening stands near the middle, like a title; every other heading at the same height
      const above = i === 0 ? Math.max(lead, Math.round((vh - under) * 0.42)) : lead;
      tops.push(y); want.push(y + above); ends.push(y + above + under);
      y += Math.max(vh, above + under + FOOT);
    });
    root.style.paddingTop = `${Math.max(0, want[0] - was[0])}px`;
    // margins collapse differently page by page, so each start is put where it belongs and looked at again
    for (let pass = 0; pass < 3; pass++) {
      const now = parts.map((p) => topOf(p.el)), margin = parts.map((p) => parseFloat(getComputedStyle(p.el).marginTop) || 0);
      let moved = 0, off = 0;
      parts.forEach((p, i) => {
        const by = want[i] - now[i] - moved;
        if (i === 0 || Math.abs(by) < 1) return;
        off = Math.max(off, Math.abs(by));
        (p.el as HTMLElement).style.setProperty("margin-top", `${margin[i] + by}px`, "important");
        moved += by;
      });
      if (!off) break;
    }
    const total = low();
    root.style.paddingBottom = `${Math.max(0, y - total)}px`;
    if (button) { last.style.left = `${parts[parts.length - 1].el.getBoundingClientRect().left + scrollX}px`; last.style.top = `${ends[ends.length - 1] - button + 28}px`; }
    drawn = root.getBoundingClientRect().height; wide = innerWidth; high = innerHeight;
    scrollTo(0, tops[cur] + Math.max(0, Math.min(into, room(cur))));
  }
  /** how far part i scrolls within itself */
  function room(i: number): number {
    const until = tops[i + 1] ?? tops[i] + innerHeight;
    const bottom = Math.max(ends[i] + (ends[i] - tops[i] > innerHeight - 24 ? FOOT : 0), door.laid(tops[i], until) + 24);
    return Math.max(0, bottom - tops[i] - innerHeight);
  }
  function mark(): void {
    ticks.forEach((b, i) => { b.classList.toggle("on", i === cur); if (i === cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    no.textContent = String(cur + 1);
    up.disabled = cur === 0; down.disabled = cur === parts.length - 1;
    down.title = parts[cur + 1] ? `next: ${parts[cur + 1].name}` : "";
    door.part(cur, parts.length);
  }
  function go(i: number): void {
    const to = Math.max(0, Math.min(parts.length - 1, i));
    if (to === cur && Math.abs(scrollY - tops[cur]) < 2) return;
    cur = to;
    mark();
    scrollTo(0, tops[cur]);
  }

  let held: Glide = HELD, free = false;
  addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (scrollsItself(e.target as Element | null, e.deltaY)) return;
    const into = scrollY - tops[cur], left = room(cur), now = Date.now();
    const inside = left > 2 && (e.deltaY > 0 ? into < left - 2 : into > 2);
    const by = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY, r = glide(held, by, now);
    // the glide that opened a tall part doesn't run on into it, and the one that scrolls it doesn't turn it
    if (inside && (free || r.step || !r.held.since)) { free = true; held = { sum: 0, last: now, size: Math.abs(by), since: now }; clamp(e, into, left); return; }
    e.preventDefault();
    held = r.held;
    if (r.step) { free = false; turn(r.step); }
  }, { passive: false });
  // a fast wheel stops at the part's own end rather than running into the next
  function clamp(e: WheelEvent, into: number, left: number): void {
    const by = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY, to = into + by;
    if (to < 0 || to > left) { e.preventDefault(); scrollTo(0, tops[cur] + Math.max(0, Math.min(left, to))); }
  }
  // going back into a tall part arrives at its end, where it was left
  function turn(by: number): void {
    const to = cur + by;
    if (to < 0 || to >= parts.length) return;
    go(to);
    if (by < 0 && room(to) > 2) scrollTo(0, tops[to] + room(to));
  }

  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("strata-fold,input,textarea,select,[contenteditable]:not([contenteditable=false])")) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); go(cur + (e.key === "ArrowRight" ? 1 : -1)); return; }
    const down = ["ArrowDown", "PageDown"].includes(e.key) || (e.key === " " && !e.shiftKey), back = ["ArrowUp", "PageUp"].includes(e.key) || (e.key === " " && e.shiftKey);
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); go(e.key === "Home" ? 0 : parts.length - 1); return; }
    if ((!down && !back) || (e.key === " " && (t?.closest("button,summary,a") || host === t))) return;
    e.preventDefault();
    const into = scrollY - tops[cur], left = room(cur), by = (e.key.startsWith("Arrow") ? 60 : innerHeight * 0.8) * (down ? 1 : -1);
    if (left > 2 && (down ? into < left - 2 : into > 2)) scrollTo(0, tops[cur] + Math.max(0, Math.min(left, into + by)));
    else if (!e.repeat) turn(down ? 1 : -1);
  });

  // whatever else moved the window (a finger, a jump to a mark, a drag past the edge) comes to rest on a part
  let rest: ReturnType<typeof setTimeout> | undefined;
  function settle(): void {
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (pressed) return;
      const mid = scrollY + innerHeight / 2;
      let i = cur;
      if (mid < tops[cur] || mid >= Math.max(tops[cur + 1] ?? Infinity, tops[cur] + room(cur) + innerHeight)) { i = 0; tops.forEach((t, k) => { if (t <= mid) i = k; }); }
      if (i !== cur) { cur = i; mark(); }
      const to = tops[cur] + Math.max(0, Math.min(room(cur), scrollY - tops[cur]));
      if (Math.abs(to - scrollY) > 1) scrollTo(0, to);
    }, 140);
  }
  addEventListener("scroll", (e) => { if (e.target === document) settle(); }, { passive: true });
  addEventListener("pointerdown", () => { pressed = true; }, true);
  for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { pressed = false; settle(); }, true);

  // our own margins change the height too, and are what `drawn` remembers
  new ResizeObserver(() => { if (Math.abs(root.getBoundingClientRect().height - drawn) > 1 || innerWidth !== wide || innerHeight !== high) lay(); }).observe(root);
  addEventListener("resize", () => { if (innerWidth !== wide || innerHeight !== high) lay(); });

  const say = (text: string | null) => { last.hidden = !text; last.textContent = text ?? ""; };
  say(end); lay(); mark();
  return {
    step: (by) => { go(cur + by); return true; },
    say: (text) => { if ((last.textContent || null) !== text) { say(text); lay(); } },
    settle,
  };
}

function scrollsItself(t: Element | null, by: number): boolean {
  for (let e = t; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e.scrollHeight <= e.clientHeight + 1 || !/(auto|scroll)/.test(getComputedStyle(e).overflowY)) continue;
    if (by > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0) return true;
  }
  return false;
}
