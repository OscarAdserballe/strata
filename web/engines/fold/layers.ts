import { drawFold, type FoldAsk, type FoldCard, type FoldDraft, type FoldIntents, type FoldModel, type FoldNote, type TickMark } from "./view.ts";
import { typedIn, typeIn, type At, type FloatBack, type FloatDoor, type Floating, type Typed } from "./float.ts";
import type { Anchor } from "../../../shared/reading/anchors.ts";

// One drawer for every kind of source: a card lives on its own words and opens from them, like a reader's highlight;
// notes and questions are grouped by passage, with a tick on a shut one. Sheets lie on a plane over the page, never in it.

/** Where a layer sits: offsets and words, a page's labelled box, or a PDF page and its lines as page fractions. */
export interface LayerAnchor {
  start: number; end: number; quote: string; box?: string | null; page?: number | null; rects?: readonly (readonly number[])[];
  /** a card made before cards kept their words: §, #slug, a time, a page or a quote, found the old way */
  legacy?: Anchor | null;
  /** the rendered block the words were picked in, while they are being written about */
  block?: number | null;
}
export type LayerItem = (FoldNote | FoldCard | FoldDraft | FoldAsk) & { anchor: LayerAnchor };
/** A passage layers hang on; `key` is stable while the passage is. `words`: the item's own words (its `tint`) are its
 *  place and its handle: no tick, it opens when they are clicked. */
export interface Spot { key: string; block: HTMLElement; hidden?: boolean; tint?: Range | null; words?: boolean }
/** The words cards and questions sit on, by layer, to be washed in its colour: a card answered, and one open or under the
 *  pointer, have their own wash. */
export interface Tints { card: Range[]; ask: Range[]; "card-done"?: Range[]; "card-on"?: Range[]; pick?: Range[] }
export interface Box { top: number; bottom: number; left: number; right: number }
/** Where a passage sits on the plane the sheets lie on, in the plane's own units. */
export interface Place {
  passage: Box;
  /** the column the passage reads in: an unmoved sheet lies inside it */
  column: { left: number; right: number };
  /** the plane's width, so a sheet never hangs off it */
  width: number;
  /** where an unmoved sheet's top goes when not just under the passage: a slide's sheet lies over the slide */
  dock?: number;
  /** plane units per CSS pixel of a sheet's own drawing: a live page draws its sheets at the room's scale */
  unit: number;
  /** plane units per pointer pixel, for a drag */
  perClient: number;
  /** a card's words: where its last line starts and ends, the point its sheet hangs from */
  hang?: { x: number; y: number };
  /** the words are scrolled out of the box that holds them: their sheet hides until they come back */
  clipped?: boolean;
  /** the left edge of the pane the words scroll in; an unmoved sheet stays right of it */
  left?: number;
  /** the top and bottom of the pane the words scroll in; an unmoved sheet stays between them */
  ceiling?: number;
  floor?: number;
}
export interface LayerDom {
  spotOf(item: LayerItem): Spot | null;
  /** where a passage is on the plane; null when it can't show (yet) */
  place(spot: Spot): Place | null;
  /** the sheet for a key, made once and kept: `host` is placed on the plane, the fold is drawn into `root` */
  sheet(key: string): { host: HTMLElement; root: HTMLElement } | null;
  closeExcept(keep: ReadonlySet<string>): void;
  /** washes the words layers sit on; called with every draw, empty lists clearing it */
  tint?(t: Tints): void;
  tick(spot: Spot, marks: readonly TickMark[], peek: { kind: string; text: string }, open: () => void): void;
  clearTicks(): void;
  /** where a click on a card's words is heard: the scroller, or a live page's document */
  surface?(): HTMLElement | Document | null;
  /** the plane over every pane, for a sheet dragged out of this one; null where there is none */
  float?(): FloatDoor | null;
  /** this pane on screen, and the way between the screen and the sheets' plane */
  view?(): PaneView | null;
}
export interface PaneView { left: number; top: number; right: number; bottom: number; toClient(x: number, y: number): [number, number]; toPlane(x: number, y: number): [number, number] }
/** The words a thread runs from. */
export type Tied = Pick<Place, "passage" | "column" | "unit" | "hang">;
export type LayerIntents = Omit<FoldIntents, "shut"> & {
  /** every draw, the host's own or one the reader made in a sheet: the faces the host draws into may have moved */
  drawn?(): void;
};

export interface LayerDrawer {
  draw(items: readonly LayerItem[], on: LayerIntents): void;
  /** draws the last items again, for when the document moved under them */
  redraw(): void;
  /** moves the open sheets back onto their words without drawing them again, for a scroll or resize inside the page */
  follow(): void;
  /** opens the sheets of these items as soon as their passages can show them */
  openFor(ids: readonly string[]): void;
  forget(): void;
  /** what is done in a sheet of this page that lies over the panes */
  back: Omit<FloatBack, "pane">;
}

/** The key of the sheet the threads are drawn on, under every other sheet. */
export const THREADS = "~threads";
const SHEET_W = 460, INSET = 40, GAP = 8, BRACKET = 13, PUSH = 180, CARET = 7;
// the margin a sheet lies in beside its column, when the plane has one this wide
const MARGIN_W = 320, MARGIN_MIN = 180, MARGIN_GAP = 18;

