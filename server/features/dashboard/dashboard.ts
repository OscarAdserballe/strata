// The dashboard: threads you move through to-do, thinking and review; new work goes straight to Dispatch.
// Every write here runs inside a caller's commit, so nothing awaits.
import { genId, now, parseJson } from "../../platform/db/sql.ts";
import { dashboardRepo as q, type TaskRow, type UpdateRow } from "./repo.ts";

export class DashError extends Error { httpStatus = 400; }
const fail = (msg: string): never => { throw new DashError(msg); };

export const STAGES = ["todo", "thinking", "decide", "implementing", "review", "finish", "done", "dropped"] as const;
// Dispatch moves a thread into these itself, when it is sent, pressed or posted to.
const DISPATCH_ONLY = ["decide", "implementing", "finish"];
export const OPEN_STAGES = ["todo", "thinking", "review"];
// An older client or agent may still name the backlog, which is now to-do.
const current = (stage: string): string => (stage === "backlog" ? "todo" : stage);
const isEnded = (s: string): boolean => s === "done" || s === "dropped";
// state and pinned_at predate stages; they are written in step so the rows read the same from either side.
const stateOf = (stage: string): string => (isEnded(stage) ? stage : "you");
export const stageOf = (t: TaskRow): string => current(t.stage ?? (isEnded(t.state) ? t.state : "todo"));
export const LINK_KINDS = ["linear", "github", "slack", "notion", "strata", "claude", "web"] as const;
export const AREAS = ["work", "personal"] as const;
const WORK = /slack|linear|github|engineering|1:1|design review|standup|sync\b|meeting|#/i;
/** An item that names no area goes where its source suggests. */
export const guessArea = (source: string | undefined): string => (WORK.test(source ?? "") ? "work" : "personal");
const MAX = { title: 300, body: 20000, context: 400, source: 300, quote: 2000, ref: 200, url: 2000, links: 20, pad: 200000 };

export interface Link { kind: string; ref: string; title?: string; url?: string }
export interface From { source: string; url?: string; quote?: string }
export interface Item { kind: "task"; title: string; body: string; context?: string; area: string; links: Link[]; from: From; topic?: string | null; tags?: string[] }

export const MAX_TOPIC = 40, MAX_TAGS = 3, MAX_TAG = 24;
/** A thread's one Dispatch group; empty or null clears it, to Unsorted. */
export function checkTopic(v: unknown, field = "topic"): string | null {
  if (v === null || v === "") return null;
  if (typeof v !== "string") return fail(`${field} is text.`);
  const s = v.replace(/\s+/g, " ").trim();
  if (s.length > MAX_TOPIC) fail(`${field} is at most ${MAX_TOPIC} characters.`);
  return s || null;
}
/** Up to three short tags, each said once. */
export function checkTags(v: unknown, field = "tags"): string[] {
  if (v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_TAGS) return fail(`${field} is a list of at most ${MAX_TAGS} tags.`);
  const out: string[] = [];
  v.forEach((x, i) => {
    if (typeof x !== "string" || !x.trim() || x.trim().length > MAX_TAG) fail(`${field}[${i}] is a tag of 1–${MAX_TAG} characters.`);
    const t = x.replace(/\s+/g, " ").trim();
    if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  });
  return out;
}

const str = (v: unknown, field: string, max: number, required = false): string | undefined => {
  if (v === undefined || v === null || v === "") return required ? fail(`${field} is required.`) : undefined;
  if (typeof v !== "string") return fail(`${field} is text.`);
  const s = v.trim();
  if (required && !s) fail(`${field} can't be empty.`);
  return s.slice(0, max);
};

// notes saved while being typed: their spaces and newlines are the writer's, not noise to trim
const asTyped = (v: unknown, field: string, max: number): string => (typeof v === "string" ? v.slice(0, max) : fail(`${field} is text.`));

