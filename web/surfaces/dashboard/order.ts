import type { DispatchThread } from "../../data/entities/dashboard.ts";

// a press doesn't change when Claude first wrote, so a sent card greys where it sits and turns plain there again
export const since = (t: DispatchThread): number => t.versions[0]?.at ?? t.press?.at ?? t.updatedAt;

/** Inside a group: starred first, then the threads that have been round the loop most, then the newest. */
export const inGroup = (a: DispatchThread, b: DispatchThread): number =>
  Number(!!b.starredAt) - Number(!!a.starredAt) || b.versions.length - a.versions.length || since(b) - since(a);

export interface Group { key: string; name: string; threads: DispatchThread[]; topic: boolean }
export const UNSORTED = "Unsorted";
export const MAX_ORDER = 200;
export const STARRED = "★ Starred";
export const topicOf = (t: DispatchThread): string => t.topic?.trim() || UNSORTED;
const waited = (t: DispatchThread): number => t.versions[t.versions.length - 1]?.at ?? t.updatedAt;

/** Starred threads in one group on top, then a group per topic: those not yet placed newest page first, then the reader's order, Unsorted last. */
export function grouped(threads: DispatchThread[], order: readonly string[] = []): Group[] {
  const starred: Group = { key: "*starred", name: STARRED, threads: [], topic: false };
  const map = new Map<string, Group & { last: number }>();
  for (const t of [...threads].sort(inGroup)) {
    if (t.starredAt) { starred.threads.push(t); continue; }
    const name = topicOf(t), key = name.toLowerCase();
    const g = map.get(key) ?? { key, name, threads: [], last: 0, topic: name !== UNSORTED };
    g.threads.push(t);
    g.last = Math.max(g.last, waited(t));
    map.set(key, g);
  }
  const at = new Map(order.map((n, i) => [n.toLowerCase(), i]));
  const rank = (g: Group) => (g.name === UNSORTED ? Infinity : at.get(g.key) ?? -1);
  const rest = [...map.values()].sort((a, b) => rank(a) - rank(b) || b.last - a.last).map(({ last: _l, ...g }) => g);
  return starred.threads.length ? [starred, ...rest] : rest;
}

/** The saved order after moving one shown group by `by` places: hidden topics keep their slots, and only the shown ones move. */
export function moved(groups: Group[], key: string, by: number, saved: readonly string[] = []): string[] | null {
  const shown = groups.filter((g) => g.topic);
  const i = shown.findIndex((g) => g.key === key), j = i + by;
  if (i < 0 || j < 0 || j >= shown.length) return null;
  const next = shown.map((g) => g.name);
  const [n] = next.splice(i, 1);
  next.splice(j, 0, n);
  const keys = new Set(shown.map((g) => g.key)), placed = new Set(saved.map((t) => t.toLowerCase()));
  // a shown topic not yet placed sits above the placed ones, so it takes a slot there
  const slots = [...shown.filter((g) => !placed.has(g.key)).map((g) => g.name), ...saved];
  let k = 0;
  const out = slots.map((t) => (keys.has(t.toLowerCase()) ? next[k++] : t));
  // the server keeps at most MAX_ORDER names: the hidden ones lowest down give way first
  for (let x = out.length - 1; out.length > MAX_ORDER && x >= 0; x--) if (!keys.has(out[x].toLowerCase())) out.splice(x, 1);
  return out;
}
