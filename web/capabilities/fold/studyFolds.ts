// The parts of a fold host every source shares, whether it fills the reader or stands beside another: its
// conversations at words, and the card being written under them.
import { store as roomStore } from "../../data/store.ts";
import { asksKey } from "../../data/entities/boards.ts";
import type { ThreadEntity } from "../../data/entities/threads.ts";
import type { Ask } from "../../../shared/types/index.ts";
import type { Here } from "../../shell/here.ts";
import { loadThread, onTurn, sendTurn, storeKeyOf, turnOf } from "../ask/useThread.ts";
import { composerNow, setComposer } from "../card/composing.ts";
import { formatFold, saveComposed } from "../card/doors.ts";
import { asking } from "./asking.ts";
import type { FoldHost } from "./folds.ts";

const sourceThread = (board: string, source: string): string => `board:${board}/source:${source}`;

export interface StudyAt { bid: string | null; src: { id: string; kind: string } | null }

/** A card's answer as text, for a live page whose sheets can't take the reader's face. */
export const answerText = (c: { type?: unknown } & Record<string, unknown>): string =>
  String((c.type === "flashcard" ? c.back : c.type === "trick" ? [c.title, c.trick, c.solution].filter(Boolean).join("\n\n") : c.type === "mcq" ? c.explanation : "") || "");

/** Conversations at words on the open source: its thread's turns that name them, and the one being started. */
export function askFolds(at: () => StudyAt, here: () => Here, blockAt: (offset: number) => number | null = () => null): Pick<FoldHost, "asks" | "ask"> {
  return {
    asks: () => {
      const { bid, src: s } = at();
      if (!s || !bid) return [];
      const key = sourceThread(bid, s.id);
      const msgs = roomStore.get<ThreadEntity>(storeKeyOf(key))?.messages ?? [];
      const turn = turnOf(key);
      const held: Ask[] = (roomStore.get<Ask[]>(asksKey(bid)) ?? []).filter((a) => a.resourceId === s.id);
      const fresh = asking.now();
      const places = [...held.map((a) => ({ ...a, box: a.box ?? null, block: blockAt(a.start) })),
        ...(fresh && fresh.resourceId === s.id && !held.some((a) => a.id === fresh.id) ? [{ ...fresh, block: fresh.block ?? blockAt(fresh.start) }] : [])];
      return places.map((a) => {
        const turns = msgs.filter((m) => m.ask === a.id && m.text).map((m) => ({ who: m.role === "user" ? "you" as const : "claude" as const, text: m.text }));
        const mine = turn.ask === a.id;
        return { id: a.id, quote: a.quote, start: a.start, end: a.end, page: a.page, rects: a.rects, box: a.box ?? null, block: a.block,
          turns, writing: mine && turn.sending ? turn.reply : null, error: mine ? turn.error : "", again: mine && !turn.sending && turn.error ? turn.text : "",
          rich: s.kind !== "html" };
      }).filter((a) => a.turns.length || a.writing !== null || a.error || (fresh && a.id === fresh.id));
    },
    ask: (id, text) => {
      const { bid, src: s } = at();
      if (!s || !bid) return;
      const fresh = asking.now();
      const held = (roomStore.get<Ask[]>(asksKey(bid)) ?? []).find((a) => a.id === id);
      const words = held ?? (fresh && fresh.id === id ? fresh : null);
      if (!words) return;
      void sendTurn(sourceThread(bid, s.id), text, here(),
        { id, start: words.start, end: words.end, quote: words.quote, page: words.page, rects: words.rects, box: words.box ?? null });
    },
  };
}

/** The card being written under words of the open source. */
export function draftFolds(rid: () => string | null | undefined): Pick<FoldHost, "draft" | "format" | "keep" | "discard"> {
  return {
    draft: () => { const c = composerNow(), f = c?.fold; return f && f.resourceId === rid() ? { ...f, tidy: c.tidy } : null; },
    format: (front, back) => { void formatFold(front, back); },
    // the save path toasts a refusal and keeps the draft, so what was written isn't lost
    keep: (front, back) => { const c = composerNow(); if (c?.fold) saveComposed({ front, back, source: c.source }).catch(() => {}); },
    discard: () => { if (composerNow()?.fold) setComposer(null); },
  };
}

/** Reads a source's conversations and repaints, a frame at a time, as they change and answers stream in. */
export function followAsks(board: string, rid: string, paint: () => void): () => void {
  const key = sourceThread(board, rid);
  void loadThread(key).catch(() => {});
  let frame = 0;
  const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); };
  const offs = [roomStore.subscribe(storeKeyOf(key), soon), roomStore.subscribe(asksKey(board), soon), onTurn(key, soon), asking.subscribe(soon)];
  return () => { cancelAnimationFrame(frame); offs.forEach((off) => off()); };
}
