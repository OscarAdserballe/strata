import { genId, now } from "../../platform/db/sql.ts";
import { LAKE_DAYS, LAKE_LISTS, LAKE_PERIODS, LAKE_SHAPES, type LakeEntry, type LakeItem, type LakeState, type LakeText } from "../../../shared/types/lake.ts";
import { DashError } from "../dashboard/dashboard.ts";
import { lakeRepo as q, type ItemRow } from "./repo.ts";
import { STARTER } from "./starter.ts";

const fail = (msg: string): never => { throw new DashError(msg); };
const MAX = { name: 60, line: 120, entry: 4000, text: 40_000, items: 60 };
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const dayBefore = (n: number): string => new Date(now() - n * 86_400_000).toISOString().slice(0, 10);
const itemOf = (r: ItemRow): LakeItem => ({ id: r.id, name: r.name, line: r.line, period: r.period as LakeItem["period"], shape: r.shape as LakeItem["shape"], ord: r.ord, stage: r.stage });
const near = { day: 0, week: 1, month: 2 };

function rows(): Map<string, ItemRow> {
  const all = new Map<string, ItemRow>(STARTER.map((s) => [s.id, { ...s, gone: 0 }]));
  for (const r of q.items.all()) all.set(r.id, r);
  return all;
}
export const items = (): LakeItem[] => [...rows().values()].filter((r) => !r.gone).map(itemOf).sort((a, b) => near[a.period] - near[b.period] || a.ord - b.ord);

export function lakeOf(): LakeState {
  // a day wider than the page shows, because the reader's day can trail or lead the server's
  const since = dayBefore(LAKE_DAYS + 1);
  const texts: Record<string, LakeText> = {};
  for (const t of q.days.all(`day-${since}`)) texts[t.key] = { text: t.text, rev: t.rev };
  for (const k of LAKE_LISTS) texts[k] = textOf(k);
  return {
    items: items(),
    entries: q.entries.all(since),
    hours: Object.fromEntries(q.hours.all(since).map((h) => [h.day, h.hours])),
    texts,
    digest: q.digest.get() ?? null,
    reviewed: q.reviewed.all(Math.floor(Date.parse(since) / 3_600_000)).map((r) => r.hour),
  };
}

const line = (v: unknown, max: number, name: string): string => {
  if (typeof v !== "string") return fail(`${name} is text.`);
  const s = v.replace(/\s+/g, " ").trim();
  return s.length > max ? fail(`${name} is at most ${max} characters.`) : s;
};
const oneOf = <T extends string>(v: unknown, of: readonly T[], name: string): T => (of as readonly unknown[]).includes(v) ? v as T : fail(`${name} is one of ${of.join(", ")}.`);
export const checkDay = (v: unknown): string => typeof v === "string" && DAY.test(v) ? v : fail("day is a date, YYYY-MM-DD.");

/** Adds a goal, or changes the fields named of one that is there; `gone` takes it off the lake and back. */
export function putItem(id: string, b: Record<string, unknown>): LakeItem {
  const all = rows(), was = all.get(id);
  if (!was && all.size >= MAX.items) fail(`The lake holds at most ${MAX.items} goals.`);
  if (!was && (b.name === undefined || b.period === undefined)) fail("A new goal needs a name and a period.");
  const name = b.name === undefined ? was!.name : line(b.name, MAX.name, "name");
  if (!name) fail("A goal needs a name.");
  const period = b.period === undefined ? was!.period : oneOf(b.period, LAKE_PERIODS, "period");
  const next: ItemRow = {
    id, name, period,
    line: b.line === undefined ? was?.line ?? "" : line(b.line, MAX.line, "line"),
    shape: b.shape === undefined ? was?.shape ?? "cabin" : oneOf(b.shape, LAKE_SHAPES, "shape"),
    ord: b.ord === undefined ? was?.ord ?? Math.max(0, ...[...all.values()].filter((r) => r.period === period).map((r) => r.ord)) + 10
      : typeof b.ord === "number" && Number.isFinite(b.ord) ? b.ord : fail("ord is a number."),
    stage: b.stage === undefined ? was?.stage ?? null : b.stage === null ? null : line(b.stage, 40, "stage") || null,
    gone: b.gone === undefined ? was?.gone ?? 0 : b.gone === true ? 1 : b.gone === false ? 0 : fail("gone is true or false."),
  };
  q.putItem.run(next.id, next.name, next.line, next.period, next.shape, next.ord, next.stage, next.gone, now());
  return itemOf(next);
}

/** One time a goal was done; a resent id adds nothing. */
export function addEntry(b: { id?: unknown; item?: unknown; day?: unknown; text?: unknown; at?: unknown }): LakeEntry {
  const id = b.id === undefined ? genId("l_") : typeof b.id === "string" && /^l_[a-z0-9]{8,32}$/.test(b.id) ? b.id : fail("id is l_ and 8 to 32 letters or digits.");
  const item = String(b.item ?? "");
  if (!rows().has(item)) fail(`No goal ${item}.`);
  const day = checkDay(b.day);
  const text = b.text === undefined ? "" : typeof b.text === "string" ? b.text.trim() : fail("text is text.");
  if (text.length > MAX.entry) fail(`text is at most ${MAX.entry} characters.`);
  q.addEntry.run(id, item, day, now(), text);
  return q.entry.get(id)!;
}
export function dropEntry(id: string): void { q.dropEntry.run(id); }

export function putHours(rawDay: unknown, v: unknown): { day: string; hours: number } {
  const day = checkDay(rawDay);
  const hours = typeof v === "number" && v >= 0 && v <= 24 ? Math.round(v * 100) / 100 : fail("hours is a number from 0 to 24.");
  q.putHours.run(day, hours, now());
  return { day, hours };
}

export function checkKey(key: string): string {
  if ((LAKE_LISTS as readonly string[]).includes(key)) return key;
  return key.startsWith("day-") ? `day-${checkDay(key.slice(4))}` : fail(`A text is one of ${LAKE_LISTS.join(", ")}, or day-YYYY-MM-DD.`);
}
export const textOf = (key: string): LakeText => { const t = q.text.get(key); return { text: t?.text ?? "", rev: t?.rev ?? 0 }; };
export function putText(key: string, text: unknown): LakeText {
  if (typeof text !== "string") return fail("text is text.");
  // refused rather than cut: a cut text would lose its tail without saying so
  if (text.length > MAX.text) fail(`text is at most ${MAX.text} characters.`);
  q.putText.run(key, text, now());
  return textOf(key);
}

/** Whether this room's reader has made the lake theirs: the room's Dashboard link points there once they have. */
export const lakeSet = (): boolean => !!q.anyItem.get();
