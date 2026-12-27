import { STRATA, type Box, type Floated, type FromPage, type LiveMark, type ToPage } from "./protocol.ts";
import type { LayerIntents, LayerItem } from "../fold/layers.ts";
import type { At, FloatDoor, Floating, FloatPlane, Tie, Typed } from "../fold/float.ts";

export interface HtmlHooks {
  /** a selection of words, or a labelled box picked whole (`box` names it) */
  onSelect(sel: { start: number; end: number; quote: string; box?: string | null; own?: string | null } | null, at: Box | null): void;
  /** `at` is the line of the mark that was tapped */
  onMark(id: string, at: Box | null): void;
  onPress(): void;
  /** the words to ask at, picked or in view; null when the page shows none */
  onHere?(at: { start: number; end: number; quote: string } | null): void;
  /** The saved state (JSON text) of the page opened at `url`, or null if it has none; rejects when it can't be read. */
  onLoad(url: string): Promise<string | null>;
  onSave(url: string, value: string): Promise<void>;
  /** how tall the page draws itself, in its own pixels */
  onHeight?(h: number): void;
  /** a key the room answers, pressed inside the page */
  onKey?(key: "f"): void;
  /** the pointer came near the page's top, at this height in the window */
  onNear?(y: number): void;
}

/** A page read a part at a time: where it opens, the button after its last part, and what the reader does in it. */
export interface DeckOf { at: number; end: string | null; onPart(at: number): void; onEnd(): void }

// Owns one sandboxed iframe and the conversation with the bridge inside it; knows nothing of the room.
export class HtmlEngine {
  private frame: HTMLIFrameElement | null = null;
  /** the page on screen while `frame` draws itself behind it */
  private leaving: HTMLIFrameElement | null = null;
  private showBy: ReturnType<typeof setTimeout> | undefined;
  private url = "";
  private ready = false;
  private queued: ToPage[] = [];
  private asks = new Map<number, (found: boolean) => void>();
  private n = 0;
  private hooks: HtmlHooks;
  private layerOn: LayerIntents | null = null;
  /** the last paint of each kind, which a frame that replaces this one must also get */
  private drawn: { marks?: ToPage; layers?: ToPage; deck?: ToPage & { t: "deck" } } = {};

  private deckOn: DeckOf | null = null;

  private items: readonly LayerItem[] = [];
  private floats: FloatPlane | null;
  private door: FloatDoor | null;

  /** `floats`: the plane over the panes, for sheets dragged out of the page */
  constructor(hooks: HtmlHooks, floats: FloatPlane | null = null) {
    this.hooks = hooks;
    this.floats = floats;
    const tell = (key: string, did: Floated) => this.post({ t: "float", key, did });
    const inside = (at: At): At => { const r = this.frame?.getBoundingClientRect(); return r ? { ...at, x: at.x - r.left, y: at.y - r.top } : at; };
    this.door = floats?.door({
      pane: () => this.frame?.getBoundingClientRect() ?? null,
      act: (key, act, args) => tell(key, { act, args }),
      shut: (key, typed) => tell(key, { act: "shut", typed }),
      mini: (key, on) => tell(key, { act: "mini", on }),
      size: (key, size) => tell(key, { act: "size", size }),
      home: (key, typed) => tell(key, { act: "home", typed }),
      land: (key, at, typed) => tell(key, { act: "land", at: inside(at), typed }),
    }) ?? null;
    addEventListener("message", this.hear);
  }

  open(host: HTMLElement, url: string): void {
    if (this.frame && this.frame.isConnected && this.frame.parentElement === host && this.url === url) return;
    // what was asked before the frame existed still goes to it once it is ready; so does a paint the reader
    // sent for this page while the frame it replaces was still up, since that one is about to go
    const asked = this.queued;
    const drawn = Object.values(this.drawn).filter((m) => !asked.some((a) => a.t === m.t));
    // the page on screen stays there until the next one has drawn itself: swapping at once flashes a blank frame
    const onScreen = this.frame && !this.frame.classList.contains("arriving") ? this.frame : this.leaving;
    const keep = onScreen?.isConnected && onScreen.parentElement === host ? onScreen : null;
    if (keep === this.frame) this.frame = null; else if (keep) this.leaving = null;
    this.close();
    if (keep) { this.leaving = keep; keep.classList.add("leaving"); }
    this.queued = [...asked, ...drawn];
    const f = document.createElement("iframe");
    // no allow-same-origin: with it, the page could lift its own sandbox
    f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-forms");
    f.setAttribute("allow", "fullscreen");
    f.setAttribute("title", "live page");
    f.className = "html-frame arriving";
    f.src = url;
    host.appendChild(f);
    this.frame = f; this.url = url;
    this.showBy = setTimeout(() => this.show(f), 4000);
  }