export function checkLinks(raw: unknown, field = "links"): Link[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX.links) return fail(`${field} is a list of at most ${MAX.links} links.`);
  return raw.map((l, i) => {
    const o = (l ?? {}) as Record<string, unknown>;
    const kind = String(o.kind ?? "");
    if (!(LINK_KINDS as readonly string[]).includes(kind)) fail(`${field}[${i}].kind is one of ${LINK_KINDS.join(", ")}.`);
    const url = str(o.url, `${field}[${i}].url`, MAX.url);
    if (url && !/^https?:\/\//.test(url)) fail(`${field}[${i}].url starts with http:// or https://.`);
    return { kind, ref: str(o.ref, `${field}[${i}].ref`, MAX.ref, true)!, ...(o.title ? { title: str(o.title, `${field}[${i}].title`, MAX.title) } : {}), ...(url ? { url } : {}) };
  });
}

function checkFrom(raw: unknown, field: string): From {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || raw === null) fail(`${field} is { source, url?, quote? }.`);
  const url = str(o.url, `${field}.url`, MAX.url);
  return { source: str(o.source, `${field}.source`, MAX.source, true)!, ...(url ? { url } : {}), ...(o.quote ? { quote: str(o.quote, `${field}.quote`, MAX.quote) } : {}) };
}

/** Checks one added task's shape; returns it normalized. */
export function checkItem(raw: unknown, at: string): Item {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail(`${at} is an object.`);
  if (o.kind !== undefined && o.kind !== "task") fail(`${at}.kind is task; subtasks, updates and fragments are no longer taken.`);
  if (o.area !== undefined && o.area !== null && !(AREAS as readonly string[]).includes(String(o.area))) fail(`${at}.area is work or personal.`);
  const from = checkFrom(o.from, `${at}.from`);
  const context = str(o.context, `${at}.context`, MAX.context);
  const title = str(o.title, `${at}.title`, MAX.title, true)!;
  const body = str(o.body, `${at}.body`, MAX.body) ?? context ?? "";
  const topic = o.topic === undefined ? undefined : checkTopic(o.topic, `${at}.topic`);
  const tags = o.tags === undefined ? undefined : checkTags(o.tags, `${at}.tags`);
  return { kind: "task", title, body, ...(context ? { context } : {}), area: o.area ? String(o.area) : guessArea(from.source), links: checkLinks(o.links, `${at}.links`), from,
    ...(topic ? { topic } : {}), ...(tags?.length ? { tags } : {}) };
}

function insertTask(f: { id?: string; title: string; body: string; links: Link[]; from?: From | null; area?: string; stage?: string }): string {
  const id = f.id ?? genId("t_");
  const t = now();
  const stage = f.stage ?? "todo";
  q.insTask.run(id, f.title, f.body, stateOf(stage), null, null, JSON.stringify(f.links), null, f.from ? JSON.stringify(f.from) : null, t, t, f.area ?? guessArea(f.from?.source), stage);
  return id;
}
const checkOpenStage = (v: unknown, fallback: string): string => {
  const stage = v === undefined || v === null ? fallback : current(String(v));
  if (!OPEN_STAGES.includes(stage)) fail(`stage is one of ${OPEN_STAGES.join(", ")}.`);
  return stage;
};

/** A task an agent adds becomes a thread at once, in to-do or thinking; ops.ts sends one meant for Dispatch on from there. */
export function addThread(it: Item, stage: "todo" | "thinking"): string {
  const id = insertTask({ title: it.title, body: it.body, links: it.links, from: it.from, area: it.area, stage });
  if (it.topic || it.tags?.length) patchTask(id, { topic: it.topic ?? null, tags: it.tags ?? [] });
  return id;
}

/** A thread you write yourself, from the page. The page mints the id, so a resent create is a no-op. */
export function createTask(b: Record<string, unknown>): string {
  const id = str(b.id, "id", 60, true)!;
  if (!/^t_[A-Za-z0-9]{4,40}$/.test(id)) fail("id is t_ and 4–40 letters or digits.");
  if (q.task.get(id)) return id;
  if (b.area !== undefined && !(AREAS as readonly string[]).includes(String(b.area))) fail("area is work or personal.");
  return insertTask({ id, title: str(b.title, "title", MAX.title, true)!, body: str(b.body, "body", MAX.body) ?? "", links: checkLinks(b.links), from: { source: "You" }, area: b.area === undefined ? "personal" : String(b.area), stage: checkOpenStage(b.stage, "todo") });
}

