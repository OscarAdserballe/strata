// The windows dragged out of their page: they lie on one plane over every pane, fixed to the screen. The page
// they came from still decides what each holds and does what is asked in it; here they are only drawn and moved.
import { drawFold, type FoldIntents } from "./view.ts";
import { colourOf, modelOf, SVG, threadOf, type LayerItem, type Tied } from "./layers.ts";

export interface At { x: number; y: number; w: number }
/** What was typed in a sheet and not sent yet, by item: a sheet drawn again elsewhere must not lose it. */
export type Typed = { id: string; v: string[]; on: number }[];
export type Act = Exclude<keyof FoldIntents, "shut" | "mini">;
export const ACTS: readonly Act[] = ["edit", "leave", "remove", "reply", "show", "later", "grade", "format", "keep", "discard", "ask", "again"];
export type Size = { w: number; h: number } | null;

/** One window as its page wants it; `scale` is CSS zoom, sizes are in the sheet's own pixels. */
export interface Floating { key: string; ids: string[]; scale: number; mini: boolean; size: Size }
/** Where a window's words are on screen; null while they are out of sight. */
export interface Tie { key: string; place: Tied | null }
/** What a page asks of the plane. Places are in the page's own window. */
export interface FloatDoor {
  lift(key: string, at: At, typed: Typed): void;
  drag(key: string, x: number, y: number): void;
  drop(key: string): void;
  set(list: Floating[], items: readonly LayerItem[]): void;
  tie(list: Tie[]): void;
}
/** What the plane tells the page. */
export interface FloatBack {
  /** the page's pane on screen; a window dropped wholly inside it goes back to lying on the page */
  pane(): { left: number; top: number; right: number } | null;
  act(key: string, act: Act, args: (string | boolean)[]): void;
  shut(key: string, typed: Typed): void;
  mini(key: string, on: boolean): void;
  size(key: string, s: Size): void;
  /** back to its words */
  home(key: string, typed: Typed): void;
  land(key: string, at: At, typed: Typed): void;
}

export function typedIn(root: ParentNode): Typed {
  const out: Typed = [];
  for (const fi of root.querySelectorAll<HTMLElement>(".fi[data-id]")) {
    const all = [...fi.querySelectorAll("textarea")];
    const act = fi.ownerDocument.activeElement ?? null, inner = (fi.getRootNode() as Document | ShadowRoot).activeElement ?? act;
    if (all.length) out.push({ id: fi.dataset.id!, v: all.map((t) => t.value), on: all.indexOf(inner as HTMLTextAreaElement) });
  }
  return out;
}
export function typeIn(root: ParentNode, typed: Typed): void {
  for (const t of typed) {
    const all = [...root.querySelectorAll<HTMLElement>(".fi[data-id]")].find((f) => f.dataset.id === t.id)?.querySelectorAll("textarea");
    if (!all) continue;
    t.v.forEach((v, i) => { if (all[i]) all[i].value = v; });
    const ta = all[t.on];
    // after the item's own first focus, which waits for a microtask
    if (ta) queueMicrotask(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); });
  }
}

const KEEP = 44; // of a window always left on screen, so its strip can be caught

export interface FloatPlane {
  attach(el: HTMLElement | null): void;
  element(): HTMLElement | null;
  door(back: FloatBack): FloatDoor;
}