const said = (it: LayerItem) => it.kind === "note" && !!it.text.trim();
// a click on a said note's words opens it to read, like a card's; a bare highlight's opens it to write, in the reader
const handled = (it: LayerItem) => it.kind !== "note" || said(it);
const asking = (it: LayerItem) => it.kind === "card" && it.state !== "done";
const markOf = (it: LayerItem): TickMark => (it.kind === "note" ? "note" : it.kind === "ask" ? "ask" : it.kind === "card" && it.state === "done" ? "card-done" : "card");
// an ask with nothing said yet is being asked; one being answered stays open while the answer comes
const asking_ = (it: LayerItem) => it.kind === "ask" && (!it.turns.length || it.writing !== null);
const peekOf = (it: LayerItem): { kind: string; text: string } =>
  it.kind === "note" ? { kind: "note", text: it.text } : it.kind === "card" ? { kind: "card", text: it.q }
  : it.kind === "ask" ? { kind: "ask", text: it.turns[0]?.text ?? it.quote } : { kind: "card", text: it.quote };
export const colourOf = (items: readonly LayerItem[]) =>
  items.some((it) => it.kind === "card" || it.kind === "draft") ? "var(--accent,#41678a)" : items.every((it) => it.kind === "ask") ? "var(--ink-soft,#58514c)" : "var(--warn,#bd7138)";

/** The free space right of a passage's column, where its sheet lies level with its words; null when too narrow. */
export function marginOf(p: Place): { x: number; w: number } | null {
  const u = p.unit, x = p.column.right + MARGIN_GAP * u, room = p.width - x - 12 * u;
  return room >= MARGIN_MIN * u ? { x, w: Math.min(MARGIN_W * u, room) } : null;
}

/** Where an unmoved sheet lies: in the margin level with its words, else under them; never off the plane. */
export function dockOf(p: Place): { x: number; y: number; w: number } {
  const m = marginOf(p);
  if (m) return { x: m.x, y: p.hang || p.dock === undefined ? p.passage.top : p.dock, w: m.w };
  const u = p.unit, col = p.column.right - p.column.left;
  const w = Math.max(Math.min(SHEET_W * u, col - 16 * u, p.width - 8 * u), Math.min(220 * u, p.width - 8 * u));
  let x = p.column.left + Math.max(0, Math.min(INSET * u, col - w));
  if (p.hang) x = Math.max(p.column.left - 20 * u, Math.min(p.hang.x - 24 * u, p.column.right + 20 * u - w));
  x = Math.max((p.left ?? 0) + 4 * u, Math.min(x, p.width - w - 4 * u));
  return { x, y: p.hang ? p.hang.y + (GAP + 2) * u : p.dock ?? p.passage.bottom + GAP * u, w };
}

/** How tall a sheet may be: most of the window, and in a pane no more than the room under or over its words. */
export function roomOf(p: Place, most: number): number {
  if (p.floor === undefined) return most;
  const u = p.unit, below = p.floor - (p.hang ? p.hang.y + (GAP + 2) * u : p.passage.bottom + GAP * u), above = p.passage.top - GAP * u - (p.ceiling ?? 0);
  return Math.min(most, Math.max(below, above, 160 * u));
}

/** A bracket beside the passage on the side nearer its sheet, and a thread from it to the sheet's corner; a card's sheet
 *  under its words points at them with a caret instead, and is tied to them by a thread only once moved away. */
export function threadOf(p: Tied, at: { x: number; y: number; w: number }): { bracket: string; thread: string; from: [number, number]; to: [number, number]; caret: string } {
  const u = p.unit;
  if (at.x >= p.column.right + 4 * u) {
    const bx = p.column.right + BRACKET * u, top = p.passage.top + 2 * u, bot = Math.max(top + 6 * u, p.passage.bottom - 2 * u);
    const tx = at.x, ty = at.y + 13 * u, fy = Math.min(bot, Math.max(top, ty)), dx = tx - bx;
    return {
      bracket: `M${bx - 4 * u} ${top} H${bx} V${bot} H${bx - 4 * u}`,
      thread: `M${bx} ${fy} C${bx + dx * 0.5} ${fy} ${tx - dx * 0.5} ${ty} ${tx} ${ty}`,
      from: [bx, fy], to: [tx, ty], caret: "",
    };
  }
  // a sheet dragged over the pane to the left hangs from its near side
  if (at.x + at.w <= p.column.left - 24 * u) {
    const bx = p.column.left - BRACKET * u, top = p.passage.top + 2 * u, bot = Math.max(top + 6 * u, p.passage.bottom - 2 * u);
    const tx = at.x + at.w, ty = at.y + 13 * u, fy = Math.min(bot, Math.max(top, ty)), dx = tx - bx;
    return {
      bracket: `M${bx + 4 * u} ${top} H${bx} V${bot} H${bx + 4 * u}`,
      thread: `M${bx} ${fy} C${bx + dx * 0.5} ${fy} ${tx - dx * 0.5} ${ty} ${tx} ${ty}`,
      from: [bx, fy], to: [tx, ty], caret: "",
    };
  }
  if (p.hang) {
    const h = p.hang, cx = Math.max(at.x + 16 * u, Math.min(h.x + 12 * u, at.x + at.w - 16 * u)), below = at.y - h.y;
    if (below >= 0 && below <= (GAP + 2 + CARET) * u * 2 && Math.abs(cx - (h.x + 12 * u)) < 2 * u)
      return { bracket: "", thread: "", from: [cx, h.y], to: [cx, at.y], caret: `M${cx - CARET * u} ${at.y + 1 * u} L${cx} ${at.y - CARET * u} L${cx + CARET * u} ${at.y + 1 * u} Z` };
    const tx = at.x + Math.min(Math.max(h.x - at.x, 14 * u), at.w - 14 * u), ty = at.y, dy = ty - h.y;
    return { bracket: "", thread: `M${h.x} ${h.y} C${h.x} ${h.y + dy * 0.5} ${tx} ${ty - dy * 0.5} ${tx} ${ty}`, from: [h.x, h.y], to: [tx, ty], caret: "" };
  }
  const mid = (p.column.left + p.column.right) / 2, right = at.x + at.w / 2 > mid + (p.column.right - p.column.left) * 0.3;
  const bx = right ? p.column.right + BRACKET * u : p.column.left - BRACKET * u, s = right ? -4 * u : 4 * u;
  const top = p.passage.top + 2 * u, bot = Math.max(top + 6 * u, p.passage.bottom - 2 * u);
  const tx = right ? at.x + at.w - 14 * u : at.x + 14 * u, ty = at.y;
  // a sheet lying over its own passage (a slide's) is tied from beside it, not from the passage's end
  const fy = Math.min(bot, Math.max(top, ty)), dx = tx - bx, dy = ty - fy;
  const c1 = [bx + dx * 0.4, fy + Math.max(0, dy) * 0.6], c2 = [tx, ty - Math.min(18 * u, Math.abs(dy) * 0.5 + 6 * u)];
  return {
    bracket: `M${bx + s} ${top} H${bx} V${bot} H${bx + s}`,
    thread: `M${bx} ${fy} C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${tx} ${ty}`,
    from: [bx, fy], to: [tx, ty], caret: "",
  };
}

