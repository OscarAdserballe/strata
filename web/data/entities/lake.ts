import type { LakeEntry, LakeItem, LakeState, LakeText } from "../../../shared/types/lake.ts";
import { fetched, StrataPath } from "../api.ts";
import { mutate, type Op } from "../mutate.ts";
import { store as roomStore, useEntry, useQuery, type Fetcher, type Store } from "../store.ts";
import { mergePad } from "./pad.ts";

export const LAKE_KEY = "lake";
const lakeRead: Fetcher<LakeState> = () => fetched<LakeState>("/api/lake", undefined, { boot: true });
export const useLake = (): LakeState | undefined => useQuery<LakeState>(LAKE_KEY, lakeRead, { tags: [LAKE_KEY] });
export const useLakeError = (): unknown => { const e = useEntry<LakeState>(LAKE_KEY); return e?.held ? undefined : e?.error; };
/** Asks again: the worker answers with its copy, looks behind it, and says when the live answer differs. */
export const refreshLake = (): void => { void roomStore.refetch(LAKE_KEY); };

/** Other copies of the page hear of a change through the worker; one in the background waits until it is looked at. */
export function watchLake(): void {
  if (!("serviceWorker" in navigator)) return;
  let owed = false;
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent<{ type?: string; path?: string }>) => {
    if (e.data?.type !== "strata:snapshot" || !e.data.path?.endsWith("/api/lake")) return;
    if (document.hidden) owed = true; else roomStore.invalidate([LAKE_KEY]);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (owed) { owed = false; roomStore.invalidate([LAKE_KEY]); } else refreshLake();
  });
}

/** Rooms share one browser's storage, so what the lake keeps on the device is under its own room's path. */
export const roomKey = (name: string): string => `strata.lake:${StrataPath("/")}:${name}`;

/** Keeps mine and adds their lines, but not one I have since written on from. */
export function mergeText(mine: string, theirs: string): string {
  const have = mine.split("\n");
  return mergePad(mine, theirs.split("\n").filter((l) => { const t = l.trimEnd(); return !have.some((h) => h !== t && h.startsWith(t)); }).join("\n"));
}

type Fold = (v: LakeState) => LakeState;
const near = { day: 0, week: 1, month: 2 };
const withItem = (it: LakeItem, gone = false): Fold => (v) => ({ ...v, items: [...v.items.filter((x) => x.id !== it.id), ...(gone ? [] : [it])].sort((a, b) => near[a.period] - near[b.period] || a.ord - b.ord) });
const withEntry = (e: LakeEntry): Fold => (v) => ({ ...v, entries: [e, ...v.entries.filter((x) => x.id !== e.id)].sort((a, b) => (a.day === b.day ? b.at - a.at : a.day < b.day ? 1 : -1)) });
const withText = (key: string, t: LakeText): Fold => (v) => ({ ...v, texts: { ...v.texts, [key]: t } });

/** The answer becomes part of the held state, and the worker's copy is asked for again so the next new tab opens with it. */
function op<Res>(s: Store, o: Pick<Op<Res>, "label" | "lanes" | "method" | "path"> & Partial<Op<Res>>, fold: Fold, took: (res: Res) => Fold): Op<Res> {
  return { ...o, optimistic: [{ key: LAKE_KEY, apply: (v: LakeState | undefined) => v && fold(v) }],
    confirm: (res, meta) => {
      s.patch<LakeState>(LAKE_KEY, meta.rev, took(res), { epoch: meta.epoch, stamp: meta.rev });
      void s.refetch(LAKE_KEY);
    } };
}
const mint = (p: string): string => p + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