export function floatPlane(): FloatPlane {
  let plane: HTMLElement | null = null, top = 1;
  const doors = new Set<() => void>();
  const refit = () => doors.forEach((f) => f());

  function door(back: FloatBack): FloatDoor {
    interface Sheet { el: HTMLElement; at: At; f: Floating; usual: number; colour: string; tie: Tied | null }
    const sheets = new Map<string, Sheet>();
    const lifted = new Map<string, { at: At; typed: Typed }>();

    const fit = (at: At): At => ({ ...at, x: Math.max(0, Math.min(at.x, innerWidth - at.w)), y: Math.max(0, Math.min(at.y, innerHeight - KEEP)) });
    function put(s: Sheet): void {
      if (!plane) return;
      const r = plane.getBoundingClientRect(), z = r.width / parseFloat(getComputedStyle(plane).width) || 1, zoom = s.f.scale / z;
      s.el.style.zoom = String(zoom);
      s.el.style.left = (s.at.x - r.left) / z / zoom + "px"; s.el.style.top = (s.at.y - r.top) / z / zoom + "px";
      s.el.style.width = s.f.mini ? "auto" : s.at.w / s.f.scale + "px";
      s.el.style.maxWidth = s.f.mini ? s.at.w / s.f.scale + "px" : "";
    }
    // a thread from each window to the words it came from, across the panes
    let svg: SVGSVGElement | null = null;
    function thread(): void {
      if (!plane) return;
      if (!sheets.size) { svg?.remove(); svg = null; return; }
      const doc = plane.ownerDocument, r = plane.getBoundingClientRect();
      if (svg?.parentElement !== plane) { svg?.remove(); svg = doc.createElementNS(SVG, "svg") as SVGSVGElement; svg.setAttribute("class", "float-threads"); plane.prepend(svg); }
      svg.setAttribute("viewBox", `${r.left} ${r.top} ${r.width} ${r.height}`);
      svg.replaceChildren();
      const add = (tag: string, at: Record<string, string>) => { const e = doc.createElementNS(SVG, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); svg!.append(e); };
      for (const s of sheets.values()) {
        if (!s.tie) continue;
        const t = threadOf(s.tie, s.at), u = s.tie.unit, line = (d: string, w: number, o: string) => { if (d) add("path", { d, fill: "none", stroke: s.colour, "stroke-width": String(w * u), "stroke-linecap": "round", opacity: o }); };
        line(t.bracket, 2, ".85"); line(t.thread, 1.2, ".5");
        if (!t.caret) add("circle", { cx: String(t.from[0]), cy: String(t.from[1]), r: String(2.6 * u), fill: s.colour });
      }
    }
    function move(key: string, x: number, y: number): void {
      const s = sheets.get(key);
      if (!s) return;
      s.at = fit({ ...s.at, x, y });
      put(s);
      thread();
    }
    function drop(key: string): void {
      const s = sheets.get(key), p = back.pane();
      s?.el.classList.remove("lifted");
      if (!s || !p || s.at.x < p.left - 1 || s.at.x + s.at.w > p.right + 1) return;
      const typed = typedIn(s.el);
      // its editor is going back to the page, not being left
      s.el.dataset.gone = "1";
      back.land(key, s.at, typed);
    }
    function hold(el: HTMLElement, e: PointerEvent, on: (dx: number, dy: number) => void, done: () => void): void {
      e.preventDefault();
      const x = e.clientX, y = e.clientY;
      el.setPointerCapture(e.pointerId);
      const go = (m: PointerEvent) => on(m.clientX - x, m.clientY - y);
      const end = () => { el.removeEventListener("pointermove", go); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); done(); };
      el.addEventListener("pointermove", go); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    }
    function handles(key: string, el: HTMLElement): void {
      el.addEventListener("pointerdown", () => { el.style.zIndex = String(++top); }, true);
      const onButton = (e: Event) => e.target instanceof Element && !!e.target.closest("button");
      const hd = el.querySelector<HTMLElement>(".fold-hd")!, corner = el.querySelector<HTMLElement>(":scope > .fold-size")!;
      hd.addEventListener("pointerdown", (e) => {
        const s = sheets.get(key);
        if (e.button !== 0 || onButton(e) || !s) return;
        const from = s.at;
        el.classList.add("lifted");
        hold(hd, e, (dx, dy) => move(key, from.x + dx, from.y + dy), () => drop(key));
      });
      hd.addEventListener("dblclick", (e) => { if (onButton(e)) return; const typed = typedIn(el); el.dataset.gone = "1"; back.home(key, typed); });
      corner.addEventListener("pointerdown", (e) => {
        const s = sheets.get(key), inner = el.querySelector<HTMLElement>(":scope > .fold-in");
        if (e.button !== 0 || !s || !inner) return;
        e.stopPropagation();
        const w0 = s.at.w, h0 = inner.offsetHeight, k = s.f.scale;
        let to: Size = null;
        el.classList.add("sizing");
        hold(corner, e, (dx, dy) => {
          const w = Math.max(200, Math.min(w0 + dx, innerWidth - s.at.x) / k), h = Math.max(72, h0 + dy / k);
          to = { w, h };
          s.at = { ...s.at, w: w * k };
          tall(el, to, k);
          put(s);
          thread();
        }, () => { el.classList.remove("sizing"); if (to) back.size(key, to); });
      });
      corner.addEventListener("dblclick", () => back.size(key, null));
    }
    function tall(el: HTMLElement, size: Size, scale: number): void {
      if (size) { el.style.setProperty("--fold-h", size.h + "px"); el.style.setProperty("--fold-max", size.h + "px"); }
      else { el.style.removeProperty("--fold-h"); el.style.setProperty("--fold-max", Math.round(innerHeight * 0.72 / scale) + "px"); }
    }

    doors.add(() => { for (const s of sheets.values()) { s.at = fit(s.at); tall(s.el, s.f.size, s.f.scale); put(s); } thread(); });
    return {
      drag: move,
      tie(list) { for (const t of list) { const s = sheets.get(t.key); if (s) s.tie = t.place; } thread(); },
      drop,
      lift(key, at, typed) { lifted.set(key, { at: fit(at), typed }); },
      set(list, items) {
        const keep = new Set(list.map((f) => f.key));
        for (const [k, s] of sheets) if (!keep.has(k)) { s.el.remove(); sheets.delete(k); }
        for (const f of list) {
          const its = f.ids.map((id) => items.find((it) => it.id === id)).filter((it): it is LayerItem => !!it);
          let s = sheets.get(f.key);
          const up = lifted.get(f.key);
          if (!plane || !its.length || (!s && !up)) continue;
          const fresh = !s || s.el.parentElement !== plane;
          if (!s) sheets.set(f.key, s = { el: plane.ownerDocument.createElement("div"), at: up!.at, f, usual: up!.at.w / f.scale, colour: "", tie: null });
          else if (f.size && !s.el.classList.contains("sizing")) s.at = { ...s.at, w: f.size.w * f.scale };
          else if (!f.size && s.f.size) s.at = { ...s.at, w: s.usual * f.scale };
          else if (f.scale !== s.f.scale) s.at = { ...s.at, w: s.at.w * f.scale / s.f.scale };
          s.f = f;
          s.colour = colourOf(its);
          delete s.el.dataset.gone;
          if (up) { s.at = up.at; lifted.delete(f.key); s.el.classList.add("lifted"); }
          const on = Object.fromEntries(ACTS.map((a) => [a, (...args: (string | boolean)[]) => back.act(f.key, a, args)])) as unknown as FoldIntents;
          const first = !s.el.firstElementChild, el = s.el;
          drawFold(el, modelOf(its), { ...on, mini: (to) => back.mini(f.key, to), shut: () => back.shut(f.key, typedIn(el)) });
          if (first) handles(f.key, el);
          if (fresh) { el.dataset.fold = f.key; el.style.zIndex = String(++top); plane.append(el); }
          el.classList.toggle("mini", f.mini);
          if (!el.classList.contains("sizing")) tall(el, f.size, f.scale);
          s.at = fit(s.at);
          put(s);
          if (up) typeIn(el, up.typed);
        }
        thread();
      },
    };
  }

  return {
    attach(el) {
      if (el === plane) return;
      plane = el;
      if (el) addEventListener("resize", refit); else removeEventListener("resize", refit);
    },
    element: () => plane,
    door,
  };
}