/** Whether two ranges share any words: two cards on overlapping words open as one sheet. */
function overlaps(a: Range, b: Range): boolean {
  try { return a.compareBoundaryPoints(Range.START_TO_END, b) > 0 && a.compareBoundaryPoints(Range.END_TO_START, b) < 0; } catch { return false; }
}

/** Whether a client point is on a range's words, with a little slack between lines. */
export function onWords(rects: ArrayLike<{ left: number; right: number; top: number; bottom: number }>, x: number, y: number, slack = 2): boolean {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack) return true;
  }
  return false;
}

export const SVG = "http://www.w3.org/2000/svg";

/** What a shrunk sheet's tab says: a card's question, a note's first words, a conversation's first question. */
export function tabOf(items: readonly (FoldNote | FoldCard | FoldDraft | FoldAsk | LayerItem)[]): string {
  const cards = items.filter((it) => it.kind === "card");
  if (cards.length > 1) return `${cards.length} cards`;
  const it = items[0];
  const s = !it ? "" : it.kind === "card" ? it.q : it.kind === "note" ? it.text || it.quote : it.kind === "ask" ? it.turns.find((t) => t.who === "you")?.text ?? it.quote : it.quote;
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 34 ? one.slice(0, 33).trimEnd() + "…" : one;
}

/** What a sheet holding these items shows. */
export function modelOf(vis: readonly LayerItem[]): FoldModel {
  const n = vis.filter(said).length, cards = vis.filter((it) => it.kind === "card");
  const next = cards.findIndex(asking), talks = vis.filter((it) => it.kind === "ask" && it.turns.length).length;
  return {
    // each item names itself; the strip says only what a single item can't
    where: "",
    count: cards.length > 1 ? `${next >= 0 ? next + 1 : cards.length} of ${cards.length}` : n > 1 ? `${n} notes` : talks > 1 ? `${talks} conversations` : "",
    items: vis.map(({ anchor: _a, ...it }) => it as FoldNote | FoldCard | FoldDraft | FoldAsk),
    tab: tabOf(vis),
  };
}

