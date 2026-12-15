import { mutate, type Op } from "../mutate.ts";
import { store as roomStore, useQuery, type Fetcher, type Store } from "../store.ts";
import { fetched } from "../api.ts";

export interface DispatchLink { kind: string; ref: string; title?: string; url?: string }
/** A routine run: when it first showed up, and its Claude session once it said which. */
export interface RunView { at: number; tag: string; sessionUrl: string | null }
export interface DispatchVersion { n: number; resourceId: string; at: number; landed: string; notes: number; ask?: string | null; heard?: string | null; run?: RunView | null }
export interface DispatchPress { kind: string; stage: string; version: number | null; at: number; sessionUrl: string | null }
export interface DispatchThread {
  id: string; title: string; stage: string; area?: string; links: DispatchLink[]; updatedAt: number;
  /** The one group Dispatch shows it under, and up to three tags on its card. */
  topic?: string | null; tags?: string[];
  starredAt?: number | null;
  versions: DispatchVersion[]; press: DispatchPress | null; lands: string | null;
  /** The run holding it, while it is in Implementing. */
  run?: RunView | null;
}
/** Dispatch's groups in the reader's order, by topic name, with a rev for If-Match. */
export interface DispatchOrder { topics: string[]; rev: number }
export interface DispatchPane { rev: number; board: string | null; threads: DispatchThread[]; order?: DispatchOrder }

export const DISPATCH_KEY = "dispatch";
export const dispatchRead: Fetcher<DispatchPane> = () => fetched<DispatchPane>("/api/dashboard/dispatch", (v) => v.rev);
export const useDispatch = (): DispatchPane | undefined => useQuery<DispatchPane>(DISPATCH_KEY, dispatchRead, { tags: [DISPATCH_KEY] });


export interface DashLink { kind: string; ref: string; title?: string; url?: string }
export interface DashFrom { source: string; url?: string; quote?: string }
export interface DashTask {
  id: string; title: string; body: string; stage: string;
  links: DashLink[]; createdFrom: DashFrom | null; createdAt: number; updatedAt: number; clearedAt: number | null;
  area: string; topic?: string | null; tags?: string[]; dispatched: boolean;
  updates: { id: string; at: number; text: string; from: DashFrom | null; links: DashLink[] }[];
}
export interface DashBoard { rev: number; tasks: DashTask[]; archived: number; links: { label: string; url: string }[] }
export interface RoutineView { connected: boolean; url: string | null; ranAt: number | null; sessionUrl: string | null; error: string | null }

/** The page mints a new thread's id, so a resent create is a no-op. */
export const newThreadId = (): string => "t_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
export const DASH_KEY = "dashboard";
export const ARCHIVE_KEY = "dashboard-archive";
export const ROUTINE_KEY = "dashboard-routine";
const boardRead: Fetcher<DashBoard> = () => fetched<DashBoard>("/api/dashboard", (v) => v.rev);
/** An archived thread, with how many pages Claude posted and the last one's resource. */
export interface ArchivedTask extends DashTask { pages: number; lastPage: string | null; lastRun?: RunView | null }
const archiveRead: Fetcher<{ tasks: ArchivedTask[] }> = () => fetched<{ tasks: ArchivedTask[] }>("/api/dashboard/archive");
const routineRead: Fetcher<RoutineView> = () => fetched<RoutineView>("/api/dashboard/routine");
export const useDashBoard = (): DashBoard | undefined => useQuery<DashBoard>(DASH_KEY, boardRead, { tags: [DASH_KEY] });
export const useArchive = (on: boolean): ArchivedTask[] | null => {
  const v = useQuery<{ tasks: ArchivedTask[] }>(on ? ARCHIVE_KEY : "dashboard-archive-off", on ? archiveRead : async () => ({ value: { tasks: [] }, rev: 0, epoch: "", origin: "wire", stamp: 0 }), { tags: [ARCHIVE_KEY] });
  return on ? v?.tasks ?? null : null;
};
/** One thread's history: presses, the runs that took it, pages and lines from Claude, oldest first. Loaded only when it is opened. */
export interface HistoryEvent { at: number; kind: "press" | "take" | "page" | "said" | "note"; who: "you" | "claude"; run: RunView | null; text: string; version?: number }
export interface ThreadHistory { id: string; title: string; events: HistoryEvent[] }
export const useHistory = (id: string): ThreadHistory | undefined =>
  useQuery<ThreadHistory>(`dashboard-history:${id}`, () => fetched<ThreadHistory>(`/api/dashboard/tasks/${encodeURIComponent(id)}/history`), { tags: [DISPATCH_KEY, ARCHIVE_KEY] });
export const useRoutine = (): RoutineView | undefined => useQuery<RoutineView>(ROUTINE_KEY, routineRead, { tags: [ROUTINE_KEY] });

