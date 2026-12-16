// Dispatch: a thread Claude answers with one HTML page per version, every version kept; the last press says where the next lands.
import { createHash } from "node:crypto";
import { genId, now } from "../../platform/db/sql.ts";
import { MAX_UPLOAD_BYTES } from "../../platform/config.ts";
import { insertBoard } from "../boards/create.ts";
import { agentRepo as a } from "../agent/repo.ts";
import { htmlSource, prepareSource, writeSource, type PreparedSource } from "../sources/ingest.ts";
import { bytesOf } from "../sources/blobs.ts";
import { htmlProblems } from "../sources/check-html.ts";
import { DashError, orderOf, stageOf } from "./dashboard.ts";
import { dashboardRepo as q, type ClaimRow, type PressRow, type RunRow, type TaskRow, type VersionRow } from "./repo.ts";
import type { Link } from "./dashboard.ts";

const fail = (msg: string): never => { throw new DashError(msg); };
export const HANDLE = "dispatch";
export const PRESS_LABEL: Record<string, string> = { send: "Send", go: "Go", back: "Send back" };
/** What a press reads as, to the agent and in the wake: Send on a Finish page, or on an archived thread, reopens it. */
export const pressLabel = (kind: string, stage: string): string => (kind === "send" && REOPENS.includes(stage) ? "Reopen" : PRESS_LABEL[kind] ?? kind);
const SENDABLE = ["todo", "thinking"];
const ON_YOU = ["decide", "review", "finish"];
const ARCHIVED = ["done", "dropped"];
const REOPENS = ["finish", ...ARCHIVED];
export const LANDS = ["decide", "review", "finish"] as const;
export type Lands = (typeof LANDS)[number];

/** Where the next page lands when the post names nowhere: back where it was pressed; a reopened or new thread in Decide. Go is an older client's. */
export function landsIn(p: Pick<PressRow, "kind" | "stage"> | undefined): Lands {
  if (!p) return "decide";
  if (p.kind === "go") return p.stage === "review" ? "finish" : "review";
  return p.stage === "review" ? "review" : "decide";
}

const ended = (stage: string): boolean => stage === "done" || stage === "dropped";
function moveTo(t: TaskRow, stage: string, at: number): void {
  q.setStage.run(stage, ended(stage) ? stage : "you", ended(stage) ? (t.cleared_at ?? at) : null, at, t.id);
}

const thread = (id: string): TaskRow => q.task.get(id) ?? fail(`No thread ${id}.`);

/** To-do or Thinking → Implementing: Claude prepares the next page, after any it already wrote. */
export function sendThread(id: string, sessionUrl: string | null): PressRow {
  const t = thread(id), stage = stageOf(t);
  if (!SENDABLE.includes(stage)) fail(`Only a thread in to-do or thinking is sent; this one is in ${stage}.`);
  return press(t, "send", stage, null, sessionUrl);
}

/** Send on the page in Decide, Review or Finish, or Reopen in the archive: stored as the thread's newest note, and it goes to Claude, who reads the notes and picks what comes next. */
export function pressThread(id: string, kind: unknown, sessionUrl: string | null): PressRow {
  const t = thread(id), stage = checkPress(id, kind);
  const v = q.lastN.get(id)!.n;
  if (!v && !ARCHIVED.includes(stage)) fail("This thread has no page yet.");
  return press(t, kind as string, stage, v || null, sessionUrl);
}

function press(t: TaskRow, kind: string, stage: string, version: number | null, sessionUrl: string | null): PressRow {
  const at = now();
  const row: PressRow = { id: genId("p_"), task_id: t.id, kind, stage, version, at, session_url: sessionUrl };
  q.insPress.run(row.id, row.task_id, row.kind, row.stage, row.version, row.at, row.session_url);
  q.dropClaim.run(t.id);   // a new round: whichever run is woken or looks next takes it
  moveTo(t, "implementing", at);
  return row;
}

