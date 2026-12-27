// The MCP tools. tools/list is built from this list, so a tool exists only by being here.
import { createHash } from "node:crypto";
import { htmlProblems } from "../sources/check-html.ts";
import type { IncomingMessage } from "node:http";
import { q } from "../repo.ts";
import { imports, startImportPump } from "../imports/pump.ts";
import { prepareArticle, prepareVideo } from "../capture/article.ts";
import { canonicalUrl, captureAvailable, FIRECRAWL_KEY, isHttpUrl, isYouTube, NoTranscript } from "../capture/capture.ts";
import { insertBoard } from "../boards/create.ts";
import { pairForResource, writeSource } from "../sources/ingest.ts";
import { logEvent } from "../../platform/events/events.ts";
import { APP, MAX_UPLOAD_BYTES } from "../../platform/config.ts";
import { db } from "../../platform/db/db.ts";
import { genId } from "../../platform/db/sql.ts";
import { HANDLE, idOf, parseRef } from "../../../shared/agent/ids.ts";
import { agentRepo as a } from "./repo.ts";
import { budgetOf } from "./render.ts";
import { AgentError, boardList, boardOf, changes, CHANGE_KINDS, importContext, openLink, outline, render, search, SEARCH_KINDS, text, type Filter } from "./kinds.ts";
import { guideTopics } from "./guide.ts";
import { checkOps, OP_SCHEMAS, OPS, opLine, runOps } from "./ops.ts";
import { publicOrigin, uploadUrl, type Caller, type Scope } from "./tokens.ts";
import { DashError, STAGES as DASH_STAGES } from "../dashboard/dashboard.ts";
import { renderLake } from "../lake/render.ts";
import { renderDashboard } from "../dashboard/render.ts";
import { board as dispatchBoard, checkSession, claim, open as openThread, preparePost, seen } from "../dashboard/dispatch.ts";
import { checkDashOps, DASH_OP_SCHEMAS, prepareDashOps } from "../dashboard/ops.ts";
import { forAgent, type AgentImage } from "../images/images.ts";

/** run: the MCP session the call came in on, one per routine run; null from a client that sends none. */
export interface Env { req: IncomingMessage; caller: Caller; run: string | null }
type Args = Record<string, unknown>;
/** What a read hands back: text, or text with the images it names, which reach the agent as image content. */
export type Answer = string | { text: string; images: AgentImage[] };
/** A read answers at once (inside a commit, with no receipt, when it claims); a write does its awaiting first and hands back the part that runs in the commit. */
export type Tool = {
  name: string; title: string; description: string; inputSchema: object; scope: Scope;
} & ({ read(args: Args, env: Env): Answer; claims?(args: Args): boolean } | { write(args: Args, env: Env): Promise<() => string> });

const fail = (msg: string): never => { throw new AgentError(msg); };
const schema = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const STR = { type: "string" };
const BOARD = { type: "string", description: "The board's handle or id, as whoami lists them." };
const CURSOR = { type: "string", description: "The cursor from the end of a previous answer, to get the next part." };
const MAX = { type: "integer", minimum: 500, maximum: 24000, description: "Size limit in tokens (default 6000)." };
const STUDY = { type: "boolean", description: "Default false: the source arrives without flashcards, and the reader can make them later with a button on the page. Pass true only when the reader wants cards from it now (a book takes minutes)." };
const SESSION_ARG = { type: "string", description: "This run's Claude session link (https://claude.ai/code/session_…), if you know it: the reader's history of a thread links each run to it." };
const KEY = { type: "string", pattern: "^[A-Za-z0-9-]{8,80}$", description: "A fresh id for this write, 8–80 letters, digits or dashes. Resending the same key returns the first answer instead of writing twice." };

const GUIDE = guideTopics((body) => body.replace("{{OPS}}", Object.keys(OPS).map(opLine).join("\n")));
export const GUIDE_TOPICS = [...GUIDE.keys()];

const INLINE_LIMIT = 256 * 1024;
type Upload = { name?: unknown; bytes?: unknown; sha256?: unknown; text?: unknown };

