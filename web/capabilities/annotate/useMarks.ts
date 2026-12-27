import { useEffect, useRef, useState } from "react";
import { widenQuote } from "../../../shared/reading/compile-quote.ts";
import type { MutableRefObject } from "react";
import type { Mark } from "../../../shared/types/index.ts";
import { StrataAPI } from "../../data/api.ts";
import { store as roomStore } from "../../data/store.ts";
import { marksKey } from "../../data/entities/boards.ts";
import { marks as markOps, newMarkId, type MarkDraft } from "../../data/entities/marks.ts";
import { textLayerRange } from "../../engines/find/paint.ts";
import { compileQuote } from "../../../shared/reading/compile-quote.ts";
import { mergeRects, rectsToFractions } from "../../../shared/reading/marks.ts";
import { proseSelection, type ProseMaps } from "../../engines/prose/offsets.ts";
import { zoomOf } from "../../engines/zoom/zoom.ts";
import { NUDGE_PX } from "../../engines/pdf/window.ts";
import { TOUCH } from "../../platform/device.js";
import { begin as journey, end as arrived } from "../../platform/rum.ts";
import { actFor, type PickMode } from "./mode.ts";
import { asking, newAskId } from "../fold/asking.ts";
import { openFoldCard } from "../card/doors.ts";
import { pdfSelection, type PageTextIndex, type PdfRange } from "./selection.ts";
import { sentenceAround } from "../../../shared/reading/sentence.ts";

type Ref<T> = MutableRefObject<T>;
export interface MarkSource { id: string; kind: string }
export interface OpenMark { id: string; draft: string }
/** where the touch confirm sits: under the picked words, since the native copy menu takes the space over them */
export interface PickConfirmAt { x: number; y: number }
type Place = { start: number; end: number; quote: string; page: number | null; rects: number[][]; box: string | null; block: number | null };

export interface MarksReader {
  pageRef: Ref<HTMLElement | null>;
  proseRef: Ref<HTMLElement | null>;
  pdfHostRef: Ref<HTMLElement | null>;
  docRef: Ref<{ maps: ProseMaps; text: string }>;
  pageIndex(page: number): PageTextIndex | null | undefined;
  live(): { activeId: string | null; src: MarkSource | null; onHome: boolean; treeOpen: boolean };
  toast(t: string, ms?: number): void;
  toastWhy(e: unknown, said: string): void;
  reread(boardId: string): void;
  clearLive?(): void;
  /** asks the live page for the words to ask at; they come back through askLive */
  liveHere?(): void;
}
/** words picked in a live page, or a whole labelled box (`box`) */
export interface LiveSelection { start: number; end: number; quote: string; box?: string | null; own?: string | null }

const NO_MARKS: readonly Mark[] = Object.freeze([]);
export function marksOn(bid: string | null | undefined, src: { id: string } | null | undefined): readonly Mark[] {
  if (!bid || !src) return NO_MARKS;
  const all = roomStore.get<Mark[]>(marksKey(bid));
  return all ? all.filter((m) => m.resourceId === src.id) : NO_MARKS;
}

type Act = { type: "create" | "delete"; id: string; payload: MarkDraft & { note?: string | null } }
  | { type: "note"; id: string; before: string | null; after: string | null };
type Failure = any;