  private show(f: HTMLIFrameElement): void {
    if (this.frame !== f) return;
    clearTimeout(this.showBy);
    f.classList.remove("arriving");
    this.leaving?.remove(); this.leaving = null;
  }

  close(): void {
    clearTimeout(this.showBy);
    this.leaving?.remove(); this.leaving = null;
    this.frame?.remove();
    this.frame = null; this.url = ""; this.ready = false; this.queued = [];
    this.door?.set([], []);
    for (const done of this.asks.values()) done(false);
    this.asks.clear();
  }

  dispose(): void { this.close(); removeEventListener("message", this.hear); }

  paint(marks: LiveMark[], open: string | null): void {
    // only the latest paint matters, so a queue before ready keeps one
    this.queued = this.queued.filter((m) => m.t !== "marks");
    this.post(this.drawn.marks = { t: "marks", marks, open });
  }

  /** the page draws these layers itself; what the reader does in them comes back through `on` */
  layers(items: readonly LayerItem[], on: LayerIntents, scale: number, fresh = false): void {
    this.layerOn = on;
    this.items = items;
    this.queued = this.queued.filter((m) => m.t !== "layers");
    this.post(this.drawn.layers = { t: "layers", items: [...items], scale, fresh, floats: !!this.floats?.element() });
  }

  /** reads the page a part at a time; null reads it as it is */
  deck(d: DeckOf | null): void {
    this.deckOn = d;
    this.queued = this.queued.filter((m) => m.t !== "deck");
    if (!d) { delete this.drawn.deck; return; }
    if (this.drawn.deck?.end === d.end && this.ready) return;
    this.post(this.drawn.deck = { t: "deck", at: d.at, end: d.end });
  }
  step(by: number): void { if (this.ready) this.post({ t: "step", by }); }

  reveal(quote: string | null, slug: string | null, box: string | null = null): Promise<boolean> {
    if (!this.frame) return Promise.resolve(false);
    const n = ++this.n;
    return new Promise((resolve) => {
      this.asks.set(n, resolve);
      this.post({ t: "reveal", n, quote, slug, box });
      setTimeout(() => { if (this.asks.delete(n)) resolve(false); }, 4000);
    });
  }

  /** on: remember where the page is being read, whatever is revealed next; off: go back there */
  hold(on: boolean): void { this.post({ t: "hold", on }); }

  clearSelection(): void { this.post({ t: "clear" }); }
  /** asks the page for the words to ask at; the answer comes back through onHere */
  here(): void { this.post({ t: "here" }); }
  focus(): void { this.frame?.focus(); }

  private post(m: ToPage): void {
    if (!this.ready || !this.frame?.contentWindow) { this.queued.push(m); return; }
    this.frame.contentWindow.postMessage({ [STRATA]: m }, "*");
  }

  // only to the frame that asked: a page swapped out meanwhile hears nothing
  private answer(asked: HTMLIFrameElement, reply: Promise<ToPage>): void {
    void reply.then((m) => { if (this.frame === asked) asked.contentWindow?.postMessage({ [STRATA]: m }, "*"); });
  }