function prepareUpload(file: Upload) {
  const name = String(file?.name ?? "").trim();
  if (!name || name.length > 200 || !ACCEPTED.test(name)) fail(`"${name}": the name must end in .pdf, .md, .markdown, .txt, .html or .htm.`);
  if (file.text !== undefined) {
    if (typeof file.text !== "string" || !file.text.length || /\.pdf$/i.test(name)) return fail("Inline text needs a nonempty string and a Markdown, text or HTML filename.");
    if (file.bytes !== undefined || file.sha256 !== undefined) fail("Send either text or bytes and sha256, never both.");
    const data = Buffer.from(file.text, "utf8");
    if (data.length > INLINE_LIMIT) fail("Inline text exceeds 256 KiB. Use bytes and sha256 for a signed upload.");
    const problems = /\.html?$/i.test(name) ? htmlProblems(file.text) : [];
    if (problems.length) fail(`${name} wasn't taken: ${problems.join("; ")}. Fix it and call request_upload again.`);
    return { name, bytes: data.length, sha: createHash("sha256").update(data).digest("hex"), data };
  }
  if (!Number.isSafeInteger(file.bytes) || Number(file.bytes) <= 0 || Number(file.bytes) > MAX_UPLOAD_BYTES) fail(`"${name}": bytes must be the file's size, at most ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`);
  if (typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) return fail(`"${name}": sha256 is the file's SHA-256 in lowercase hex.`);
  return { name, bytes: Number(file.bytes), sha: file.sha256, data: null };
}

function storeInline(id: string, board: string, data: Buffer) {
  imports.chunk(id, 0, data);
  imports.transition(id, "uploading", "stored");
  logEvent(db, APP, "agent_upload_done", { board, bytes: data.length }, null);
  queueMicrotask(startImportPump);
}

const ACCEPTED = /\.(pdf|md|markdown|txt|html?)$/i;

const dashAsync = async <T,>(fn: () => Promise<T>): Promise<T> => { try { return await fn(); } catch (e) { if (e instanceof DashError) throw new AgentError(e.message); throw e; } };
const dash = <T,>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof DashError) throw new AgentError(e.message); throw e; } };

/** A thread's answer with the images pasted into it, each after a line naming its img: ref. */
export function withImages(answer: string, written: string): Answer {
  const { images, missing, left } = forAgent(written);
  if (!images.length && !missing.length) return answer;
  const said = [
    images.length === 1 ? "The image pasted into this thread follows, after its img: ref." : images.length ? `The ${images.length} images pasted into this thread follow, each after its img: ref.` : "",
    left ? `${left} more ${left === 1 ? "image isn't" : "images aren't"} attached; ask the reader about ${left === 1 ? "it" : "them"} if it matters.` : "",
    missing.length ? `No longer stored: ${missing.map((id) => `img:${id}`).join(", ")}.` : "",
  ].filter(Boolean).join(" ");
  return { text: `${answer}\n\n${said}`, images };
}

/** Opens a thread for Dispatch, claiming it for this run while it is in implementing. Runs inside a commit. */
function openOne(id: string, run: string | null, session: unknown): Answer {
  dash(() => seen(run, checkSession(session)));
  const took = dash(() => claim(id, run));
  if (took) logEvent(db, APP, "dispatch_claim", { thread: id, took }, run);
  const t = dash(() => openThread(id));
  return withImages(JSON.stringify(t, null, 1), [t.text, ...t.notes.map((n) => n.text)].join("\n"));
}

/** A capture of a link the board already holds answers with that source instead of making a second. */
function alreadyOn(boardId: string, url: string): string | null {
  const key = canonicalUrl(url);
  const had = a.sourcesOf.all(boardId).find((r) => r.origin_url && canonicalUrl(r.origin_url) === key);
  if (!had) return null;
  logEvent(db, APP, "capture_same", { board: boardId, via: "agent" }, null);
  return `Already on this board as ${idOf("source", had.id)} ("${had.filename ?? url}"), added ${new Date(had.created_at).toISOString().slice(0, 10)}; nothing new was captured.`;
}