/** mode: what picking words, or tapping a bare highlight, does (the reader bar's Read / Highlight / Note / Ask / Card) */
export function useMarks(reader: MarksReader, { pairIdx, loading, notesOnly = false, mode }: { pairIdx: number; loading: boolean; notesOnly?: boolean; mode: () => PickMode }) {
  const { pageRef, proseRef, pdfHostRef, docRef } = reader;
  const [confirm, setConfirm] = useState<PickConfirmAt | null>(null);
  const [openMark, setOpenMark] = useState<OpenMark | null>(null);
  // the PDF draw loop reads this long after the render that started it
  const openMarkRef = useRef(openMark);
  openMarkRef.current = openMark;
  // kept out of state so reading it never waits for a render
  const pdfSelRef = useRef<PdfRange | null>(null);
  // a live page's selection lives in its frame, so the bridge hands it over and it is held here
  const liveSelRef = useRef<LiveSelection | null>(null);
  // a ref, not state: a re-render on each push would repaint every mark
  const undoRef = useRef(new Map<string, { past: Act[]; future: Act[] }>());
  const undoOf = (bid: string) => {
    let u = undoRef.current.get(bid);
    if (!u) undoRef.current.set(bid, u = { past: [], future: [] });
    return u;
  };
  const markNow = (mid: string) => (roomStore.get<Mark[]>(marksKey(reader.live().activeId as string)) || []).find((x) => x.id === mid);
  const { toast, toastWhy } = reader;

  function paintPdfMarks(page: number | null = null) {
    const host = pdfHostRef.current; if (!host) return;
    const scope = page == null ? host : host.querySelector("#pg-" + page);
    if (!scope) return;
    scope.querySelectorAll(".mkbox").forEach((b) => b.remove());
    const { activeId: bid, src: s } = reader.live();
    const om = openMarkRef.current;
    if (!bid || !s || s.kind !== "pdf") return;
    for (const m of marksOn(bid, s)) {
      if (m.resourceId !== s.id || !m.page || !(m.rects || []).length) continue;
      if (page != null && m.page !== page) continue;
      const slide = host.querySelector("#pg-" + m.page);
      if (!slide) continue;
      // on a page without its canvas the boxes would float in an empty rectangle
      if (!slide.querySelector("canvas")) continue;
      (m.rects || []).forEach(([x, y, w, h], i) => {
        const b = document.createElement("div");
        b.className = "mkbox" + (m.note ? " said" : "") + (om && om.id === m.id ? " on" : "");
        // only the first box carries the id, so a multi-line mark gets one margin note
        if (i === 0) b.dataset.mark = m.id; else b.dataset.markPart = m.id;
        b.style.left = (x * 100) + "%"; b.style.top = (y * 100) + "%";
        b.style.width = (w * 100) + "%"; b.style.height = (h * 100) + "%";
        // no click handler: the box takes no pointer events, so the reader hit-tests instead
        slide.appendChild(b);
      });
    }
  }

  // the open mark changing relights the boxes drawn, rather than drawing them all again
  function lightPdfMarks(id: string | null) {
    pdfHostRef.current?.querySelectorAll<HTMLElement>(".mkbox").forEach((b) => b.classList.toggle("on", !!id && (b.dataset.mark ?? b.dataset.markPart) === id));
  }

  function remember(bid: string, act: Act) {
    const u = undoOf(bid);
    u.past.push(act);
    if (u.past.length > 60) u.past.shift();
    u.future = [];
  }
  const selectionNow = () => pdfSelRef.current || liveSelRef.current || proseSelection(proseRef.current, docRef.current.maps, docRef.current.text);

  async function markSelection(then: "note" | "none") {
    journey("highlight");
    const st = reader.live();
    const id = st.activeId, s = st.src;
    if (!id || !s || st.onHome || st.treeOpen) return;
    const sel = selectionNow() as (PdfRange | (ReturnType<typeof proseSelection> & { page?: number; rects?: number[][] })) | null;
    if (!sel) { toast("select a passage first"); return; }
    await keepMark(id, {
      resourceId: s.id, page: sel.page ?? null,
      // trimmed and capped as the server stores it, so the painted copy is not repainted
      start: sel.start, end: sel.end, quote: String(sel.quote).trim().slice(0, 4000), rects: sel.rects || [],
      ...((sel as LiveSelection).box ? { box: (sel as LiveSelection).box } : {}),
    } as MarkDraft, then);
  }

  async function keepMark(id: string, payload: MarkDraft, then: "note" | "none") {
    // painted before it is saved, so the highlight never waits on a round trip
    const mid = newMarkId();
    const saving = markOps.create(id, { ...payload, id: mid });
    arrived("highlight");
    dropSelection();
    const act: Act = { type: "create", id: mid, payload };
    remember(id, act);
    if (then === "note") setOpenMark({ id: mid, draft: "" });
    try { await saving; }
    catch (e) {
      // out of retries it may still have landed: re-read rather than make it twice
      markGaveUp(e as Failure, id, mid);
      const u = undoOf(id);
      u.past = u.past.filter((a) => a !== act);
      setOpenMark((o) => (o && o.id === mid ? null : o));
      toastWhy(e, "couldn't mark that");
    }
  }

  /** A quote's words on a PDF page, once that page has drawn; null when the page doesn't have them. */
  async function wordsAt(page: number, quote: string): Promise<{ range: Range; payload: MarkDraft } | null> {
    const rid = reader.live().src?.id, until = performance.now() + 5000;
    while (rid && reader.live().src?.id === rid && performance.now() < until) {
      const slide = pdfHostRef.current?.querySelector<HTMLElement>("#pg-" + page), idx = reader.pageIndex(page), cv = slide?.querySelector("canvas");
      if (slide && idx && cv && slide.querySelector(".tlayer [data-i]")) {
        const r = compileQuote(quote, { text: idx.text });
        const range = r.ok ? textLayerRange(slide, idx, r.at.start, r.at.end) : null;
        if (!r.ok || !range) return null;
        const { start, end } = r.at;
        return { range, payload: { resourceId: rid, page, start, end, quote: idx.text.slice(start, end), rects: mergeRects(rectsToFractions(Array.from(range.getClientRects()), cv.getBoundingClientRect())) } };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  }

  /** Writes a note on a claim's own words, or opens the one already there. */
  async function noteAt(page: number, quote: string): Promise<void> {
    const id = reader.live().activeId, at = await wordsAt(page, quote);
    if (!id || reader.live().activeId !== id) return;
    if (!at) { toast("those words aren't marked up on that page: select them to write a note"); return; }
    const { payload } = at, held = marksOn(id, { id: payload.resourceId }).find((m) => m.page === page && m.start === payload.start && m.end === payload.end);
    if (held) { setOpenMark({ id: held.id, draft: held.note || "" }); return; }
    await keepMark(id, payload, "note");
  }

  // prose snaps to whole words: a card's words are found again only as whole words
  function placeOf(sel: { start: number; end: number; quote: string; page?: number | null; rects?: readonly (readonly number[])[]; box?: string | null }, prose: boolean, block: number | null): Place | null {
    let { start, end } = sel, quote = String(sel.quote).trim();
    if (!quote) return null;
    if (prose) {
      const text = docRef.current.text, word = /[\p{L}\p{N}]/u;
      while (start > 0 && word.test(text[start - 1])) start--;
      while (end < text.length && word.test(text[end])) end++;
      quote = text.slice(start, end).trim();
    }
    return { start, end, quote: quote.slice(0, 4000), page: sel.page ?? null, rects: (sel.rects || []).map((r) => [...r]), box: sel.box ?? null, block };
  }
  // the words picked now, as a place a card or a question can hang on
  function pickedPlace(): Place | null {
    const sel = selectionNow() as (PdfRange | (ReturnType<typeof proseSelection> & { page?: number; rects?: number[][] })) | null;
    if (!sel) return null;
    const prose = !pdfSelRef.current && !liveSelRef.current;
    const pick = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).startContainer : null;
    return placeOf(sel, prose, prose ? blockOf(pick) : null);
  }
  // a mark made earlier, as the same place: its block is where its words are painted
  function markPlace(m: Mark): Place | null {
    const kind = reader.live().src?.kind || "", prose = kind !== "pdf" && kind !== "html";
    return placeOf(m, prose, prose ? blockOf(proseRef.current?.querySelector(`[data-mark="${CSS.escape(m.id)}"]`) ?? null) : null);
  }
  function blockOf(at: Node | null): number | null {
    const b = (at?.nodeType === 3 ? at.parentElement : at as Element | null)?.closest<HTMLElement>("[data-b]");
    return b ? Number(b.dataset.b) : null;
  }
  function dropSelection() {
    window.getSelection()?.removeAllRanges();
    if (liveSelRef.current) { liveSelRef.current = null; reader.clearLive?.(); }
    pdfSelRef.current = null; setConfirm(null);
  }

  // the question is asked in the fold under these words; the ask is made with its first question
  function askAt(at: Place) {
    const st = reader.live();
    if (!st.activeId || !st.src || st.onHome || st.treeOpen) return;
    asking.set({ id: newAskId(), resourceId: st.src.id, ...at });
    StrataAPI.log("ask_selection", { board: st.activeId, chars: at.quote.length });
  }

  // "/": a question at the words picked, else at the sentence at the top of the view, so it never needs a selection first
  function askHere(): boolean {
    const st = reader.live();
    if (!st.activeId || !st.src || st.onHome || st.treeOpen) return false;
    const picked = pickedPlace();
    if (picked) { dropSelection(); askAt(picked); return true; }
    if (st.src.kind === "html") { if (!reader.liveHere) return false; reader.liveHere(); return true; }
    const at = inView(st.src.kind === "pdf");
    if (!at) { toast("nothing to ask at here — scroll to some words, or select them"); return true; }
    askAt(at);
    return true;
  }
  function askLive(words: { start: number; end: number; quote: string } | null) {
    if (!words) { toast("nothing to ask at here — scroll to some words, or select them"); return; }
    const at = placeOf(words, false, null);
    if (at) askAt(at);
  }
  // the sentence at the reading line, picked as if selected and read back the way a selection is
  function inView(pdf: boolean): Place | null {
    const sc = pageRef.current, host = pdf ? pdfHostRef.current : proseRef.current;
    if (!sc || !host) return null;
    const line = sc.getBoundingClientRect().top + sc.clientHeight * 0.12, probe = document.createRange();
    const blocks = pdf ? host.querySelectorAll<HTMLElement>(".slide .tlayer") : host.querySelectorAll<HTMLElement>("[data-b]");
    for (const b of blocks) {
      const box = b.getBoundingClientRect();
      if (box.bottom <= line || box.top >= sc.getBoundingClientRect().bottom) continue;
      const nodes: Text[] = [], starts: number[] = [];
      let text = "";
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
        if (n.parentElement?.closest(".katex-mathml,.mkbox")) continue;
        nodes.push(n); starts.push(text.length); text += n.data;
      }
      const i = nodes.findIndex((n) => { if (!n.data.trim()) return false; probe.selectNodeContents(n); const r = probe.getBoundingClientRect(); return r.height > 0 && r.bottom > line; });
      // a slide's text has no sentences to find: its line at the reading line is the place
      const s = i < 0 ? null : pdf ? lineOf(nodes, starts, i, probe) : sentenceAround(text, starts[i]);
      if (!s) continue;
      const pos = (o: number, end: boolean): [Text, number] => {
        let k = nodes.length - 1;
        while (k > 0 && (starts[k] > o || (end && starts[k] === o))) k--;
        return [nodes[k], Math.min(o - starts[k], nodes[k].data.length)];
      };
      const r = document.createRange();
      r.setStart(...pos(s.start, false)); r.setEnd(...pos(s.end, true));
      const sel = window.getSelection();
      if (!sel) return null;
      sel.removeAllRanges(); sel.addRange(r);
      const at = pdf ? (() => { const x = pdfSelection(reader.pageIndex); return x ? placeOf(x, false, null) : null; })() : pickedPlace();
      sel.removeAllRanges();
      if (at) return at;
    }
    return null;
  }

  function lineOf(nodes: Text[], starts: number[], i: number, probe: Range): { start: number; end: number } | null {
    const top = (k: number) => { probe.selectNodeContents(nodes[k]); return probe.getBoundingClientRect().top; };
    const at = top(i);
    let j = i;
    while (j + 1 < nodes.length && Math.abs(top(j + 1) - at) < 3) j++;
    let start = starts[i], end = starts[j] + nodes[j].data.length;
    const all = nodes.map((n) => n.data).join("");
    while (start < end && /\s/.test(all[start])) start++;
    while (end > start && /\s/.test(all[end - 1])) end--;
    return end > start ? { start, end } : null;
  }

  // the card is written in the fold under these words; nothing is saved until it is kept
  function cardAt(at: Place, own: string | null) {
    const st = reader.live();
    if (!st.activeId || !st.src || st.onHome || st.treeOpen) return;
    const kind = st.src.kind;
    // a card sits on its words: too few, or words that occur elsewhere too, grow until they are its alone
    const text = kind === "pdf" ? (at.page ? reader.pageIndex(at.page)?.text ?? null : null) : kind !== "html" ? docRef.current.text : null;
    const quote = text ? widenQuote(text, at.start, at.end)?.quote ?? null : kind === "html" && !at.box ? own : at.quote;
    if (!quote) { toast("these words don't make a place of their own: pick a passage of at most 40 words that occurs once"); return; }
    openFoldCard({ ...at, resourceId: st.src.id, quote }, st.src.kind);
  }

  // the mode decides what letting go of a selection does; in Read it stays a plain selection, to copy
  // the click that ends the drag would shut the note just opened
  const actedOnPick = useRef(false);
  const actNow = () => actFor(mode(), { ask: !notesOnly, card: !notesOnly });
  function actOnPick(): boolean {
    const act = actNow();
    if (!act) return false;
    actedOnPick.current = true;
    if (act === "highlight" || act === "note") { void markSelection(act === "note" ? "note" : "none"); return true; }
    const at = pickedPlace(), own = liveSelRef.current?.own ?? null;
    dropSelection();
    if (!at) return true;
    if (act === "ask") askAt(at); else cardAt(at, own);
    return true;
  }
  // on touch the handles are still moving when the selection first lands, so the mode's verb waits for a press
  function pressConfirm() { actOnPick(); }

  // a bare highlight tapped: Ask asks and Card writes a card at its words; otherwise its note opens, with remove beside it
  function tapMark(id: string) {
    const m = markNow(id);
    if (!m) return;
    setConfirm(null);
    const act = actNow();
    // a live page's own words for a card are known only while picked, so a mark made there earlier makes a card only from a box
    const live = reader.live().src?.kind === "html";
    if (act === "ask" || (act === "card" && (!live || m.box))) {
      const at = markPlace(m);
      if (at) { if (act === "ask") askAt(at); else cardAt(at, null); return; }
    }
    setOpenMark({ id, draft: m.note || "" });
  }

  // a mark act out of retries would block its lane: give the lane up and re-read
  function markGaveUp(e: Failure, bid: string, mid: string) {
    if (!e || !e.retryable) return;
    markOps.abandon(mid);
    reader.reread(bid);
  }

  async function saveNote(mid: string, text: string) {
    const id = reader.live().activeId; if (!id || !mid) return;
    const before = (markNow(mid) || {} as Partial<Mark>).note || "";
    const after = text.trim() ? text : null;
    try {
      await markOps.note(id, mid, after);
      remember(id, { type: "note", id: mid, before: before || null, after });
    } catch (e) {
      markGaveUp(e, id, mid);
      // a note written offline over one changed elsewhere is listed by the offline banner instead
      if (!(e as { clashed?: boolean } | null)?.clashed) toastWhy(e, "couldn't save that note");
    }
  }
  async function replyNote(mid: string, text: string) {
    const id = reader.live().activeId; if (!id || !mid || !text.trim()) return;
    try { await markOps.reply(id, mid, text); }
    catch (e) { markGaveUp(e, id, mid); toastWhy(e, "couldn't send that reply"); }
  }
  async function dropMark(mid: string) {
    const id = reader.live().activeId; if (!id || !mid) return;
    const m = markNow(mid);
    setOpenMark(null);
    try {
      await markOps.remove(id, mid);
      if (m) remember(id, { type: "delete", id: mid, payload: { resourceId: m.resourceId, page: m.page ?? null, start: m.start, end: m.end, quote: m.quote, note: m.note || null, rects: m.rects || [] } as MarkDraft });
      toast("mark removed — ⌘Z puts it back");
    } catch (e) { markGaveUp(e, id, mid); toastWhy(e, "couldn't remove that"); }
  }

  // every step goes through the mark's lane, so quick presses reach the server in order
  async function stepHistory(back: boolean) {
    const id = reader.live().activeId; if (!id) return;
    const u = undoOf(id);
    const from = back ? u.past : u.future, to = back ? u.future : u.past;
    const act = from.pop();
    if (!act) { toast(back ? "nothing to undo" : "nothing to redo"); return; }
    const undoing = back;
    try {
      if (act.type === "note") {
        const want = undoing ? act.before : act.after;
        await markOps.note(id, act.id, want);
        toast(undoing ? (act.before ? "note put back" : "note cleared") : "note redone");
      } else {
        // create-undone and delete-redone are the same move; so are the other two
        const removing = act.type === "create" ? undoing : !undoing;
        if (removing) {
          setOpenMark(null);
          await markOps.remove(id, act.id, undoing);
          toast(undoing ? "mark undone" : "mark removed");
        } else {
          act.id = act.id || newMarkId();
          await markOps.create(id, { ...act.payload, id: act.id });
          toast(undoing ? "mark put back" : "mark redone");
        }
      }
      to.push(act);
    } catch (e) {
      // the row is already gone: drop the step rather than wedge the stack
      markGaveUp(e, id, act.id);
      toastWhy(e, "couldn't undo that");
    }
  }

  // one listener on the scroller: the spans are rebuilt on every repaint
  function onReaderClick(e: { target: EventTarget | null; clientX: number; clientY: number }) {
    if (actedOnPick.current) { actedOnPick.current = false; return; }
    const t = e.target as Element | null;
    // the menu's own clicks land here too; do not read them as a click elsewhere
    if (t && t.closest && t.closest(".pickconfirm")) return;
    // a live selection means this was a drag, so the mode owns it
    // PDF boxes are hit-tested by rect: elementsFromPoint skips pointer-events:none
    const live = window.getSelection();
    if (live && !live.isCollapsed && live.toString().trim()) return;
    let hit: { dataset: DOMStringMap; line?: DOMRect } | null = t && t.closest ? t.closest<HTMLElement>("[data-mark]") : null;
    const slide = !hit && t && t.closest ? t.closest(".slide") : null;
    if (slide) {
      for (const b of slide.querySelectorAll<HTMLElement>(".mkbox")) {
        const r = b.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          hit = { dataset: { mark: b.dataset.mark || b.dataset.markPart }, line: r };
          break;
        }
      }
    }
    if (hit && hit.dataset.mark) {
      const mid = hit.dataset.mark;
      const m = markNow(mid);
      // a said note on prose opens from its words to be read, in the fold
      if (!slide && m && m.note) return;
      if (m && m.note) { setOpenMark((cur) => (cur && cur.id === mid ? cur : { id: mid, draft: m.note || "" })); return; }
      if (openMarkRef.current?.id === mid) return;
      tapMark(mid);
      return;
    }
    if (t && t.closest && t.closest(".fold, .ftick")) return;
    setOpenMark(null);
  }

  function onReaderUp() {
    const st = reader.live();
    if (st.onHome || !st.src || st.treeOpen) { pdfSelRef.current = null; setConfirm(null); return; }
    const sel = st.src.kind === "pdf" ? pdfSelection(reader.pageIndex) : proseSelection(proseRef.current, docRef.current.maps, docRef.current.text);
    pdfSelRef.current = st.src.kind === "pdf" ? sel as PdfRange | null : null;
    if (!sel) { setConfirm(null); return; }
    const live = window.getSelection();
    if (!live || !live.rangeCount) { setConfirm(null); return; }
    const r = live.getRangeAt(0).getBoundingClientRect();
    if (!r || (!r.width && !r.height)) { setConfirm(null); return; }
    offerConfirm(r.left, r.width, r.bottom);
  }
  // placed in unzoomed coordinates, never below the reader: a drag past the edge may have scrolled the end out of view
  function offerConfirm(left: number, width: number, bottom: number) {
    if (!TOUCH) { actOnPick(); return; }
    if (!actNow() || !pageRef.current) { setConfirm(null); return; }
    const z = zoomOf(pageRef.current) || 1, R = pageRef.current.getBoundingClientRect();
    setConfirm({ x: (left + width / 2) / z, y: Math.min(Math.max(bottom, R.top), R.bottom - 44) / z });
  }

  // the release can land anywhere, so the reader notes the press and the document hears the release
  const pressedInReader = useRef(false);
  const readerUpRef = useRef(onReaderUp);
  readerUpRef.current = onReaderUp;
  useEffect(() => {
    const up = () => {
      if (!pressedInReader.current) return;
      pressedInReader.current = false;
      readerUpRef.current();
    };
    document.addEventListener("mouseup", up);
    return () => document.removeEventListener("mouseup", up);
  }, []);

  // a page nearby drawing nudges the scroll (NUDGE_PX); that must not close the confirm
  useEffect(() => {
    if (!confirm) return;
    const sc = pageRef.current;
    const off = () => setConfirm(null);
    const onDown = (e: Event) => { const t = e.target as Element | null; if (!(t && t.closest && t.closest(".pickconfirm"))) off(); };
    const from = sc ? sc.scrollTop : 0;
    const onScroll = () => { if (sc && Math.abs(sc.scrollTop - from) >= NUDGE_PX) off(); };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", off, true);
    if (sc) sc.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", off);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", off, true);
      if (sc) sc.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", off);
    };
  }, [confirm, pairIdx]);

  // touch has no mouseup: follow selectionchange, debounced while the handles move
  useEffect(() => {
    if (!TOUCH) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onSel = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed || !sel.toString().trim()) { setConfirm(null); return; }
        let n: Node | null = sel.anchorNode; if (n && n.nodeType === 3) n = n.parentElement;
        if (!n || !pageRef.current || !pageRef.current.contains(n)) return;
        onReaderUp();
      }, 320);
    };
    document.addEventListener("selectionchange", onSel);
    return () => { clearTimeout(t); document.removeEventListener("selectionchange", onSel); };
  }, [loading]);

  const onReaderDown = () => { pressedInReader.current = true; actedOnPick.current = false; };

  function offerLive(sel: LiveSelection | null, at: { left: number; top: number; width: number; height?: number } | null) {
    liveSelRef.current = sel;
    if (!sel || !at || !pageRef.current) { setConfirm(null); return; }
    offerConfirm(at.left, at.width, at.top + (at.height ?? 0));
  }

  return {
    confirm, pressConfirm, openMark, setOpenMark, openMarkRef,
    paintPdfMarks, lightPdfMarks,
    stepHistory, askHere, askLive, wordsAt, noteAt,
    onReaderDown, onReaderClick, offerLive, tapMark, saveNote, replyNote, dropMark,
  };
}
