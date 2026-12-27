import { useEffect, useState } from "react";
import type { LakeItem, LakeState } from "../../../shared/types/lake.ts";
import { StrataPath } from "../../data/api.ts";
import { roomKey } from "../../data/entities/lake.ts";
import { CHECK_IN_DAYS, LASTS, ago, dayOf, doneOf, fourthFriday, lightOf, phaseOf, say, shift, since, type Phase } from "./when.ts";

export const LISTS = [["notes", "Notes", "Anything on your mind"], ["gifts", "Gift list", "Add one when someone mentions something"], ["words", "Words", "Lines worth returning to"]] as const;
export const keyFor = (day: string): string => `day-${day}`;

/** Ticks only when the day or its part changes, so an open page turns with the clock and otherwise stays still. */
export function useClock(): { day: string; phase: Phase } {
  const read = () => { const n = new Date(); return { day: dayOf(n), phase: phaseOf(n) }; };
  const [at, set] = useState(read);
  useEffect(() => {
    const look = () => { if (!document.hidden) set((was) => { const n = read(); return n.day === was.day && n.phase === was.phase ? was : n; }); };
    const h = window.setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(h); document.removeEventListener("visibilitychange", look); };
  }, []);
  return at;
}

export interface Seen { light: Map<string, number>; ago: Map<string, number | null> }
export function seenFrom(s: LakeState, day: string): Seen {
  const done = doneOf(s), light = new Map<string, number>(), when = new Map<string, number | null>();
  for (const it of s.items) { const n = since(s, done, it, day); when.set(it.id, n); light.set(it.id, lightOf(it, n)); }
  return { light, ago: when };
}

const SNOOZE = roomKey("later");
export const snoozed = (day: string): boolean => { try { return localStorage.getItem(SNOOZE) === day; } catch { return false; } };
export const snooze = (day: string): void => { try { localStorage.setItem(SNOOZE, day); } catch { /* asked again next time */ } };
export function checkInDue(s: LakeState, seen: Seen, day: string): boolean {
  if (!s.items.some((i) => i.id === "moved") || snoozed(day)) return false;
  const n = seen.ago.get("moved") ?? null;
  return n === null || n >= CHECK_IN_DAYS;
}

/** Week and month goals worth a thought, the ones that have run furthest past their time first. */
export function nudges(s: LakeState, seen: Seen, day: string): { item: LakeItem; why: string }[] {
  const out: { item: LakeItem; why: string; by: number }[] = [];
  const friday = fourthFriday(day), left = Math.round((Date.parse(friday) - Date.parse(day)) / 86_400_000);
  for (const item of s.items) {
    if (item.period === "day" || item.id === "moved") continue;
    const n = seen.ago.get(item.id) ?? null;
    if (item.id === "friends") { if (left <= 10 && (n === null || n > 10)) out.push({ item, why: left === 0 ? "It’s tonight" : `The fourth Friday is ${say(friday, { day: "numeric", month: "long" })}`, by: 3 - left / 10 }); continue; }
    const by = n === null ? .9 - item.ord / 1000 : n / LASTS[item.period];
    if (by < .5) continue;
    out.push({ item, by, why: n === null ? "Not yet on the lake" : `Last time ${ago(n)}` });
  }
  return out.sort((a, b) => b.by - a.by);
}

export const digestUrl = (s: LakeState): string => StrataPath(s.digest ? `/?board=${encodeURIComponent(s.digest.boardId)}&resource=${encodeURIComponent(s.digest.resourceId)}` : "/");
export const cardsUrl = (): string => StrataPath("/?view=review");
export const linkOf = (s: LakeState, id: string): string | null => id === "digest" ? digestUrl(s) : id === "cards" ? cardsUrl() : null;

/** The focus clock is kept on the device, so the next new tab shows it still running. */
const RUN = roomKey("run");
export const running = {
  read: (): number | null => { try { const n = Number(localStorage.getItem(RUN)); return n > 0 && Date.now() - n < 16 * 3_600_000 ? n : null; } catch { return null; } },
  set: (at: number | null): void => { try { if (at === null) localStorage.removeItem(RUN); else localStorage.setItem(RUN, String(at)); } catch { /* this tab still counts */ } },
  watch: (cb: () => void): (() => void) => { const f = (e: StorageEvent) => { if (e.key === RUN) cb(); }; window.addEventListener("storage", f); return () => window.removeEventListener("storage", f); },
};
/** Quarter hours; a clock stopped within three minutes was a slip and counts nothing. */
export const quarter = (ms: number): number => ms < 180_000 ? 0 : Math.max(.25, Math.round(ms / 900_000) / 4);
export const nextDay = (day: string): string => shift(day, 1);