export const lakeOps = {
  item(was: LakeItem, change: Partial<LakeItem> & { gone?: boolean }, s: Store = roomStore): Op<LakeItem> {
    const { gone, ...fields } = change, next = { ...was, ...fields };
    return op<LakeItem>(s, { label: "save that goal", lanes: [`lake:item:${was.id}`], method: "PUT", path: `/api/lake/items/${was.id}`, body: change, flush: true }, withItem(next, gone), (r) => withItem(r, gone));
  },
  light(item: string, day: string, text = "", o: { id?: string; holdMs?: number } = {}, s: Store = roomStore): Op<LakeEntry> {
    const e: LakeEntry = { id: o.id ?? mint("l_"), item, day, at: Date.now(), text };
    return op<LakeEntry>(s, { label: "save that", lanes: [`lake:entry:${e.id}`], method: "POST", path: "/api/lake/entries", body: { id: e.id, item, day, text }, flush: true, holdMs: o.holdMs }, withEntry(e), withEntry);
  },
  unlight(id: string, s: Store = roomStore): Op<{ ok: boolean }> {
    const without: Fold = (v) => ({ ...v, entries: v.entries.filter((e) => e.id !== id) });
    return op<{ ok: boolean }>(s, { label: "take that back", lanes: [`lake:entry:${id}`], method: "DELETE", path: `/api/lake/entries/${id}` }, without, () => without);
  },
  hours(day: string, hours: number, s: Store = roomStore): Op<{ day: string; hours: number }> {
    const set: Fold = (v) => ({ ...v, hours: { ...v.hours, [day]: hours } });
    return op<{ day: string; hours: number }>(s, { label: "save those hours", lanes: [`lake:hours:${day}`], coalesce: `lake:hours:${day}`, method: "PUT", path: `/api/lake/hours/${day}`, body: { hours }, flush: true }, set, () => set);
  },
  /** Written whole over the rev it was based on; two tabs at once keep both their lines, as the notepad does. */
  text(key: string, text: string, s: Store = roomStore): Op<LakeText> {
    const revOf = (v: LakeState | undefined) => v?.texts[key]?.rev ?? 0;
    return {
      ...op<LakeText>(s, { label: "save what you wrote", lanes: [`lake:text:${key}`], coalesce: `lake:text:${key}`, method: "PUT", path: `/api/lake/texts/${key}`, body: { text }, flush: true,
        base: () => revOf(s.entry<LakeState>(LAKE_KEY)?.base) },
      (v) => withText(key, { text, rev: revOf(v) })(v), (r) => withText(key, r)),
      onConflict: (c) => {
        const theirs = String((c.value as Partial<LakeText> | null)?.text ?? "");
        return { ...lakeOps.text(key, mergeText(text, theirs), s), base: () => c.rev };
      },
    };
  },
};

// the browser can drop a save sent as the page goes, so the next open sends it again under the same id
interface Left { id: string; item: string; day: string }
const LEFT = roomKey("opened");
const leaving = {
  read: (): Left[] => { try { return JSON.parse(localStorage.getItem(LEFT) ?? "[]") as Left[]; } catch { return []; } },
  keep: (l: Left[]): void => { try { if (l.length) localStorage.setItem(LEFT, JSON.stringify(l.slice(-20))); else localStorage.removeItem(LEFT); } catch { /* storage refused: the held save is all there is */ } },
};
export const resendOpened = (): void => { for (const e of leaving.read()) void lake.opened(e.item, e.day, e.id, 0).catch(() => {}); };

// Words not saved yet, by text; the time tells a tab still being written in from one that closed.
const DRAFT = roomKey("draft:");
interface Kept { text: string; at: number }
const keptAt = (k: string): Kept | null => { try { return JSON.parse(localStorage.getItem(DRAFT + k) ?? "null") as Kept | null; } catch { return null; } };
export const textKept = (k: string) => ({
  get: (): string | null => keptAt(k)?.text ?? null,
  set: (text: string | null): void => { try { if (text === null) localStorage.removeItem(DRAFT + k); else localStorage.setItem(DRAFT + k, JSON.stringify({ text, at: Date.now() } satisfies Kept)); } catch { /* storage refused: the save path still has it */ } },
});
/** Words a closed tab still owed are saved by the next page to open, whichever part of the day it shows. */
export function resendTexts(held: LakeState): void {
  let keys: string[] = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith(DRAFT)).map((k) => k.slice(DRAFT.length)); } catch { return; }
  for (const k of keys) {
    const was = keptAt(k);
    if (!was || Date.now() - was.at < 10_000) continue;
    lake.text(k, mergeText(was.text, held.texts[k]?.text ?? "")).then(() => { if (keptAt(k)?.at === was.at) textKept(k).set(null); }, () => { /* still kept for the next open */ });
  }
}

export const lake = {
  item: (was: LakeItem, change: Partial<LakeItem> & { gone?: boolean }) => mutate(lakeOps.item(was, change)),
  add: (name: string, line: string, period: LakeItem["period"], ord: number) => {
    const it: LakeItem = { id: mint("g_"), name, line, period, shape: "cabin", ord, stage: null };
    return mutate(lakeOps.item(it, { name, line, period, ord }));
  },
  light: (item: string, day: string, text?: string) => mutate(lakeOps.light(item, day, text)),
  /** For a link that leaves the page: held so no "leave site?" is asked, and kept on the device until it is known to be saved. */
  opened: (item: string, day: string, id = mint("l_"), holdMs = 500) => {
    leaving.keep([...leaving.read().filter((e) => e.id !== id), { id, item, day }]);
    return mutate(lakeOps.light(item, day, "", { id, holdMs })).then(() => leaving.keep(leaving.read().filter((e) => e.id !== id)));
  },
  unlight: (id: string) => mutate(lakeOps.unlight(id)),
  hours: (day: string, hours: number) => mutate(lakeOps.hours(day, hours)),
  text: (key: string, text: string) => mutate(lakeOps.text(key, text)),
};