  // the frame's origin is opaque ("null"), so the sender is checked by window, never by origin
  private hear = (e: MessageEvent): void => {
    const f = this.frame;
    if (!f || e.source !== f.contentWindow) return;
    const m = (e.data || {})[STRATA] as FromPage | undefined;
    if (!m) return;
    const at = (b: Box): Box => { const r = f.getBoundingClientRect(); return { ...b, left: b.left + r.left, top: b.top + r.top }; };
    switch (m.t) {
      case "ready": { this.ready = true; const q = this.queued; this.queued = []; q.forEach((x) => this.post(x)); break; }
      case "painted": this.show(f); break;
      case "sel": this.hooks.onSelect({ start: m.start, end: m.end, quote: m.quote, box: m.at ?? null, own: m.own }, at(m.box)); break;
      case "unsel": this.hooks.onSelect(null, null); break;
      case "here": this.hooks.onHere?.(m.quote ? { start: m.start, end: m.end, quote: m.quote } : null); break;
      case "mark": this.hooks.onMark(m.id, m.box ? at(m.box) : null); break;
      case "layer": {
        const on = this.layerOn;
        if (!on) break;
        if (m.intent === "edit" || m.intent === "remove" || m.intent === "show" || m.intent === "later" || m.intent === "discard") on[m.intent](m.id);
        else if (m.intent === "keep" || m.intent === "format") on[m.intent](m.id, String(m.text ?? ""), String(m.back ?? ""));
        else if (m.intent === "grade") on.grade(m.id, !!m.got);
        else if (m.intent === "again") on.again?.(m.id);
        else on[m.intent](m.id, String(m.text ?? ""));
        break;
      }
      case "lift": {
        const r = f.getBoundingClientRect(), a = m.at;
        if ([a?.x, a?.y, a?.w].every(Number.isFinite)) this.door?.lift(String(m.key), { x: a.x + r.left, y: a.y + r.top, w: a.w }, typedOf(m.typed));
        break;
      }
      case "drag": { const r = f.getBoundingClientRect(); if (Number.isFinite(m.x) && Number.isFinite(m.y)) this.door?.drag(String(m.key), m.x + r.left, m.y + r.top); break; }
      case "drop": this.door?.drop(String(m.key)); break;
      case "ties": { const r = f.getBoundingClientRect(); this.door?.tie(tiesOf(m.list, r.left, r.top)); break; }
      case "floats": this.door?.set(listOf(m.list), this.items); break;
      case "revealed": { const done = this.asks.get(m.n); this.asks.delete(m.n); done?.(m.found); break; }
      case "key": if (m.key === "f") this.hooks.onKey?.("f"); break;
      case "near": if (Number.isFinite(m.y)) this.hooks.onNear?.(m.y + f.getBoundingClientRect().top); break;
      case "part": if (Number.isInteger(m.at) && m.at >= 0 && this.drawn.deck) { this.drawn.deck.at = m.at; this.deckOn?.onPart(m.at); } break;
      // the button took the keyboard into the frame, and what it opens is outside
      case "end": f.blur(); this.deckOn?.onEnd(); break;
      case "press": this.hooks.onPress(); break;
      case "height": this.hooks.onHeight?.(m.h); break;
      case "load": this.answer(f, this.hooks.onLoad(this.url).then((value) => ({ t: "state", n: m.n, value }) as ToPage,
        (e: unknown) => ({ t: "state", n: m.n, value: null, why: reason(e) }))); break;
      case "save": this.answer(f, this.hooks.onSave(this.url, m.value).then(() => ({ t: "saved", n: m.n, ok: true }) as ToPage,
        (e: unknown) => ({ t: "saved", n: m.n, ok: false, why: reason(e) }))); break;
    }
  };
}

// a page can say anything: only plain values of the right shape reach the room's own sheets
const typedOf = (t: unknown): Typed => (Array.isArray(t) ? t : []).map((x: Typed[number]) => ({ id: String(x?.id), v: Array.isArray(x?.v) ? x.v.map(String) : [], on: Number(x?.on) }));
const listOf = (l: unknown): Floating[] => (Array.isArray(l) ? l : []).map((x: Floating) => ({
  key: String(x?.key), ids: Array.isArray(x?.ids) ? x.ids.map(String) : [], scale: Math.min(8, Math.max(0.2, Number(x?.scale) || 1)), mini: !!x?.mini,
  size: Number.isFinite(x?.size?.w) && Number.isFinite(x?.size?.h) ? { w: x.size!.w, h: x.size!.h } : null,
}));
const tiesOf = (l: unknown, x: number, y: number): Tie[] => (Array.isArray(l) ? l : []).map((t: Tie) => {
  const p = t?.place, b = p?.passage, c = p?.column, h = p?.hang;
  if (!p || ![b?.left, b?.right, b?.top, b?.bottom, c?.left, c?.right, p.unit, h?.x ?? 0, h?.y ?? 0].every(Number.isFinite)) return { key: String(t?.key), place: null };
  return { key: String(t.key), place: { unit: p.unit, passage: { left: b!.left + x, right: b!.right + x, top: b!.top + y, bottom: b!.bottom + y },
    column: { left: c!.left + x, right: c!.right + x }, ...(h ? { hang: { x: h.x + x, y: h.y + y } } : {}) } };
});
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e ?? "it couldn't be saved")).slice(0, 300);