const flag = (v: unknown, field: string): boolean => (typeof v === "boolean" ? v : fail(`${field} is true or false.`));

/** Changes a thread's fields; each one is optional, so two edits to different fields never undo each other. */
export function patchTask(id: string, b: Record<string, unknown>): TaskRow {
  const cur = q.task.get(id) ?? fail(`No task ${id}.`);
  let stage = stageOf(cur);
  if (b.stage !== undefined) {
    stage = current(String(b.stage));
    if (!(STAGES as readonly string[]).includes(stage)) fail(`stage is one of ${STAGES.join(", ")}.`);
    if (DISPATCH_ONLY.includes(stage) && stage !== stageOf(cur)) fail(`A thread goes to ${stage} through Dispatch, not by hand.`);
  }
  const t = now();
  // morning_at is no longer read or written; an older client's pick is ignored.
  const morning = null;
  const cleared = b.cleared === undefined ? cur.cleared_at : flag(b.cleared, "cleared") ? (cur.cleared_at ?? t) : null;
  const links = b.links === undefined ? cur.links : JSON.stringify(checkLinks(b.links));
  q.setTask.run(str(b.title, "title", MAX.title) ?? cur.title, b.body === undefined || b.body === null ? cur.body : asTyped(b.body, "body", MAX.body),
    stateOf(stage), cur.waiting_on, cur.parent_id, links, cur.prompt, morning, cleared, t, stage, morning, id);
  // an archived thread leaves Dispatch, so its star goes with it, and a late star doesn't land on it
  const asked = b.starred === undefined ? undefined : flag(b.starred, "starred");
  const starred = cleared !== null ? (cur.starred_at ? false : undefined) : asked;
  if (starred !== undefined) q.setStar.run(starred ? (cur.starred_at ?? t) : null, t, id);
  if (b.area !== undefined) {
    if (!(AREAS as readonly string[]).includes(String(b.area))) fail("area is work or personal.");
    q.setArea.run(String(b.area), t, id);
  }
  if (b.topic !== undefined) q.setTopic.run(checkTopic(b.topic), t, id);
  if (b.tags !== undefined) { const tags = checkTags(b.tags); q.setTags.run(tags.length ? JSON.stringify(tags) : null, t, id); }
  return q.task.get(id)!;
}

// ---------- reading ----------

export interface TaskView {
  id: string; title: string; body: string; stage: string;
  links: Link[]; createdFrom: From | null; createdAt: number; updatedAt: number; clearedAt: number | null; area: string;
  topic: string | null; tags: string[];
  dispatched: boolean;
  updates: { id: string; at: number; text: string; from: From | null; links: Link[] }[];
}
const updateView = (u: UpdateRow) => ({ id: u.id, at: u.at, text: u.text, from: parseJson<From | null>(u.from_json, null), links: parseJson<Link[]>(u.links, []) });
/** The notepad: what you jot between runs, whatever screen you are on. */
export function padOf(): { text: string; rev: number } {
  const p = q.pad.get();
  return { text: p?.text ?? "", rev: p?.rev ?? 0 };
}
export function writePad(text: unknown): { text: string; rev: number } {
  if (typeof text !== "string") return fail("text is text.");
  // refused rather than cut: a cut pad would lose its tail without saying so
  if (text.length > MAX.pad) fail(`text is at most ${MAX.pad} characters.`);
  q.putPad.run(text, now());
  return padOf();
}

/** Dispatch's groups in the reader's order, by topic name; a topic not in it sorts above the ordered ones. */
export function orderOf(): { topics: string[]; rev: number } {
  const o = q.order.get();
  return { topics: parseJson<string[]>(o?.topics ?? null, []), rev: o?.rev ?? 0 };
}
export const MAX_ORDER = 200;
export function checkOrder(v: unknown, field = "topics"): string[] {
  if (!Array.isArray(v) || v.length > MAX_ORDER) return fail(`${field} is a list of at most ${MAX_ORDER} topic names.`);
  const out: string[] = [];
  v.forEach((x, i) => {
    const t = checkTopic(x, `${field}[${i}]`) ?? fail(`${field}[${i}] is a topic name.`);
    if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  });
  return out;
}
export function writeOrder(topics: unknown): { topics: string[]; rev: number } {
  q.putOrder.run(JSON.stringify(checkOrder(topics)), now());
  return orderOf();
}