const MEMORY = "strata.sheets", MEMORY_MAX = 600;
interface SheetMemo { c?: 1; m?: 1; w?: number; h?: number }
// a passage key ("b12") means nothing in another source, so only sheets keyed by an item's own words outlive it
export function sheetMemory(store: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()) {
  let all: Record<string, SheetMemo> = {};
  try { all = JSON.parse(store?.getItem(MEMORY) || "{}") as Record<string, SheetMemo>; } catch { all = {}; }
  const lasting = (key: string) => key.startsWith("w:");
  const save = () => {
    const keys = Object.keys(all).filter(lasting);
    const keep = keys.slice(Math.max(0, keys.length - MEMORY_MAX));
    try { store?.setItem(MEMORY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]])))); } catch { /* full or private: this visit remembers */ }
  };
  const put = (key: string, patch: Partial<SheetMemo>) => {
    const next: SheetMemo = { ...all[key], ...patch };
    for (const k of Object.keys(next) as (keyof SheetMemo)[]) if (next[k] === undefined) delete next[k];
    delete all[key];
    if (Object.keys(next).length) all[key] = next;
    if (lasting(key)) save();
  };
  return {
    closed: (key: string) => !!all[key]?.c,
    isMini: (key: string) => !!all[key]?.m,
    sizeOf: (key: string) => { const m = all[key]; return m?.w && m.h ? { w: m.w, h: m.h } : null; },
    close: (key: string, on: boolean) => { if (!!all[key]?.c !== on) put(key, { c: on ? 1 : undefined }); },
    mini: (key: string, on: boolean) => { if (!!all[key]?.m !== on) put(key, { m: on ? 1 : undefined }); },
    size: (key: string, s: { w: number; h: number } | null) => put(key, { w: s ? Math.round(s.w) : undefined, h: s ? Math.round(s.h) : undefined }),
    forget: () => { for (const k of Object.keys(all)) if (!lasting(k)) delete all[k]; },
  };
}
function safeStorage(): Storage | null {
  // a live page's sandbox has no storage of its own, and reading it there throws
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

export function layerDrawer(dom: LayerDom): LayerDrawer {
  // pinned: items the reader opened (by their words or their passage's tick) or asked; wanted: items to open once their
  // passage can show
  const pinned = new Set<string>(), wanted = new Set<string>();
  // an ask's sheet is open once asked, and a card's once turned over, unless the reader closed it or put it off
  const shut = new Set<string>();
  // cards opened while still to answer: their sheet shuts again once they are graded
  const asked = new Set<string>();
  // the card words on the page that open a sheet, and the ones under the pointer
  let targets: { key: string; range: Range; ids: string[] }[] = [];
  let hover: string | null = null, tints: Tints = { card: [], ask: [] };
  // the card in hand: when the drill's keys move it, it opens; when a sheet's own buttons moved it, nothing opens by itself
  let hand: string | null = null, bySheet = 0, scale = 1;
  const heard = new WeakSet<object>();
  // where the reader dropped a sheet, kept while this source is open; and which sheet is on top
  const moved = new Map<string, { x: number; y: number }>();
  const kept = sheetMemory();
  // the sheets over the panes, by the words they came from: a page scrolled far away doesn't take them with it
  const away = new Map<string, { spot: Spot; ids: Set<string> }>();
  interface Flown { key: string; spot: Spot; place: Place | null; acts: FoldIntents; redo(typed: Typed): void }
  let flown: Flown[] = [];
  // a sheet being dragged keeps its element here, unseen, until it is let go: it holds the pointer
  let holding: string | null = null;
  let order: string[] = [];
  let shown: { key: string; spot: Spot; place: Place; dock: number; at: { x: number; y: number; w: number }; colour: string; host: HTMLElement; margin: boolean; off: boolean }[] = [];
  let last: { items: readonly LayerItem[]; on: LayerIntents } | null = null;
  // each sheet's height, as its observer last reported it: read after layout, never forced
  const tall = new Map<string, number>();
  let watcher: ResizeObserver | null = null;
  function watch(key: string, host: HTMLElement): void {
    if (!watcher) {
      const RO = host.ownerDocument.defaultView?.ResizeObserver;
      if (!RO) return;
      watcher = new RO((seen) => {
        let moved_ = false;
        for (const e of seen) {
          const k = (e.target as HTMLElement).dataset.fold || "", h = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height;
          if (tall.get(k) !== h) { tall.set(k, h); moved_ = true; }
        }
        if (moved_ && settle()) threads();
      });
    }
    if (host.dataset.watched !== key) { host.dataset.watched = key; watcher.observe(host); }
  }
  // sheets left where they landed don't cover one another: in reading order, each lies below any it would,
  // unless that takes it far from its words; then it stays by them, on top. True when a sheet moved
  function settle(): boolean {
    const free = shown.filter((s) => !moved.has(s.key) && !s.off).sort((a, b) => a.dock - b.dock);
    const laid: { x: number; w: number; top: number; bottom: number }[] = [];
    let any = false;
    for (const s of free) {
      const h = tall.get(s.key) ?? 0, gap = 6 * s.place.unit;
      let y = s.dock;
      for (const p of laid) if (s.at.x < p.x + p.w && p.x < s.at.x + s.at.w && y < p.bottom + gap && y + h > p.top) y = p.bottom + gap;
      if (!s.margin && y - s.dock > PUSH * s.place.unit) y = s.dock;
      // a sheet below its pane's bottom would grow the page under the panes: it rises to fit
      if (s.place.floor !== undefined && y + h > s.place.floor) {
        const above = s.place.passage.top - h - GAP * s.place.unit;
        y = above >= (s.place.ceiling ?? 0) ? above : Math.max(s.place.floor - h, s.place.ceiling ?? 0);
      }
      if (y !== s.at.y) { s.at = { ...s.at, y }; s.host.style.top = y + "px"; any = true; }
      laid.push({ x: s.at.x, w: s.at.w, top: y, bottom: y + h });
    }
    return any;
  }

  function stack(): void { shown.forEach((s) => { s.host.style.zIndex = String(41 + Math.max(0, order.indexOf(s.key))); }); }
  function raise(key: string): void { order = [...order.filter((k) => k !== key), key]; stack(); }

  function threads(): void {
    const t = shown.length ? dom.sheet(THREADS) : null;
    if (!t) return;
    t.host.classList.add("fold-threads");
    const doc = t.root.ownerDocument;
    let svg = t.root.querySelector<SVGSVGElement>(":scope > svg");
    if (!svg) { svg = doc.createElementNS(SVG, "svg") as SVGSVGElement; svg.setAttribute("style", "position:absolute;left:0;top:0;overflow:visible;"); svg.setAttribute("width", "1"); svg.setAttribute("height", "1"); t.root.append(svg); }
    svg.replaceChildren();
    const path = (d: string, colour: string, width: number, opacity: string) => {
      const e = doc.createElementNS(SVG, "path");
      e.setAttribute("d", d); e.setAttribute("fill", "none"); e.setAttribute("stroke", colour); e.setAttribute("stroke-width", String(width));
      e.setAttribute("stroke-linecap", "round"); e.setAttribute("stroke-linejoin", "round"); e.setAttribute("opacity", opacity);
      svg!.append(e);
    };
    for (const s of shown) {
      if (s.off) continue;
      const th = threadOf(s.place, s.at), u = s.place.unit;
      if (th.caret) {
        const c = doc.createElementNS(SVG, "path");
        c.setAttribute("d", th.caret); c.setAttribute("fill", s.colour); c.setAttribute("stroke", "none");
        svg.append(c);
        continue;
      }
      if (th.bracket) path(th.bracket, s.colour, 2 * u, ".85");
      if (Math.hypot(th.to[0] - th.from[0], th.to[1] - th.from[1]) > 8 * u) path(th.thread, s.colour, 1.2 * u, ".5");
      const dot = doc.createElementNS(SVG, "circle");
      dot.setAttribute("cx", String(th.from[0])); dot.setAttribute("cy", String(th.from[1])); dot.setAttribute("r", String(2.6 * u)); dot.setAttribute("fill", s.colour);
      svg.append(dot);
    }
  }

  // a sheet is lifted by its strip and lies where it is dropped; a double-click puts it back on its passage
  function grip(key: string, host: HTMLElement, root: HTMLElement): void {
    const hd = root.querySelector<HTMLElement>(".fold-hd");
    if (!hd || hd.dataset.grip) return;
    hd.dataset.grip = "1";
    hd.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || (e.target instanceof Element && e.target.closest("button"))) return;
      const s = shown.find((x) => x.key === key);
      if (!s) return;
      e.preventDefault();
      const per = s.place.perClient, from = { cx: e.clientX, cy: e.clientY, x: s.at.x, y: s.at.y };
      hd.setPointerCapture(e.pointerId);
      root.classList.add("lifted");
      const door = dom.float?.() ?? null, view = dom.view?.() ?? null;
      let up_ = false;
      const move = (m: PointerEvent) => {
        const x = from.x + (m.clientX - from.cx) * per, y = from.y + (m.clientY - from.cy) * per;
        if (door && view) {
          const [cx, cy] = view.toClient(x, y), w = s.at.w / per;
          if (up_) { door.drag(key, cx, cy); return; }
          if (cx < view.left - 1 || cx + w > view.right + 1) { up_ = true; lift(key, host, root, door, { x: cx, y: cy, w }); return; }
        }
        const at = { x: Math.max(0, Math.min(x, s.place.width - s.at.w)), y: Math.max(0, y) };
        moved.set(key, at);
        s.at = { ...s.at, ...at };
        host.style.left = at.x + "px"; host.style.top = at.y + "px";
        threads();
      };
      const up = () => { root.classList.remove("lifted"); if (up_) { holding = null; door!.drop(key); redraw(); } hd.removeEventListener("pointermove", move); hd.removeEventListener("pointerup", up); hd.removeEventListener("pointercancel", up); };
      hd.addEventListener("pointermove", move); hd.addEventListener("pointerup", up); hd.addEventListener("pointercancel", up);
    });
    hd.addEventListener("dblclick", (e) => { if (e.target instanceof Element && e.target.closest("button")) return; moved.delete(key); redraw(); });
    host.addEventListener("pointerdown", () => raise(key), true);
  }

  function lift(key: string, host: HTMLElement, root: HTMLElement, door: FloatDoor, at: At): void {
    const s = shown.find((x) => x.key === key);
    if (!s || !last) return;
    holding = key;
    away.set(key, { spot: s.spot, ids: new Set([...root.querySelectorAll<HTMLElement>(".fi[data-id]")].map((f) => f.dataset.id!)) });
    moved.delete(key);
    door.lift(key, at, typedIn(root));
    host.style.opacity = "0"; host.style.pointerEvents = "none";
    root.dataset.gone = "1";
    root.querySelectorAll(".fi").forEach((f) => f.remove());
    redraw();
  }

  function sizer(key: string, root: HTMLElement): void {
    const h = root.querySelector<HTMLElement>(":scope > .fold-size");
    if (!h || h.dataset.grip) return;
    h.dataset.grip = "1";
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const s = shown.find((x) => x.key === key), inner = root.querySelector<HTMLElement>(":scope > .fold-in");
      if (!s || !inner) return;
      e.preventDefault(); e.stopPropagation();
      const u = s.place.unit, per = s.place.perClient;
      const from = { cx: e.clientX, cy: e.clientY, w: s.at.w / u, h: inner.offsetHeight };
      h.setPointerCapture(e.pointerId);
      root.classList.add("sizing");
      let to: { w: number; h: number } | null = null;
      const move = (m: PointerEvent) => {
        const w = Math.max(200, Math.min(from.w + (m.clientX - from.cx) * per / u, (s.place.width - s.at.x) / u - 4));
        const ht = Math.max(72, from.h + (m.clientY - from.cy) * per / u);
        to = { w, h: ht };
        s.at = { ...s.at, w: w * u };
        s.host.style.width = s.at.w + "px";
        root.style.setProperty("--fold-h", ht + "px"); root.style.setProperty("--fold-max", ht + "px");
        threads();
      };
      const up = () => { if (to) kept.size(key, to); root.classList.remove("sizing"); h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up); };
      h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    });
    h.addEventListener("dblclick", () => { kept.size(key, null); root.style.removeProperty("--fold-h"); redraw(); });
  }

  function draw(items: readonly LayerItem[], on: LayerIntents): void {
    last = { items, on };
    listen();
    const held = items.find((it) => it.kind === "card" && it.held)?.id ?? null;
    if (held !== hand) {
      if (hand !== null && held !== null && Date.now() - bySheet > 1500) wanted.add(held);
      hand = held;
    }
    const groups = new Map<string, { spot: Spot; items: LayerItem[] }>();
    // what shows: a card the reader opened from its words or turned over, what is being written or asked, and what the
    // reader opened; a sheet holds only what shows
    const open = new Set<string>(), shows = new Set<string>(), was = new Set(shown.map((s) => s.key));
    const wash: Tints = { card: [], ask: [], "card-done": [], "card-on": [], pick: [] };
    for (const it of items) {
      if (it.kind === "card" && it.pick) { const words = dom.spotOf(it)?.tint; if (words) wash.pick!.push(words); continue; }
      const far = away.size ? [...away.values()].find((a) => a.ids.has(it.id)) : undefined;
      const spot = dom.spotOf(it) ?? far?.spot;
      if (!spot) continue;
      if (spot.tint && it.kind === "ask") wash.ask.push(spot.tint);
      if (spot.tint && it.kind === "card") (it.state === "done" ? wash["card-done"]! : wash.card).push(spot.tint);
      let g = groups.get(spot.key);
      if (!g) groups.set(spot.key, g = { spot, items: [] });
      g.items.push(it);
    }
    // cards whose words overlap are one place: a click on the shared words opens them together
    const byWords = [...groups.values()].filter((g) => g.spot.words && g.spot.tint && g.items.every(handled));
    for (let a = 0; a < byWords.length; a++) for (let b = a + 1; b < byWords.length; b++) {
      const x = byWords[a], y = byWords[b];
      if (!groups.has(y.spot.key) || !groups.has(x.spot.key) || !overlaps(x.spot.tint!, y.spot.tint!)) continue;
      x.items.push(...y.items);
      groups.delete(y.spot.key);
    }
    // said notes and conversations open by themselves only where a margin keeps them off the page
    const places = new Map<string, Place | null>();
    const byDefault = (key: string, g: { spot: Spot; items: LayerItem[] }, it: LayerItem) => {
      if (g.spot.hidden || kept.closed(key) || shut.has(it.id) || !(said(it) || (it.kind === "ask" && it.turns.length > 0))) return false;
      if (!places.has(key)) places.set(key, dom.place(g.spot));
      const p = places.get(key);
      return !!p && !!marginOf(p);
    };
    targets = [];
    for (const [key, g] of groups) {
      if (g.spot.words && g.spot.tint && !g.spot.hidden && g.items.some(handled)) targets.push({ key, range: g.spot.tint, ids: g.items.filter(handled).map((it) => it.id) });
      for (const it of g.items) {
        if (it.kind === "card" && it.state === "done" && asked.has(it.id)) { asked.delete(it.id); pinned.delete(it.id); }
        // a card is open until it is graded, unless the reader closed it or put it off
        const turned = it.kind === "card" && it.state !== "done" && !shut.has(it.id);
        // an ask stays open once asked, so its answer and the next question have somewhere to be
        if (it.kind === "ask" && it.writing !== null && !shut.has(it.id) && !g.spot.hidden) pinned.add(it.id);
        const writing = (it.kind === "note" && it.editing) || it.kind === "draft" || (asking_(it) && !shut.has(it.id));
        if (!g.spot.hidden && wanted.has(it.id)) { opened(it); wanted.delete(it.id); }
        const flying = !!away.get(key)?.ids.has(it.id) && !kept.closed(key) && !shut.has(it.id) && it.kind !== "card";
        if (flying || ((!g.spot.hidden || away.has(key)) && (turned || writing || pinned.has(it.id) || byDefault(key, g, it)))) { open.add(key); shows.add(it.id); }
      }
    }
    for (const [key, g] of groups) if (open.has(key) && g.spot.words && g.spot.tint && g.items.some((it) => it.kind === "card")) wash["card-on"]!.push(g.spot.tint);
    // read every place before anything is drawn, so drawing one sheet never makes the next read wait on layout
    for (const [key, g] of groups) if (open.has(key) && !g.spot.hidden && !places.has(key)) places.set(key, dom.place(g.spot));
    dom.clearTicks();
    const now: typeof shown = [], out: Flown[] = [], list: Floating[] = [];
    for (const k of [...away.keys()]) if (!open.has(k)) away.delete(k);
    for (const [key, g] of groups) {
      const far = away.get(key);
      if (far) {
        const vis = g.items.filter((it) => shows.has(it.id));
        markHidden(key, g.spot, g.items.filter((it) => !shows.has(it.id)));
        far.spot = g.spot; far.ids = new Set(vis.map((it) => it.id));
        let typed: Typed = [];
        out.push({ key, spot: g.spot, place: places.get(key) ?? null,
          acts: actsOf(key, g.items, () => typed), redo: (t) => { typed = t; } });
        const place = places.get(key) ?? null;
        if (place) scale = place.unit / place.perClient;
        list.push({ key, ids: vis.map((it) => it.id), scale, mini: kept.isMini(key), size: kept.sizeOf(key) });
        continue;
      }
      const place = open.has(key) ? places.get(key) ?? null : null;
      const sheet = place ? dom.sheet(key) : null;
      if (!place || !sheet) {
        // words are their own handle: nothing is added beside them
        if (g.spot.words) continue;
        const first = g.items[0];
        dom.tick(g.spot, g.items.map(markOf), peekOf(first), () => {
          // everything on the passage opens; a card still to answer shuts again once it is graded
          kept.close(key, false);
          for (const it of g.items) { shut.delete(it.id); if (g.spot.hidden) wanted.add(it.id); else opened(it); }
          if (!g.spot.hidden) raise(key);
          draw(items, on);
        });
        continue;
      }
      const vis = g.items.filter((it) => shows.has(it.id)), hid = g.items.filter((it) => !shows.has(it.id));
      markHidden(key, g.spot, hid);
      sheet.host.dataset.fold = key;
      delete sheet.root.dataset.gone;
      sheet.host.style.opacity = ""; sheet.host.style.pointerEvents = "";
      drawFold(sheet.root, modelOf(vis), actsOf(key, g.items, () => typedIn(sheet.root)));
      grip(key, sheet.host, sheet.root);
      sizer(key, sheet.root);
      const size = kept.sizeOf(key), small = kept.isMini(key), margin = !!marginOf(place), at = atOf(key, place), off = !!place.clipped;
      sheet.root.classList.toggle("mini", small);
      sheet.host.style.display = off ? "none" : "block";
      sheet.host.style.left = at.x + "px"; sheet.host.style.top = at.y + "px"; sheet.host.style.width = small ? "auto" : at.w + "px"; sheet.host.style.maxWidth = small ? at.w + "px" : "";
      // a sheet is never taller than most of the window, at whatever scale it is drawn
      const win = sheet.root.ownerDocument.defaultView;
      if (size) { sheet.root.style.setProperty("--fold-h", size.h + "px"); sheet.root.style.setProperty("--fold-max", size.h + "px"); }
      else { sheet.root.style.removeProperty("--fold-h"); if (win) sheet.root.style.setProperty("--fold-max", Math.round(roomOf(place, win.innerHeight * 0.72 * place.perClient) / place.unit) + "px"); }
      watch(key, sheet.host);
      if (!was.has(key) || !order.includes(key)) order = [...order.filter((k) => k !== key), key];
      now.push({ key, spot: g.spot, place, dock: at.y, at, colour: colourOf(vis), host: sheet.host, margin, off });
    }
    shown = now;
    const had = flown.length > 0;
    flown = out;
    if (had || list.length) dom.float?.()?.set(list, items);
    tie();
    settle();
    order = order.filter((k) => shown.some((s) => s.key === k));
    stack();
    const keep = new Set(shown.map((s) => s.key));
    if (shown.length) keep.add(THREADS);
    if (holding) keep.add(holding);
    dom.closeExcept(keep);
    tints = wash;
    paintTints();
    threads();
    on.drawn?.();
  }
  function markHidden(key: string, spot: Spot, hid: LayerItem[]): void {
    // what the open sheet doesn't hold is still marked beside its passage, and opens into the sheet
    if (hid.length && !spot.words) dom.tick(spot, hid.map(markOf), peekOf(hid[0]), () => { for (const it of hid) { shut.delete(it.id); opened(it); } raise(key); redraw(); });
  }
  function actsOf(key: string, of: LayerItem[], typed: () => Typed): FoldIntents {
    const on = last!.on;
    return {
      ...on,
      mini: (to) => { kept.mini(key, to); raise(key); redraw(); },
      // an item's buttons outlive this draw: they redraw whatever was drawn last
      later: (id) => { bySheet = Date.now(); shut.add(id); pinned.delete(id); on.later(id); redraw(); },
      grade: (id, got) => { bySheet = Date.now(); on.grade(id, got); },
      show: (id) => { bySheet = Date.now(); on.show(id); },
      shut: () => {
        const items = last?.items ?? [], now = of.map((it) => items.find((x) => x.id === it.id) ?? it), text = typed();
        kept.close(key, true);
        for (const it of now) pinned.delete(it.id);
        for (const it of now) if (it.kind === "card" || it.kind === "ask") shut.add(it.id);
        const mine = now.find((it) => it.kind === "note" && it.editing) as FoldNote | undefined;
        const draft = now.find((it) => it.kind === "draft");
        // words picked to ask about and never asked are let go with their sheet
        for (const it of now) if (it.kind === "ask" && !it.turns.length && it.writing === null) on.discard(it.id);
        // a card being written keeps its sheet open unless nothing was written yet
        if (draft) { if (text.find((t) => t.id === draft.id)?.v.some((v) => v.trim())) { pinned.add(draft.id); redraw(); } else on.discard(draft.id); }
        else if (mine) on.leave(mine.id, text.find((t) => t.id === mine.id)?.v[0] ?? mine.text);
        else redraw();
      },
    };
  }
  function redrawWith(key: string, typed: Typed): void {
    redraw();
    if (shown.some((s) => s.key === key)) typeIn(dom.sheet(key)!.root, typed);
  }
  const back: LayerDrawer["back"] = {
    act: (key, act, args) => { const f = flown.find((x) => x.key === key)?.acts[act] as ((...a: (string | boolean)[]) => void) | undefined; f?.(...args); },
    shut: (key, typed) => { const f = flown.find((x) => x.key === key); f?.redo(typed); f?.acts.shut(); },
    mini: (key, on) => { kept.mini(key, on); redraw(); },
    size: (key, s) => { kept.size(key, s); redraw(); },
    home: (key, typed) => { if (away.delete(key)) redrawWith(key, typed); },
    land: (key, at, typed) => {
      const p = dom.view?.()?.toPlane(at.x, at.y);
      if (!p || !away.delete(key)) return;
      moved.set(key, { x: p[0], y: p[1] });
      redrawWith(key, typed);
    },
  };
  function atOf(key: string, place: Place): { x: number; y: number; w: number } {
    const size = kept.sizeOf(key), margin = !!marginOf(place);
    const at = { ...dockOf(place), ...(moved.get(key) ?? {}) };
    if (size) at.w = Math.min(size.w * place.unit, place.width - 8 * place.unit);
    // a tab with no margin to lie in sits on the column's right edge, level with its words
    if (kept.isMini(key) && !margin && !moved.has(key)) { at.x = Math.max(0, Math.min(place.column.right - 150 * place.unit, place.width - 150 * place.unit)); at.y = place.passage.top; }
    // a sheet dropped near an edge stays reachable when the window narrows
    at.x = Math.max(moved.has(key) ? 0 : place.left ?? 0, Math.min(at.x, place.width - at.w));
    return at;
  }
  function follow(): void {
    trail();
    if (!shown.length) return;
    // every place is read before any sheet moves, so moving one never makes the next read wait on layout
    const places = shown.map((s) => dom.place(s.spot));
    let any = false;
    shown.forEach((s, i) => {
      const place = places[i], off = !place || !!place.clipped;
      if (off !== s.off) { s.off = off; s.host.style.display = off ? "none" : "block"; any = true; }
      if (!place) return;
      const at = atOf(s.key, place);
      if (at.x !== s.at.x) s.host.style.left = at.x + "px";
      if (at.y !== s.at.y) s.host.style.top = at.y + "px";
      if (at.w !== s.at.w && !kept.isMini(s.key)) s.host.style.width = at.w + "px";
      if (at.x !== s.at.x || at.y !== s.at.y || at.w !== s.at.w || JSON.stringify(place) !== JSON.stringify(s.place)) any = true;
      s.place = place; s.at = at; s.dock = at.y; s.margin = !!marginOf(place);
    });
    if (settle() || any) threads();
  }
  // where the words of the windows over the panes are on screen, for the threads the plane draws to them
  function tie(): void {
    const v = flown.length ? dom.view?.() : null;
    if (!v) return;
    dom.float?.()?.tie(flown.map(({ key, place: p }) => {
      if (!p || p.clipped) return { key, place: null };
      const box = (b: Box): Box => { const [left, top] = v.toClient(b.left, b.top), [right, bottom] = v.toClient(b.right, b.bottom); return { left, top, right, bottom }; };
      const passage = box(p.passage), column = box({ ...p.column, top: 0, bottom: 0 }), at = p.hang ? v.toClient(p.hang.x, p.hang.y) : null;
      // the bracket is beside the words, inside their pane
      const unit = p.unit / p.perClient, edge = (BRACKET + 3) * unit;
      if (passage.bottom < v.top || passage.top > v.bottom) return { key, place: null };
      return { key, place: { passage, column: { left: Math.max(column.left, v.left + edge), right: Math.min(column.right, v.right - edge) }, unit, ...(at ? { hang: { x: at[0], y: at[1] } } : {}) } };
    }));
  }
  function trail(): void {
    if (!flown.length) return;
    for (const f of flown) f.place = f.spot.hidden ? null : dom.place(f.spot);
    tie();
  }
  function opened(it: LayerItem): void {
    pinned.add(it.id);
    if (it.kind === "card" && it.state !== "done") asked.add(it.id);
  }
  function paintTints(): void {
    const on = hover ? targets.find((t) => t.key === hover)?.range : null;
    dom.tint?.(on ? { ...tints, "card-on": [...(tints["card-on"] ?? []), on] } : tints);
  }
  function hitAt(x: number, y: number): typeof targets {
    return targets.filter((t) => onWords(t.range.getClientRects(), x, y));
  }
  // a click on a card's words opens it, the way a reader's highlight does; a click on the page shuts the sheets that
  // were opened that way and not moved, never one open because its card is still to answer; Esc does the same
  function listen(): void {
    const at = dom.surface?.();
    if (!at || heard.has(at)) return;
    heard.add(at);
    const doc = "defaultView" in at ? at : at.ownerDocument;
    const inSheet = (e: Event) => e.composedPath().some((n) => n instanceof Element && (n.classList.contains("fold") || n.classList.contains("ftick") || n.classList.contains("fpeek") || n.tagName === "STRATA-FOLD"));
    at.addEventListener("click", (ev) => {
      const e = ev as MouseEvent;
      if (!last || e.button !== 0 || inSheet(e)) return;
      if (doc.getSelection()?.isCollapsed === false) return;
      const hits = hitAt(e.clientX, e.clientY);
      if (hits.length) {
        const ids = new Set(hits.flatMap((h) => h.ids));
        for (const it of last.items) if (ids.has(it.id)) { shut.delete(it.id); opened(it); }
        for (const h of hits) { kept.close(h.key, false); kept.mini(h.key, false); }
        raise(hits[0].key);
        draw(last.items, last.on);
        return;
      }
      if (shutWords()) draw(last.items, last.on);
    });
    let frame = 0, px = 0, py = 0;
    at.addEventListener("pointermove", (ev) => {
      const e = ev as PointerEvent;
      px = e.clientX; py = e.clientY;
      if (frame || e.pointerType === "touch") return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const hit = inSheet(e) ? null : hitAt(px, py)[0]?.key ?? null;
        if (hit === hover) return;
        hover = hit;
        const el = "defaultView" in at ? at.documentElement : at;
        el.style.cursor = hit ? "pointer" : "";
        paintTints();
      });
    });
    // a window over the panes stays put as its page scrolls, so only the thread to its words moves
    let trailing = 0;
    doc.addEventListener("scroll", () => {
      if (flown.length && !trailing) trailing = requestAnimationFrame(() => { trailing = 0; trail(); });
    }, { capture: true, passive: true });
    doc.addEventListener("keydown", (e) => { if (e.key === "Escape" && last && shutWords()) draw(last.items, last.on); });
  }
  function shutWords(): boolean {
    if (!last) return false;
    const words = new Set(targets.map((t) => t.key)), ids = new Set<string>();
    for (const s of shown) if (words.has(s.key) && !moved.has(s.key)) for (const t of targets) if (t.key === s.key) t.ids.forEach((id) => { if (pinned.has(id)) ids.add(id); });
    for (const id of ids) { pinned.delete(id); shut.add(id); }
    return ids.size > 0;
  }
  function redraw(): void { if (last) draw(last.items, last.on); }
  return {
    draw,
    redraw,
    follow,
    back,
    openFor: (ids) => { for (const id of ids) { wanted.add(id); shut.delete(id); } redraw(); },
    forget: () => {
      if (flown.length) dom.float?.()?.set([], []);
      away.clear(); flown = []; holding = null;
      pinned.clear(); wanted.clear(); shut.clear(); asked.clear(); moved.clear(); tall.clear(); kept.forget(); order = []; shown = []; last = null;
      targets = []; hover = null; tints = { card: [], ask: [] }; hand = null; bySheet = 0;
      watcher?.disconnect(); watcher = null;
      dom.closeExcept(new Set()); dom.clearTicks(); dom.tint?.({ card: [], ask: [], "card-done": [], "card-on": [], pick: [] });
    },
  };
}

/** The words a card or a question sits on, washed in its layer's colour: highlights, so the page's DOM is not touched. */
export function tintWords(doc: Document | null, t: Tints): void {
  const reg = doc?.defaultView?.CSS?.highlights, H = doc?.defaultView?.Highlight;
  if (!reg || !H) return;
  for (const [kind, ranges] of Object.entries(t)) {
    if (!ranges?.length) { reg.delete("strata-" + kind); continue; }
    const h = new H(...ranges);
    // the open card's wash lies over the others
    if (kind === "card-on" || kind === "pick") h.priority = 2;
    reg.set("strata-" + kind, h);
  }
}