/** Checked before anything awaits, so a press that can't happen never wakes the routine. */
export function checkSend(id: string): void { const s = stageOf(thread(id)); if (!SENDABLE.includes(s)) fail(`Only a thread in to-do or thinking is sent; this one is in ${s}.`); }
export function checkPress(id: string, kind: unknown): string {
  if (kind !== "send" && kind !== "go" && kind !== "back") fail("kind is send.");
  const s = stageOf(thread(id));
  if (!ON_YOU.includes(s) && !(ARCHIVED.includes(s) && q.lastPress.get(id))) fail(`Send is for a thread in Decide, Review or Finish, or one archived from Dispatch; this one is in ${s}.`);
  if (kind !== "send" && REOPENS.includes(s)) fail(`A thread in ${s === "finish" ? "Finish" : "the archive"} is reopened with send.`);
  return s;
}

// ---------- claims: one run per thread ----------

/** A run is one MCP session (Mcp-Session-Id); it holds a thread in Implementing for this long after its last open or post. */
export const LEASE_MS = 60 * 60_000;
const mins = (ms: number): string => { const m = Math.max(1, Math.round(ms / 60_000)); return `${m} min`; };
const live = (id: string, at: number): ClaimRow | null => { const c = q.claimOf.get(id); return c && c.until > at ? c : null; };
const theirs = (id: string, run: string | null, at: number): ClaimRow | null => { const c = live(id, at); return c && c.run !== run ? c : null; };
function refuse(c: ClaimRow, at: number): never {
  return fail(`Another run is working on this thread: it took it ${mins(at - c.at)} ago and holds it for ${mins(c.until - at)} more. Leave it to that run and take a thread no run has claimed.`);
}

/** Takes or renews this run's lease on a thread in Implementing; refused while another run holds it. Runs inside the commit. */
export function claim(id: string, run: string | null): "took" | "renewed" | null {
  const t = thread(id), at = now();
  if (stageOf(t) !== "implementing") return null;
  const other = theirs(id, run, at);
  if (other) refuse(other, at);
  if (!run) return null;
  return hold(id, run, at);
}

/** Takes or renews the lease; a take is kept in the thread's history, with why this run has it. */
function hold(id: string, run: string, at: number): "took" | "renewed" {
  const had = q.claimOf.get(id);
  q.putClaim.run(id, run, at + LEASE_MS, at);
  if (had && had.run === run && had.until > at) return "renewed";
  const last = q.lastTakeOf.get(id), press = q.lastPress.get(id);
  if (last?.run === run && (!press || press.at <= last.at)) return "renewed";
  const why = press && (!last || press.at > last.at) ? "pressed" : last && last.run !== run ? "took-over" : "again";
  q.insTake.run(genId("tk_"), id, run, at, why);
  seen(run, null, at);
  return "took";
}

// ---------- runs: who did what ----------