/** A write's answer carries the board and the pane as they now are, each under the dashboard's own revision. */
export interface DashAnswer { board?: DashBoard; pane?: DispatchPane }
export function takeState(res: DashAnswer | null | undefined, meta: { epoch: string; rev: number }, s: Store = roomStore): void {
  s.batch(() => {
    if (res?.board) s.apply(DASH_KEY, res.board.rev, res.board, "wire", { epoch: meta.epoch, stamp: meta.rev });
    if (res?.pane) s.apply(DISPATCH_KEY, res.pane.rev, res.pane, "wire", { epoch: meta.epoch, stamp: meta.rev });
  });
}

const onTasks = (id: string, fn: (t: DashTask) => DashTask | null) => (v: DashBoard | undefined) => v && {
  ...v, tasks: v.tasks.flatMap((t) => { if (t.id !== id) return [t]; const n = fn(t); return n ? [n] : []; }),
};
const lane = (id: string) => `dash:${id}`;

export const dashOps = {
  create(task: { id: string; title: string; area: string; body?: string; stage?: string; links?: DashLink[] }, now = Date.now(), s: Store = roomStore): Op<DashAnswer> {
    const t: DashTask = { id: task.id, title: task.title, body: task.body ?? "", stage: task.stage ?? "todo", links: task.links ?? [],
      createdFrom: { source: "You" }, createdAt: now, updatedAt: now, clearedAt: null, area: task.area, dispatched: false, updates: [] };
    return { label: "add that thread", lanes: [lane(task.id)], method: "POST", path: "/api/dashboard/tasks", body: { ...task, stage: t.stage },
      optimistic: [{ key: DASH_KEY, apply: (v: DashBoard | undefined) => v && { ...v, tasks: [...v.tasks.filter((x) => x.id !== t.id), t] } }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** Any change to a thread's fields; `local` is how it looks until the server answers. Done and dropped leave the board. */
  patch(id: string, body: Record<string, unknown>, local: (t: DashTask) => DashTask | null, s: Store = roomStore): Op<DashAnswer> {
    return { label: "save that thread", lanes: [lane(id)], method: "PATCH", path: `/api/dashboard/tasks/${id}`, body,
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, local) }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** Dropped from Decide, Review or Thinking, or archived from Finish: off the board and out of Dispatch at once, into the archive. */
  end(id: string, stage: "dropped" | "done" = "dropped", s: Store = roomStore): Op<DashAnswer> {
    return { label: stage === "done" ? "archive that thread" : "drop that thread", lanes: [lane(id)], method: "PATCH", path: `/api/dashboard/tasks/${id}`, body: { stage, cleared: true },
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, () => null) },
        { key: DISPATCH_KEY, apply: (v: DispatchPane | undefined) => v && { ...v, threads: v.threads.filter((t) => t.id !== id) } }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** Later or To thinking from Decide, Review or Finish: out of Dispatch at once, back on the board with its pages kept. */
  aside(id: string, stage: "todo" | "thinking", now: () => number = Date.now, s: Store = roomStore): Op<DashAnswer> {
    return { label: "move that thread", lanes: [lane(id)], method: "PATCH", path: `/api/dashboard/tasks/${id}`, body: { stage },
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, (t) => ({ ...t, stage, updatedAt: now() })) },
        { key: DISPATCH_KEY, apply: (v: DispatchPane | undefined) => v && { ...v, threads: v.threads.map((t) => (t.id === id ? { ...t, stage } : t)) } }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** The doc's title and notes as typed: only the newest unsent text goes. */
  text(id: string, field: "title" | "body", value: string, s: Store = roomStore): Op<DashAnswer> {
    return { label: "save those notes", lanes: [lane(id)], coalesce: `dash:${id}:${field}`, method: "PATCH", path: `/api/dashboard/tasks/${id}`, body: { [field]: value },
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, (t) => ({ ...t, [field]: value })) }],
      confirm: (res, meta) => takeState(res, meta, s), flush: true };
  },
  /** Moves a thread to another Dispatch group; empty is Unsorted. The card moves at once. */
  topic(id: string, topic: string, s: Store = roomStore): Op<DashAnswer> {
    const v = topic.replace(/\s+/g, " ").trim() || null;
    return { label: "move that thread", lanes: [lane(id)], method: "PATCH", path: `/api/dashboard/tasks/${id}`, body: { topic: v },
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, (t) => ({ ...t, topic: v })) },
        { key: DISPATCH_KEY, apply: (p: DispatchPane | undefined) => p && { ...p, threads: p.threads.map((t) => (t.id === id ? { ...t, topic: v } : t)) } }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** Starred threads sort first in their Dispatch group. */
  star(id: string, starred: boolean, now: () => number = Date.now, s: Store = roomStore): Op<DashAnswer> {
    return { label: starred ? "star that thread" : "unstar that thread", lanes: [lane(id)], coalesce: `dash:${id}:star`, method: "PATCH", path: `/api/dashboard/tasks/${id}`, body: { starred },
      optimistic: [{ key: DISPATCH_KEY, apply: (v: DispatchPane | undefined) => v && { ...v, threads: v.threads.map((t) => (t.id === id ? { ...t, starredAt: starred ? (t.starredAt ?? now()) : null } : t)) } }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  /** The groups in a new order, top first: the board moves at once. Written whole over the order's rev; a 409 means another tab reordered first, and the newer drag wins. */
  order(topics: string[], s: Store = roomStore): Op<DashAnswer> {
    return { label: "reorder the groups", lanes: ["dash:order"], coalesce: "dash:order", method: "PUT", path: "/api/dashboard/order", body: { topics },
      base: () => s.get<DispatchPane>(DISPATCH_KEY)?.order?.rev ?? 0,
      optimistic: [{ key: DISPATCH_KEY, apply: (v: DispatchPane | undefined) => v && { ...v, order: { topics, rev: v.order?.rev ?? 0 } } }],
      onConflict: (c) => ({ ...dashOps.order(topics, s), base: () => c.rev }),
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  send(id: string, s: Store = roomStore): Op<DashAnswer> {
    return { label: "send that to Dispatch", lanes: [lane(id)], method: "POST", path: `/api/dashboard/tasks/${id}/send`, body: {},
      optimistic: [{ key: DASH_KEY, apply: onTasks(id, (t) => ({ ...t, stage: "implementing", dispatched: true })) }],
      confirm: (res, meta) => takeState(res, meta, s) };
  },
  routine(body: Record<string, unknown>, s: Store = roomStore): Op<RoutineView> {
    return { label: "save the routine", lanes: [ROUTINE_KEY], method: "PUT", path: "/api/dashboard/routine", body,
      confirm: (res) => { s.apply(ROUTINE_KEY, Date.now(), res, "wire", {}); } };
  },
  runRoutine(s: Store = roomStore): Op<RoutineView> {
    return { label: "run the routine", lanes: [ROUTINE_KEY], method: "POST", path: "/api/dashboard/routine/run", body: {},
      confirm: (res) => { s.apply(ROUTINE_KEY, Date.now(), res, "wire", {}); } };
  },
  /** Send, or Reopen in the archive: the card leaves Decide, Review, Finish or the archive at once and waits with Claude, who picks where the next page lands. */
  press(id: string, kind: "send" | "go" | "back" = "send", now: () => number = Date.now, s: Store = roomStore): Op<DashAnswer & { press: unknown }> {
    return {
      label: kind === "go" ? "send Go" : kind === "back" ? "send it back" : "send that to Claude",
      lanes: [`dispatch:${id}`],
      method: "POST",
      path: `/api/dashboard/tasks/${id}/press`,
      body: { kind },
      optimistic: [{ key: DISPATCH_KEY, apply: (v: DispatchPane | undefined) => v && { ...v, threads: v.threads.map((t) => t.id !== id ? t : {
        ...t, stage: "implementing", lands: kind === "go" ? (t.stage === "review" ? "finish" : "review") : t.stage === "review" ? "review" : "decide",
        press: { kind, stage: t.stage, version: t.versions.length ? t.versions[t.versions.length - 1].n : null, at: now(), sessionUrl: t.press?.sessionUrl ?? null } }) } },
        // Reopen in the archive: the card leaves it at once
        { key: ARCHIVE_KEY, apply: (v: { tasks: ArchivedTask[] } | undefined) => v && { ...v, tasks: v.tasks.filter((t) => t.id !== id) } }],
      invalidates: [ARCHIVE_KEY],
      // a replayed answer to a resent press is older than a later press's, and its revision says so
      confirm: (res, meta) => { takeState(res, meta, s); leaveArchive(id, s); },
    };
  },
};

// the layer goes when the press lands, before the archive is read again: the held copy drops the thread too
function leaveArchive(id: string, s: Store): void {
  const held = s.entry<{ tasks: ArchivedTask[] }>(ARCHIVE_KEY);
  if (!held?.held || !held.base?.tasks.some((t) => t.id === id)) return;
  s.apply(ARCHIVE_KEY, held.rev, { ...held.base, tasks: held.base.tasks.filter((t) => t.id !== id) }, held.origin, { epoch: held.epoch, stamp: held.stamp });
}

export const dash = {
  create: (t: Parameters<typeof dashOps.create>[0]) => mutate(dashOps.create(t)),
  patch: (id: string, body: Record<string, unknown>, local: (t: DashTask) => DashTask | null) => mutate(dashOps.patch(id, body, local)),
  text: (id: string, field: "title" | "body", value: string) => mutate(dashOps.text(id, field, value)),
  send: (id: string) => mutate(dashOps.send(id)),
  star: (id: string, starred: boolean) => mutate(dashOps.star(id, starred)),
  topic: (id: string, topic: string) => mutate(dashOps.topic(id, topic)),
  order: (topics: string[]) => mutate(dashOps.order(topics)),
  end: (id: string, stage: "dropped" | "done" = "dropped") => mutate(dashOps.end(id, stage)),
  aside: (id: string, stage: "todo" | "thinking") => mutate(dashOps.aside(id, stage)),
  routine: (body: Record<string, unknown>) => mutate(dashOps.routine(body)),
  runRoutine: () => mutate(dashOps.runRoutine()),
  press: (id: string) => mutate(dashOps.press(id)),
};