export const TOOLS: Tool[] = [
  {
    name: "whoami", title: "Who am I", scope: "read",
    description: "Which token this is, what it may do, and the boards in this Strata room with their handles and ids. A good first call.",
    inputSchema: schema({}),
    read: (_args, { caller }) => `Connected as "${caller.name}" with ${caller.scopes.has("write") ? "read and write" : "read-only"} access.\n\n${boardList()}`,
  },
  {
    name: "get_outline", title: "Outline", scope: "read",
    description: "The light view: what is under something, one line each, with ids, counts and sizes. With no arguments, lists the boards. With a board, lists its collections and sources. With an id (a collection like thesis/kept, a source, a deck…), lists its children. Use get_context for full detail.",
    inputSchema: schema({ board: BOARD, id: { type: "string", description: "Optional: any id or pasted Strata link." }, cursor: CURSOR }),
    read: (x) => outline(x.board, x.id, budgetOf(undefined), x.cursor),
  },
  {
    name: "get_context", title: "Context", scope: "read",
    description: "Everything about one thing, as Markdown: a board (overview: purpose, milestones, recent changes, open questions, log tail), a collection (<board>/kept, /questions, /highlights, /comments, /plan, /log, /sources, /chat), a source, section, deck, card, question, highlight, group or milestone. Long answers end with a cursor for the next part.",
    inputSchema: schema({
      id: { type: "string", description: "An id such as thesis, thesis/kept, src_…, card_…, or a pasted Strata link." },
      filter: { type: "object", additionalProperties: false, description: "kept: { group, source, since }; questions: { state: open | answered }; highlights: { noted, source }; comments (the reader's notes on live pages): { source, state: open | with_agent | your_turn }; chat: { source, since }.",
        properties: { group: STR, source: STR, since: { type: "string", description: "A date, e.g. 2026-10-01." }, state: { type: "string", enum: ["open", "answered", "with_agent", "your_turn"] }, noted: { type: "boolean" } } },
      cursor: CURSOR, max_tokens: MAX,
    }, ["id"]),
    read: (x, { req }) => {
      const r = parseRef(String(x.id ?? "")) ?? fail(`"${String(x.id)}" is not an id. get_guide({ topic: "ids" }) lists them.`);
      return render(r, (x.filter ?? {}) as Filter, x.cursor, budgetOf(x.max_tokens), false, publicOrigin(req));
    },
  },
  {
    name: "get_text", title: "Source text", scope: "read",
    description: "The extracted text of a source (src_…) or one section (sec_…), with [page n] markers for PDFs. Optionally a page range. Books are long: prefer a section, and follow the cursor for more.",
    inputSchema: schema({ id: STR, pages: { type: "string", description: "A page or range, e.g. \"12-18\"." }, cursor: CURSOR, max_tokens: MAX }, ["id"]),
    read: (x) => text(x.id, x.pages, x.cursor, budgetOf(x.max_tokens)),
  },
  {
    name: "search", title: "Search", scope: "read",
    description: `Finds things by words in them. Send several queries at once, each { kind, query } with kind one of ${SEARCH_KINDS.join(", ")}. Without a board, searches every board. Sources come newest first, each with the day it was added. Returns ids to read with get_context.`,
    inputSchema: schema({
      board: BOARD,
      queries: { type: "array", minItems: 1, maxItems: 10, items: schema({ kind: { type: "string", enum: [...SEARCH_KINDS] }, query: STR }, ["kind", "query"]) },
      max_tokens: MAX,
    }, ["queries"]),
    read: (x) => search(x.board, x.queries, budgetOf(x.max_tokens)),
  },
  {
    name: "get_changes", title: "What changed", scope: "read",
    description: `What happened on a board since a date, newest first: ${CHANGE_KINDS.join(", ")}. "reviewed" lists cards graded in review or drill, with got/missed. Defaults to the last 14 days, all kinds.`,
    inputSchema: schema({
      board: BOARD, since: { type: "string", description: "A date, e.g. 2026-10-01." },
      kinds: { type: "array", items: { type: "string", enum: [...CHANGE_KINDS] } },
      limit: { type: "integer", minimum: 1, maximum: 200 }, cursor: CURSOR, max_tokens: MAX,
    }, ["board"]),
    read: (x) => changes(boardOf(x.board), x.since, x.kinds, x.limit, x.cursor, budgetOf(x.max_tokens)),
  },
  {
    name: "get_guide", title: "Guide", scope: "read",
    description: `How to use this server. Topics: ${GUIDE_TOPICS.join(", ")}. Read "uploads" before request_upload. add_deck and set_primer are refused without the receipt that ends "flashcards" and "primer".`,
    inputSchema: schema({ topic: { type: "string", enum: GUIDE_TOPICS } }),
    read: (x) => x.topic ? (GUIDE.get(String(x.topic)) ?? fail(`Topics: ${GUIDE_TOPICS.join(", ")}.`)) : [...GUIDE.values()].join("\n\n"),
  },
  {
    name: "request_upload", title: "Upload files", scope: "write",
    description: "Add or revise files. Send {name,text} for inline UTF-8 HTML, Markdown or text up to 256 KiB. For PDFs and larger files send {name,bytes,sha256}. Check get_import for stored imports. Only PUT raw bytes when an upload_url is returned. Known content returns the existing source. A non-PDF sent again under the same origin.ref revises that source in place, keeping highlights and cards. New files get flashcards only when study is true. Read get_guide({ topic: \"uploads\" }) first.",
    inputSchema: schema({
      board: BOARD, key: KEY, study: STUDY,
      files: { type: "array", minItems: 1, maxItems: 20, items: schema({ name: STR, text: { type: "string", minLength: 1, maxLength: INLINE_LIMIT, description: "Inline UTF-8. Omit bytes and sha256 when using text." }, bytes: { type: "integer", minimum: 1 }, sha256: { type: "string", pattern: "^[0-9a-f]{64}$" } }, ["name"]) },
      origin: schema({ from: { type: "string", description: "Where the files came from, e.g. canvas." }, ref: { type: "string", description: "The file's id there, e.g. course/4411/file/9921, the same each time." } }),
    }, ["board", "key", "files"]),
    write: async (x, { req }) => {
      const b = boardOf(x.board);
      const files = (Array.isArray(x.files) ? x.files : []) as Upload[];
      if (!files.length || files.length > 20) fail("files is a list of 1 to 20 files.");
      const origin = (x.origin ?? {}) as { from?: unknown; ref?: unknown };
      const from = origin.from ? String(origin.from).slice(0, 40) : null;
      const ref = origin.ref ? String(origin.ref).slice(0, 300) : null;
      const study = x.study === true ? 1 : 0;
      if (ref && files.length > 1) fail("origin.ref names one file; send files with a ref one at a time.");
      const prepared = files.map(prepareUpload);
      return () => {
        const lines = prepared.map(({ name, bytes, sha, data }) => {
          const prior = ref ? q.sourceOfRef.get(b.id, ref, "") : undefined;
          const revises = prior && prior.kind !== "pdf" && !/\.pdf$/i.test(name) ? prior.resource_id : null;
          if (revises && prior?.sha256 === sha) return `- ${name}: unchanged · already on ${b.ref} as ${idOf("source", revises)}`;
          const known = revises ? undefined : a.importBySha.get(b.id, sha);
          if (known?.resource_id && a.sourceOne.get(known.resource_id)) return `- ${name}: duplicate · already on ${b.ref} as ${idOf("source", known.resource_id)} · open: ${openLink(publicOrigin(req), b.id, known.resource_id)}`;
          if (known && known.stage !== "imported") {
            if (data && known.stage === "uploading" && known.auto && known.received === 0 && known.size === bytes && known.filename === name && known.origin_ref === ref && known.origin === from) {
              storeInline(known.id, b.id, data);
              return `- ${name}: import ${idOf("import", known.id)} · stored · check get_import`;
            }
            if (known.stage === "uploading") imports.touch(known.id);
            const link = known.stage === "uploading" ? ` · upload_url: ${uploadUrl(req, known.id).url}` : "";
            return `- ${name}: already uploading as ${idOf("import", known.id)} (${known.stage})${link}`;
          }
          const updated = !revises && ref && a.importByRef.get(b.id, ref) ? name.replace(/(\.[^.]+)$/, " (updated)$1") : name;
          const id = genId("agent-") + genId();
          imports.create(id, b.id, updated, bytes);
          a.setImportOrigin.run(from, ref, sha, study, id);
          logEvent(db, APP, "agent_upload", { board: b.id, from, bytes, revise: !!revises }, null);
          if (data) {
            storeInline(id, b.id, data);
            return `- ${updated}: import ${idOf("import", id)} · stored · check get_import`;
          }
          const link = uploadUrl(req, id);
          const cards = revises ? "replaces it in place, its highlights and cards kept" : study ? "flashcards: made as it arrives" : "flashcards: none (study: false; the reader can make them later)";
          return `- ${updated}: ${revises ? `revises ${idOf("source", revises)} · open: ${openLink(publicOrigin(req), b.id, revises)} · ` : ""}import ${idOf("import", id)} · upload_url: ${link.url} · method: PUT · expires ${new Date(link.expiresAt).toISOString()} · ${cards}`;
        });
        const put = lines.some((l) => l.includes("upload_url:")) ? `\n\nPUT each file's raw bytes to its upload_url (curl -sf -X PUT --data-binary @<file> "<upload_url>"), then check get_import.` : "";
        return lines.join("\n") + put;
      };
    },
  },
  {
    name: "get_import", title: "Upload progress", scope: "read",
    description: "How an upload is going: waiting for bytes, extracting, splitting, generating cards, done (with its src_ id) or failed (with why).",
    inputSchema: schema({ id: { type: "string", description: "The imp_… id from request_upload." } }, ["id"]),
    read: (x, { req }) => importContext(String(x.id ?? "").replace(/^imp_/, ""), publicOrigin(req)),
  },
  {
    name: "capture", title: "Capture a link", scope: "write",
    description: "Adds a web article, arXiv page or YouTube video (as its transcript, with title, channel and date; this can take a minute or two) to a board as a source, the same way the app's capture does, but without flashcards unless study is true. Not for local files (use request_upload).",
    inputSchema: schema({ board: BOARD, key: KEY, url: STR, study: STUDY }, ["board", "key", "url"]),
    write: async (x) => {
      const b = boardOf(x.board);
      const url = String(x.url ?? "").trim();
      if (!isHttpUrl(url)) fail("That doesn't look like a link.");
      const had = alreadyOn(b.id, url);
      if (had) return () => had;
      const video = isYouTube(url);
      if (video && !FIRECRAWL_KEY) fail("This room has no Firecrawl key, so it can't read YouTube transcripts. Add the video from the app, which takes captions downloaded on your machine.");
      if (!captureAvailable) fail("This room has no article fetcher configured, so links can't be captured. Download the page and use request_upload.");
      const { prepared, filename, title } = await (video ? prepareVideo(url) : prepareArticle(url)).catch((e: Error) => fail(e instanceof NoTranscript
        ? "YouTube shows no transcript for this video. If it has captions, download them on your machine (yt-dlp) and add the video from the app."
        : `Couldn't fetch that ${video ? "video's transcript" : "page"}: ${e.message}`));
      prepared.input.study = x.study === true;
      return () => {
        const raced = alreadyOn(b.id, url);   // another call for this link finished while this one fetched
        if (raced) return raced;
        const rid = writeSource(b.id, prepared, null);
        pairForResource(b.id, filename, rid);
        logEvent(db, APP, "capture_done", { board: b.id, kind: video ? "youtube" : "article", via: "agent" }, null);
        return `Captured "${title}" as ${idOf("source", rid)} on ${b.ref}. ${x.study === true ? "Flashcards are being made." : "No flashcards (study: false); the reader can make them later."}`;
      };
    },
  },
  {
    name: "apply", title: "Apply changes", scope: "write",
    description: `Adds or arranges things on a board, all together or not at all. Each op is one of the shapes in ops. Agents never delete for good (delete_deck sets a deck aside; the reader can put it back), never keep cards and never answer questions.`,
    inputSchema: schema({
      board: BOARD, key: KEY,
      ops: { type: "array", minItems: 1, maxItems: 50, items: { anyOf: OP_SCHEMAS } },
    }, ["board", "key", "ops"]),
    write: async (x) => {
      const b = boardOf(x.board);
      const ops = checkOps(x.ops);
      return () => `Applied ${ops.length} on ${b.ref}:\n${runOps(boardOf(b.id), ops, "agent")}`;
    },
  },
  {
    name: "create_board", title: "New board", scope: "write",
    description: "Makes a new board, optionally with a handle (a short name such as thesis) and a purpose.",
    inputSchema: schema({ key: KEY, title: STR, handle: { type: "string", pattern: HANDLE.source }, purpose: STR }, ["key", "title"]),
    write: async (x) => {
      const title = String(x.title ?? "").trim().slice(0, 200) || fail("A board needs a title.");
      const handle = x.handle === undefined ? null : String(x.handle);
      if (handle !== null && !HANDLE.test(handle)) fail("A handle is 2–40 lowercase letters, digits and dashes, starting with a letter.");
      return () => {
        if (handle && a.boardByHandle.get(handle)) fail(`The handle "${handle}" is taken.`);
        const id = insertBoard(title, "");
        if (handle) a.setHandle.run(handle, id);
        if (x.purpose) q.setBoardPurpose.run(String(x.purpose).trim().slice(0, 300), id);
        logEvent(db, APP, "board_create", { type: "blank", via: "agent" }, null);
        return `Made board ${handle ?? id} (${id}).`;
      };
    },
  },
  // The dashboard is its own app that borrows this MCP server, so it gets its own two tools, read and apply, instead of board ops.
  {
    name: "dashboard_read", title: "Read the dashboard", scope: "read",
    description: "The dashboard. As Markdown (the default): each thread with its notes and links, grouped by stage (To-do, Thinking, Decide, Implementing, Review, Finish), then the notepad, each line marked with the thread made from it; task for one thread in full, with the images pasted into it (written ![](img:<id>)) as image content after the text, stages to narrow, done_since to include finished and archived ones. With as: \"json\": every open thread as [{ id, title, stage, topic?, claimed? }], those in implementing first; or with task, that thread as { id, title, text, stage, page, notes: [{ id, on, text }] }, where page is the newest version's HTML and a note on nothing is a press. Opening a thread in implementing as JSON claims it for this run for an hour, renewed by each open or post; while another run holds it, the open is refused, so leave it to that run.",
    inputSchema: schema({
      task: { type: "string", description: "A thread's id (or, as Markdown, its exact title): that thread in full." },
      as: { type: "string", enum: ["md", "json"], description: "md (default) to read; json for Dispatch: the board, or with task the thread with its page and notes." },
      stages: { type: "array", items: { type: "string", enum: [...DASH_STAGES] }, description: "Only these stages. Default: every open one." },
      done_since: { type: "string", description: "A date, e.g. 2026-10-20: also show threads done or dropped since then." },
      area: { type: "string", enum: ["work", "personal"], description: "Only that area's threads. Default: both." },
      lake: { type: "boolean", description: "Read the lake instead, the reader's new-tab page: their goals with ids, what they wrote for each day, and what they did." },
      cursor: CURSOR, max_tokens: MAX, session: SESSION_ARG,
    }),
    claims: (x) => x.as === "json" && typeof x.task === "string",
    read: (x, env) => x.lake === true ? renderLake(x.cursor, budgetOf(x.max_tokens)) : x.as === "json" ? (typeof x.task === "string" ? openOne(x.task, env.run, x.session) : JSON.stringify(dispatchBoard(env.run), null, 1))
      : x.task !== undefined ? ((md) => withImages(md, md))(renderDashboard(x, budgetOf(x.max_tokens))) : renderDashboard(x, budgetOf(x.max_tokens)),
  },
  {
    name: "dashboard_apply", title: "Change the dashboard", scope: "write",
    description: "Does what the reader does on the dashboard, all together or not at all: add a task (straight to Dispatch, or to to-do or thinking, with the topic Dispatch groups it under), edit (topic and tags too), move (dropped is delete, undone from the archive), send a thread to Dispatch, post a thread's next page with replies, add a line to the notepad, and on the lake add or change a goal, light one the reader did, or add a line to a list. Each op is one of the shapes in ops. Moving to decide, implementing or finish happens only through send and post; agents never press Send for the reader, write notes as them, or delete for good. Each thing done to a thread shows on it as a line from Claude, with because.",
    inputSchema: schema({ key: KEY, ops: { type: "array", minItems: 1, maxItems: 50, items: { anyOf: DASH_OP_SCHEMAS } }, session: SESSION_ARG }, ["key", "ops"]),
    write: (x, { run }) => dashAsync(async () => {
      const ops = dash(() => checkDashOps(x.ops)), session = dash(() => checkSession(x.session));
      const write = await prepareDashOps(ops, run);
      return () => {
        seen(run, session);
        const said = dash(write);
        logEvent(db, APP, "dashboard_apply", { n: ops.length, ops: [...new Set(ops.map((o) => o.op))] }, run);
        return `Applied ${ops.length}:\n${said}`;
      };
    }),
  },
  // Older names for what dashboard_read and dashboard_apply now do; they go after a release.
  {
    name: "dashboard_board", title: "Dispatch: the board", scope: "read",
    description: "Older name, kept for a release: use dashboard_read({ as: \"json\" }). Every open thread on the dashboard as JSON [{ id, title, stage, claimed? }], those in implementing first. A thread in implementing is waiting on a run: open it, unless claimed says another run holds it.",
    inputSchema: schema({}),
    read: (_x, { run }) => JSON.stringify(dispatchBoard(run), null, 1),
  },
  {
    name: "dashboard_open", title: "Dispatch: one thread", scope: "read",
    description: "Older name, kept for a release: use dashboard_read({ task, as: \"json\" }). One thread in full as JSON { id, title, text, stage, page, notes: [{ id, on, text }] }: page is the newest version's HTML (null before the first), notes are the reader's on that version, oldest first, on naming the words each is on. A note on nothing is a press (Send, or Reopen on a Finish page); the notes before it say what the reader wants, and you decide what comes next. No page: write one. Opening a thread in implementing claims it for this run for an hour, renewed by each open or post; while another run holds it, open is refused, so leave it to that run.",
    inputSchema: schema({ id: { type: "string", description: "The thread's id, from dashboard_board." }, session: SESSION_ARG }, ["id"]),
    claims: () => true,
    read: (x, { run }) => openOne(String(x.id ?? ""), run, x.session),
  },
  {
    name: "dashboard_post", title: "Dispatch: say something back", scope: "write",
    description: "Older name, kept for a release: use dashboard_apply with a post op. page: the next version, a whole self-contained HTML page; posting it hands the thread back to the reader. lands: where it goes, your call from the notes: decide (a proposal to answer), review (the whole thing built, ready to merge) or finish (merged, or not doing it, or filed elsewhere; the page says what to check). Without lands it goes back where it was pressed. replies: { noteId: \"text\" }, said under each of the reader's notes; they can go any time. ask and heard go with every page, shown side by side above it: ask is the reader's ask as it stands now, in your words, including what their notes changed since the last version; heard is how you read it, what this page does about it. A page is only taken while the thread is implementing, and only if it would open: it is refused, naming why, when it is not a whole HTML document, shows nothing or only a placeholder, is cut off, or has a script that does not parse, needs compiling (JSX, text/babel) or loads from anywhere but https.",
    inputSchema: schema({
      key: KEY, id: { type: "string", description: "The thread's id." },
      page: { type: "string", description: "The next version's HTML." },
      lands: { type: "string", enum: ["decide", "review", "finish"], description: "Where the page goes. Default: where the reader pressed Send." },
      replies: { type: "object", additionalProperties: { type: "string" }, description: "{ noteId: \"text\" }, ids from dashboard_open's notes." },
      ask: { type: "string", maxLength: 600, description: "The reader's ask as it stands now, synthesised from the thread and their notes: a line or two." },
      heard: { type: "string", maxLength: 600, description: "How you read it: what this version does about the ask, a line or two." },
      session: SESSION_ARG,
    }, ["key", "id"]),
    write: (x, { run }) => dashAsync(async () => {
      const session = dash(() => checkSession(x.session));
      const write = await preparePost(String(x.id ?? ""), { page: x.page, replies: x.replies, lands: x.lands, ask: x.ask, heard: x.heard }, run);
      return () => { seen(run, session); const said = dash(write); logEvent(db, APP, "dispatch_post", { thread: String(x.id ?? ""), page: x.page !== undefined, lands: x.lands ?? null, replies: x.replies ? Object.keys(x.replies as object).length : 0 }, run); return said; };
    }),
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
