import type { LakeEntry, LakeItem, LakeState } from "../../../shared/types/lake.ts";

/** Before four in the morning it is still last night. */
export const TURN = 4;
export type Phase = "am" | "pm" | "eve";
const pad = (n: number) => String(n).padStart(2, "0");
export const dateOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOf = (now: Date): string => { const d = new Date(now); d.setHours(d.getHours() - TURN); return dateOf(d); };
/** Noon, so a clock change never moves the date. */
export const noon = (day: string): Date => new Date(`${day}T12:00:00`);
export const shift = (day: string, n: number): string => { const d = noon(day); d.setDate(d.getDate() + n); return dateOf(d); };
export const daysBetween = (from: string, to: string): number => Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000);
export function phaseOf(now: Date): Phase { const h = now.getHours(); return h >= TURN && h < 12 ? "am" : h >= 12 && h < 18 ? "pm" : "eve"; }
export const startOf = (day: string): number => { const d = noon(day); d.setHours(TURN, 0, 0, 0); return d.getTime(); };

export const LASTS = { day: 1, week: 7, month: 30 } as const;
/** Everything done, by goal, newest first: what the reader lit, and what Strata knows without being told. */
export type Done = Map<string, LakeEntry[]>;
export function doneOf(s: LakeState): Done {
  const by: Done = new Map();
  for (const e of s.entries) { const l = by.get(e.item); if (l) l.push(e); else by.set(e.item, [e]); }
  return by;
}
const reviewedOn = (s: LakeState, day: string): boolean => {
  const from = startOf(day), to = startOf(shift(day, 1));
  return s.reviewed.some((h) => { const at = h * 3_600_000; return at + 3_599_999 >= from && at < to; });
};
/** Days since a goal was last done, as seen from `day`; null when the lake doesn't remember one. */
export function since(s: LakeState, done: Done, it: LakeItem, day: string): number | null {
  if (it.id === "deep" && (s.hours[day] ?? 0) > 0) return 0;
  if (it.id === "cards" && reviewedOn(s, day)) return 0;
  const last = done.get(it.id)?.find((e) => e.day <= day);
  return last ? daysBetween(last.day, day) : null;
}
/** How lit a window is: a day's goes out in the morning, a week's and a month's dim as they run out. */
export function lightOf(it: LakeItem, ago: number | null): number {
  if (ago === null) return 0;
  return it.period === "day" ? (ago === 0 ? 1 : 0) : Math.max(0, 1 - ago / LASTS[it.period]);
}
export const CHECK_IN_DAYS = 3;

export function fourthFriday(day: string): string {
  const d = noon(day);
  for (let m = 0; ; m++) {
    const first = new Date(d.getFullYear(), d.getMonth() + m, 1, 12);
    const f = dateOf(new Date(first.getFullYear(), first.getMonth(), 1 + ((5 - first.getDay() + 7) % 7) + 21, 12));
    if (f >= day) return f;
  }
}
export const ago = (n: number): string => n === 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? `${n} days ago` : `${Math.round(n / 7)} weeks ago`;
export const say = (day: string, o: Intl.DateTimeFormatOptions): string => noon(day).toLocaleDateString("en-GB", o);

/** The first line stands large. A long opening line is cut after its first sentence. */
export function parts(text: string): { head: string; rest: string[] } | null {
  const t = text.trim();
  if (!t) return null;
  const i = t.indexOf("\n");
  let head = (i < 0 ? t : t.slice(0, i)).trim(), rest = i < 0 ? "" : t.slice(i + 1);
  if (head.length > 90) {
    const m = /^.{8,90}?[.!?](?=\s)/.exec(head)?.[0];
    if (m) { rest = `${head.slice(m.length).trim()}\n${rest}`; head = m; }
  }
  return { head, rest: rest.split(/\n+/).map((p) => p.trim()).filter(Boolean) };
}