export function taskView(t: TaskRow, ups: UpdateRow[], dispatched = false): TaskView {
  return { id: t.id, title: t.title, body: t.body, stage: stageOf(t),
    links: parseJson<Link[]>(t.links, []), createdFrom: parseJson<From | null>(t.created_from, null),
    createdAt: t.created_at, updatedAt: t.updated_at, clearedAt: t.cleared_at, area: t.area ?? "personal",
    topic: t.topic ?? null, tags: parseJson<string[]>(t.tags ?? null, []), dispatched, updates: ups.map(updateView) };
}
// A thread's updates: notes older agents sent, and a line for each thing an agent did to it through dashboard_apply.
function withUpdates(rows: TaskRow[]): TaskView[] {
  const byTask = new Map<string, UpdateRow[]>();
  for (const u of q.updates.all()) { const list = byTask.get(u.task_id) ?? []; list.push(u); byTask.set(u.task_id, list); }
  const sent = new Set(q.dispatched.all().map((r) => r.task_id));
  return rows.map((t) => taskView(t, byTask.get(t.id) ?? [], sent.has(t.id)));
}

// STRATA_DASHBOARD_LINKS="Tracker=https://…,Chat=https://…" names the tools you work in, for the page to link.
export const DASHBOARD_LINKS: { label: string; url: string }[] = (process.env.STRATA_DASHBOARD_LINKS ?? "").split(",")
  .map((s) => s.trim()).filter(Boolean)
  .map((s) => { const i = s.indexOf("="); return { label: s.slice(0, i).trim(), url: s.slice(i + 1).trim() }; })
  .filter((l) => l.label && /^https?:\/\//.test(l.url));

/** The board: every thread not cleared, and how many are in the archive. */
export function snapshot(): { rev: number; tasks: TaskView[]; archived: number; links: { label: string; url: string }[] } {
  const all = q.allTasks.all();
  const live = all.filter((t) => t.cleared_at === null);
  return { rev: q.dashRev.get()!.rev, tasks: withUpdates(live), archived: all.length - live.length, links: DASHBOARD_LINKS };
}

export interface Handled { outcome: string; at: number; title: string; source: string; link: Link | null }
const firstLink = (links: unknown, from: From | null | undefined): Link | null =>
  (Array.isArray(links) && links.length ? (links[0] as Link) : null) ?? (from?.url ? { kind: "web", ref: from.source, url: from.url } : null);

/** What the reader dealt with since a time: threads done or dropped (and items the old inbox dropped), so the routine doesn't add them again. */
export function handledSince(at: number): Handled[] {
  const items = q.inboxDroppedSince.all(at).map((r): Handled => {
    const it = parseJson<{ title?: string; text?: string; links?: unknown; from?: From }>(r.item, {});
    return { outcome: "dropped", at: r.handled_at!, title: String(it.title ?? it.text ?? ""), source: it.from?.source ?? "?", link: firstLink(it.links, it.from) };
  });
  const threads = q.allTasks.all().filter((t) => isEnded(stageOf(t)) && t.updated_at >= at).map((t): Handled => {
    const from = parseJson<From | null>(t.created_from, null);
    return { outcome: stageOf(t), at: t.updated_at, title: t.title, source: from?.source ?? "You", link: firstLink(parseJson<Link[]>(t.links, []), from) };
  });
  return [...items, ...threads].sort((x, y) => x.at - y.at);
}

export type ArchivedView = TaskView & { pages: number; lastPage: string | null };
/** The archive: threads you cleared off the board, newest first, each with how many pages it got and the last one's resource. */
export function archive(): { tasks: ArchivedView[] } {
  const last = new Map<string, { n: number; resource: string }>();
  for (const v of q.versions.all()) last.set(v.task_id, { n: v.n, resource: v.resource_id });
  return { tasks: withUpdates(q.cleared.all()).map((t) => ({ ...t, pages: last.get(t.id)?.n ?? 0, lastPage: last.get(t.id)?.resource ?? null })) };
}