const SESSION = /^https:\/\/[^\s"'<>]{8,300}$/;
/** The Claude session a run says it is: an https link, kept once per run. */
export function checkSession(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  return typeof raw === "string" && SESSION.test(raw.trim()) ? raw.trim() : fail("session is this run's Claude session link, https://….");
}
/** Notes a run, and its session once it names one. Runs inside the commit. */
export function seen(run: string | null, session: string | null, at = now()): void {
  if (run) q.putRun.run(run, session, at, at);
}

/** A run that ends (DELETE /mcp) lets its threads go at once instead of when their leases lapse. */
export const releaseRun = (run: string): number => Number(q.dropRun.run(run).changes);

// ---------- the agent's three calls ----------

export interface Note { id: string; on: string | null; text: string }
export interface Thread { id: string; title: string; text: string; stage: string; page: string | null; notes: Note[] }

/** claimed, on a thread in Implementing a run holds: "you", or how long another run has had it and holds it for. */
export function board(run: string | null = null): { id: string; title: string; stage: string; topic?: string; starred?: true; claimed?: string }[] {
  const order = ["implementing", "decide", "review", "todo", "thinking"], at = now();
  const claims = new Map(q.claims.all().filter((c) => c.until > at).map((c) => [c.task_id, c]));
  return q.tasks.all().map((t) => {
    const stage = stageOf(t), c = stage === "implementing" ? claims.get(t.id) : undefined;
    return { id: t.id, title: t.title, stage, ...(t.topic ? { topic: t.topic } : {}), ...(t.starred_at ? { starred: true as const } : {}), ...(c ? { claimed: c.run === run ? "you" : `another run, for ${mins(at - c.at)}; ${mins(c.until - at)} left` } : {}) };
  })
    .filter((t) => !ended(t.stage))
    .sort((x, y) => order.indexOf(x.stage) - order.indexOf(y.stage));
}

/** The note id an agent sees: the highlight id it already knows from reply_note. */
const noteId = (markId: string): string => `hl_${markId}`;

/** Notes on a version: the reader's notes on its words, then any press made on it, oldest first. */
function notesOf(v: VersionRow | undefined, presses: PressRow[]): Note[] {
  if (!v) return [];
  const words = q.notesOn.all(v.resource_id).map((m) => ({ at: m.created_at, note: { id: noteId(m.id), on: m.quote, text: m.note } }));
  const pressed = presses.filter((p) => p.version === v.n).map((p) => ({ at: p.at, note: { id: p.id, on: null, text: pressLabel(p.kind, p.stage) } }));
  return [...words, ...pressed].sort((x, y) => x.at - y.at).map((x) => x.note);
}

export function open(id: string): Thread {
  const t = q.task.get(id) ?? fail(`No thread ${id}. dashboard_board lists them.`);
  const vs = q.versionsOf.all(id), last = vs[vs.length - 1];
  return { id: t.id, title: t.title, text: t.body, stage: stageOf(t), page: last ? (bytesOf(last.resource_id)?.toString("utf-8") ?? null) : null, notes: notesOf(last, q.pressesOf.all(id)) };
}



/** Checks a post's shape and does the awaiting a page needs; the returned function writes, inside the commit. */
export async function preparePost(id: string, raw: { page?: unknown; replies?: unknown; lands?: unknown; ask?: unknown; heard?: unknown }, run: string | null = null): Promise<() => string> {
  const t = q.task.get(id) ?? fail(`No thread ${id}. dashboard_board lists them.`);
  const other = stageOf(t) === "implementing" ? theirs(id, run, now()) : null;
  if (other) refuse(other, now());
  if (raw.page === undefined && raw.replies === undefined) fail("Post a page, replies, or both.");
  const page = raw.page === undefined ? undefined : typeof raw.page === "string" && raw.page.trim() ? raw.page : fail("page is the HTML of the next version.");
  if (page !== undefined && Buffer.byteLength(page) > MAX_UPLOAD_BYTES) fail("page is too big.");
  if (page !== undefined && stageOf(t) !== "implementing") fail(`This thread is in ${stageOf(t)}, with the reader. Post a page only while it is implementing; replies can go any time.`);
  const problems = page === undefined ? [] : htmlProblems(page, { remoteOnly: true, document: true });
  if (problems.length) fail(`The page wasn't posted: ${problems.join("; ")}. Fix it and post again.`);
  if (raw.lands !== undefined && raw.page === undefined) fail("lands goes with a page.");
  if (raw.lands !== undefined && !(LANDS as readonly unknown[]).includes(raw.lands)) fail(`lands is one of ${LANDS.join(", ")}.`);
  if ((raw.ask !== undefined || raw.heard !== undefined) && raw.page === undefined) fail("ask and heard go with a page.");
  const ask = field(raw.ask, "ask"), heard = field(raw.heard, "heard");
  if ((ask === null) !== (heard === null)) fail("ask and heard go together: the ask as it stands, and how you read it.");
  const replies = checkReplies(id, raw.replies);
  let prepared: PreparedSource | null = null;
  if (page !== undefined) {
    const filename = fileFor(t);
    const html = htmlSource(filename, page)!;
    // always live, even a page with no script or style: the thread is read in the page's own frame
    prepared = await prepareSource({ filename, ...html, kind: "html", tokens: Math.ceil(html.text!.length / 4), study: false });
  }
  return () => {
    const said: string[] = [];
    const at = now();
    if (stageOf(q.task.get(id)!) === "implementing") {
      const other = theirs(id, run, at);
      if (other) refuse(other, at);
      if (run && !prepared) hold(id, run, at);
    }
    for (const [mid, text] of replies) {
      const m = q.noteMark.get(mid)!;
      q.insAgentReply.run(genId("mr-"), m.board_id, mid, m.resource_id, text, at, at);
    }
    if (replies.length) said.push(`${replies.length} ${replies.length === 1 ? "reply" : "replies"} under the reader's notes`);
    if (prepared) {
      const cur = q.task.get(id)!;
      if (stageOf(cur) !== "implementing") fail(`This thread moved to ${stageOf(cur)} while the page was being prepared.`);
      const lands = (raw.lands as Lands | undefined) ?? landsIn(q.lastPress.get(id));
      const n = q.lastN.get(id)!.n + 1;
      const rid = writeSource(dispatchBoard(), prepared);
      if (run && q.lastTakeOf.get(id)?.run !== run) hold(id, run, at);
      q.insVersion.run(id, n, rid, lands, at, ask, heard, run);
      moveTo(cur, lands, at);
      q.dropClaim.run(id);
      said.push(`v${n} posted; the thread is in ${lands === "finish" ? "Finish" : lands === "decide" ? "Decide" : "Review"}`);
    }
    return said.join("; ") + ".";
  };
}

export const ASK_MAX = 600;
function field(raw: unknown, name: string): string | null {
  if (raw === undefined) return null;
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : fail(`${name} is a line or two of text.`);
  if (!s) fail(`${name} is empty.`);
  if (s.length > ASK_MAX) fail(`${name} is at most ${ASK_MAX} characters.`);
  return s;
}

function checkReplies(id: string, raw: unknown): [string, string][] {
  if (raw === undefined) return [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("replies is { noteId: \"text\" }.");
  const mine = new Set(q.versionsOf.all(id).map((v) => v.resource_id));
  return Object.entries(raw as Record<string, unknown>).map(([k, v]) => {
    const mid = k.replace(/^hl_/, "");
    const m = q.noteMark.get(mid);
    if (!m || !mine.has(m.resource_id) || !m.note?.trim()) fail(`${k} is not one of the reader's notes on this thread.`);
    const text = typeof v === "string" ? v.trim().slice(0, 4000) : "";
    if (!text) fail(`The reply to ${k} is empty.`);
    return [mid, text] as [string, string];
  });
}

/** A thread's file keeps one name across versions: its first link's ref, else its title. */
function fileFor(t: TaskRow): string {
  const ref = (JSON.parse(t.links || "[]") as Link[])[0]?.ref ?? "";
  const slug = (ref || t.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "thread";
  return `${slug}.html`;
}

/** The board the pages live on: the one with the dispatch handle, made the first time a page is posted. */
export function dispatchBoard(): string {
  const had = a.boardByHandle.get(HANDLE);
  if (had) return had.id;
  const id = insertBoard("Dispatch", "");
  a.setHandle.run(HANDLE, id);
  return id;
}
export const dispatchBoardId = (): string | null => a.boardByHandle.get(HANDLE)?.id ?? null;

// ---------- the pane ----------

export interface VersionView { n: number; resourceId: string; at: number; landed: string; notes: number; ask: string | null; heard: string | null; run: RunView | null }
export interface PressView { kind: string; stage: string; version: number | null; at: number; sessionUrl: string | null }
/** A run: when it first showed up, and its Claude session once it said which. */
export interface RunView { at: number; tag: string; sessionUrl: string | null }
export interface DispatchThread { id: string; title: string; stage: string; area: string; topic: string | null; tags: string[]; starredAt: number | null; links: Link[]; updatedAt: number; versions: VersionView[]; press: PressView | null; lands: string | null; run: RunView | null }

/** What the left pane shows: threads in Decide, Implementing, Review (those Dispatch sent) and Finish. */
export function pane(): { rev: number; board: string | null; threads: DispatchThread[]; order: { topics: string[]; rev: number } } {
  const counts = new Map(q.noteCounts.all().map((r) => [r.resource_id, r.n]));
  const runs = runsById(), at = now();
  const vs = new Map<string, VersionView[]>();
  for (const v of q.versions.all()) {
    const list = vs.get(v.task_id) ?? [];
    list.push({ n: v.n, resourceId: v.resource_id, at: v.at, landed: v.landed, notes: counts.get(v.resource_id) ?? 0, ask: v.ask, heard: v.heard, run: runView(runs, v.run) });
    vs.set(v.task_id, list);
  }
  const last = new Map<string, PressRow>();
  for (const p of q.presses.all()) last.set(p.task_id, p);
  const held = new Map(q.claims.all().filter((c) => c.until > at).map((c) => [c.task_id, c.run]));
  const threads = q.tasks.all().flatMap((t): DispatchThread[] => {
    const stage = stageOf(t), p = last.get(t.id);
    if (stage !== "decide" && stage !== "implementing" && stage !== "finish" && !(stage === "review" && p)) return [];
    return [{ id: t.id, title: t.title, stage, area: t.area ?? "work", topic: t.topic ?? null, tags: JSON.parse(t.tags || "[]") as string[], starredAt: t.starred_at ?? null, links: JSON.parse(t.links || "[]") as Link[], updatedAt: t.updated_at, versions: vs.get(t.id) ?? [],
      press: p ? { kind: p.kind, stage: p.stage, version: p.version, at: p.at, sessionUrl: p.session_url } : null,
      lands: stage === "implementing" ? landsIn(p) : null, run: stage === "implementing" ? runView(runs, held.get(t.id)) : null }];
  });
  return { rev: q.dashRev.get()!.rev, board: dispatchBoardId(), threads, order: orderOf() };
}

// ---------- a thread's history ----------

const runsById = (): Map<string, RunRow> => new Map(q.runs.all().map((r) => [r.run, r]));
function runView(runs: Map<string, RunRow>, run: string | null | undefined): RunView | null {
  if (!run) return null;
  const r = runs.get(run);
  // a hash, not the session id itself, tells two runs from the same minute apart
  return { at: r?.first_at ?? 0, tag: createHash("sha256").update(run).digest("hex").slice(0, 4), sessionUrl: r?.session_url ?? null };
}

export type HistoryKind = "press" | "take" | "page" | "said" | "note";
export interface HistoryEvent { at: number; kind: HistoryKind; who: "you" | "claude"; run: RunView | null; text: string; version?: number }
const TAKE: Record<string, string> = { pressed: "took it after your press", "took-over": "took it over from the run before, which had let it go", again: "took it again" };
const LANDED: Record<string, string> = { decide: "Decide", review: "Review", finish: "Finish", done: "Finish" };

/** Everything that happened to a thread, oldest first: presses, the runs that took it, pages, and lines from Claude, each naming its run. */
export function history(id: string): { id: string; title: string; events: HistoryEvent[] } {
  const t = thread(id), runs = runsById();
  const events: HistoryEvent[] = [
    ...q.pressesOf.all(id).map((p): HistoryEvent => ({ at: p.at, kind: "press", who: "you", run: null,
      text: !p.version ? "Sent to Dispatch" : `${pressLabel(p.kind, p.stage)} on v${p.version}`, version: p.version ?? undefined })),
    ...q.takesOf.all(id).map((k): HistoryEvent => ({ at: k.at, kind: "take", who: "claude", run: runView(runs, k.run), text: TAKE[k.why] ?? "took it" })),
    ...q.versionsOf.all(id).map((v): HistoryEvent => ({ at: v.at, kind: "page", who: "claude", run: runView(runs, v.run),
      text: `posted v${v.n} → ${LANDED[v.landed] ?? v.landed}`, version: v.n })),
    ...q.updatesOf.all(id).map((u): HistoryEvent => {
      const claude = (JSON.parse(u.from_json || "null") as { source?: string } | null)?.source === "Claude";
      return { at: u.at, kind: claude ? "said" : "note", who: claude ? "claude" : "you", run: runView(runs, u.run), text: u.text };
    }),
  ];
  const order: HistoryKind[] = ["press", "take", "page", "said", "note"];
  events.sort((a, b) => a.at - b.at || order.indexOf(a.kind) - order.indexOf(b.kind));
  return { id: t.id, title: t.title, events };
}

/** The last run that touched each thread, for the Archive's cards. */
export function lastRuns(): Map<string, RunView> {
  const runs = runsById(), out = new Map<string, { at: number; run: string }>();
  const bump = (task: string, at: number, run: string | null | undefined) => { if (run && (out.get(task)?.at ?? -1) <= at) out.set(task, { at, run }); };
  for (const k of q.lastTakes.all()) bump(k.task_id, k.at, k.run);
  for (const v of q.versions.all()) bump(v.task_id, v.at, v.run);
  return new Map([...out].map(([task, r]) => [task, runView(runs, r.run)!]));
}
