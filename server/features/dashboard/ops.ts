// dashboard_apply's operations: everything the reader does on the dashboard, as ops an agent sends in one all-or-nothing list.
// Each op is checked before anything awaits, prepared (a page is built) outside the commit, then run inside it in order,
// through the same functions the dashboard's routes call, so an op and its route can't drift apart.
import { genId, now } from "../../platform/db/sql.ts";
import { addThread, checkItem, checkLinks, checkOrder, checkTags, checkTopic, DashError, MAX_TAG, MAX_TAGS, MAX_ORDER, MAX_TOPIC, orderOf, padOf, patchTask, stageOf, writeOrder, writePad } from "./dashboard.ts";
import { preparePost, sendThread } from "./dispatch.ts";
import { dashboardRepo as q } from "./repo.ts";
import { addEntry, checkDay, putItem, putText, textOf } from "../lake/lake.ts";
import { LAKE_LISTS, LAKE_PERIODS, LAKE_SHAPES } from "../../../shared/types/lake.ts";

const fail = (msg: string): never => { throw new DashError(msg); };
type Op = Record<string, unknown> & { op: string };
const text = (max: number, about: string) => ({ type: "string", maxLength: max, description: about });
const ID = { type: "string", description: "A thread's t_ id, from dashboard_read." };
const BECAUSE = text(300, "Why, in a few words; the reader sees it on the thread as \"by Claude: …\".");
const LINK = { type: "object", additionalProperties: false, required: ["kind", "ref"], properties: {
  kind: { type: "string", enum: ["linear", "github", "slack", "notion", "strata", "claude", "web"] }, ref: { type: "string", description: "e.g. GD-247, PR #42, #north-beds" }, title: { type: "string" }, url: { type: "string" } } };
const FROM = { type: "object", additionalProperties: false, required: ["source"], properties: {
  source: { type: "string", description: "e.g. Notion · 1:1 with Mara · 23 Oct" }, url: { type: "string" }, quote: { type: "string", description: "The words it came from." } } };
const AREA = { type: "string", enum: ["work", "personal"], description: "Which list it shows on." };
const TOPIC = { type: ["string", "null"], maxLength: MAX_TOPIC, description: "The one group Dispatch shows it under, e.g. \"Christmas gifts\" or \"Devin\". Reuse a topic the board already has when one fits; null or empty moves it to Unsorted." };
const TAGS = { type: "array", maxItems: MAX_TAGS, items: { type: "string", maxLength: MAX_TAG }, description: `Up to ${MAX_TAGS} short tags shown on its card, for what the topic doesn't say; the whole new list.` };

/** Stages an agent may move a thread to; decide, implementing and finish are reached only through send, a press or a post. */
export const AGENT_MOVES = ["todo", "thinking", "review", "done", "dropped"] as const;
/** At most this many sends in one apply, so a triage pass can't start a fleet of runs. */
export const MAX_SENDS = 3;
const isThread = (id: string): boolean => id.startsWith("t_");
const idOf = (o: Op): string => { const id = typeof o.id === "string" ? o.id.trim() : ""; return isThread(id) ? id : fail(`${o.op}: id is a t_ thread.`); };
/** Where an added task lands; inbox is what an older routine names, and there is no inbox any more. */
const ADD_TO = ["dispatch", "todo", "thinking"] as const;
const addTo = (v: unknown): (typeof ADD_TO)[number] => (v === undefined || v === "inbox" ? "dispatch" : (ADD_TO as readonly unknown[]).includes(v) ? v as (typeof ADD_TO)[number] : fail("add: to is dispatch, todo or thinking."));
const because = (o: Op): string | null => (o.because === undefined ? null : typeof o.because === "string" && o.because.trim() ? o.because.trim().slice(0, 300) : fail(`${o.op}: because is a few words.`));

/** What an agent did to a thread shows on it as a dated line from Claude. */
function said(taskId: string, line: string, run: string | null): void {
  q.insUpdate.run(genId("u_"), taskId, now(), line, JSON.stringify({ source: "Claude" }), "[]", run);
}

interface DashOp {
  fields: Record<string, object>;
  does: string;
  check(o: Op): void;
  /** Awaits what the op needs outside the commit; the function it returns runs inside it. */
  prepare?(o: Op, run: string | null): Promise<() => string>;
  run?(o: Op, run: string | null): string;
}

export const DASH_OPS: Record<string, DashOp> = {
  add: {
    does: "Adds a task as a thread. By default it goes straight to Dispatch (implementing), where a run writes its first page; with to, into to-do or thinking instead.",
    fields: { title: text(300, "One line, the way the person would say it."), "context?": text(400, "A line or two on what this is and why it came up."),
      from: FROM, "links?": { type: "array", maxItems: 20, items: LINK, description: "What it is about and already exists." }, "area?": AREA, "topic?": TOPIC, "tags?": TAGS,
      "to?": { type: "string", enum: [...ADD_TO], description: "Where it lands. Default dispatch." } },
    check: (o) => { checkItem({ ...o, op: undefined, to: undefined }, o.op); addTo(o.to); },
    run: (o, run) => {
      const { op: _op, to: _to, ...raw } = o;
      const it = checkItem(raw, "add"), to = addTo(o.to);
      const id = addThread(it, to === "dispatch" ? "todo" : to);
      if (to === "dispatch") sendThread(id, null);
      said(id, `Added to ${to === "dispatch" ? "Dispatch" : to} by Claude`, run);
      return `thread ${id} in ${to === "dispatch" ? "implementing" : to}: "${it.title}"`;
    },
  },
  edit: {
    does: "Changes a thread's title, notes (body), links, area, or the topic and tags Dispatch groups and labels it by. Each field is optional.",
    fields: { id: ID, "title?": text(300, "A new title."), "body?": text(20000, "New notes: the prompt the reader trims."),
      "links?": { type: "array", maxItems: 20, items: LINK, description: "The whole new list of links." }, "area?": AREA, "topic?": TOPIC, "tags?": TAGS, "because?": BECAUSE },
    check: (o) => {
      idOf(o); because(o);
      if (o.links !== undefined) checkLinks(o.links, "edit.links");
      if (o.topic !== undefined) checkTopic(o.topic, "edit.topic");
      if (o.tags !== undefined) checkTags(o.tags, "edit.tags");
      if (!["title", "body", "links", "area", "topic", "tags"].some((k) => o[k] !== undefined)) fail("edit: name at least one of title, body, links, area, topic, tags.");
    },
    run: (o, run) => {
      const id = idOf(o);
      const { op: _op, id: _id, because: _because, ...fields } = o;
      patchTask(id, fields);
      said(id, `Edited by Claude${because(o) ? `: ${because(o)}` : ""}`, run);
      return `edited ${id}`;
    },
  },
  move: {
    does: `Moves a thread to ${AGENT_MOVES.join(", ")}; dropped is delete, and the reader can bring it back from the archive. decide, implementing and finish are reached only through send or post.`,
    fields: { id: ID, to: { type: "string", enum: [...AGENT_MOVES] }, "because?": BECAUSE },
    check: (o) => {
      idOf(o); because(o);
      if (!(AGENT_MOVES as readonly unknown[]).includes(o.to)) fail(`move: to is one of ${AGENT_MOVES.join(", ")}; a thread goes to decide, implementing or finish through send or post.`);
    },
    run: (o, run) => {
      const id = idOf(o), to = String(o.to), why = because(o);
      const from = stageOf(q.task.get(id) ?? fail(`No thread ${id}.`));
      if (from === "implementing") fail(`move: ${id} is in implementing, with a run; post a page with lands instead.`);
      patchTask(id, { stage: to, ...(to === "done" || to === "dropped" ? { cleared: true } : {}) });
      said(id, `Moved ${from} → ${to} by Claude${why ? `: ${why}` : ""}`, run);
      return `moved ${id} ${from} → ${to}`;
    },
  },
  star: {
    does: "Stars a thread (it moves to the Starred group at the top of Dispatch) or unstars it (it goes back to its topic), as the reader's star does. Star what the reader says matters most.",
    fields: { id: ID, starred: { type: "boolean", description: "true stars it, false unstars it." }, "because?": BECAUSE },
    check: (o) => { idOf(o); because(o); if (typeof o.starred !== "boolean") fail("star: starred is true or false."); },
    run: (o, run) => {
      const id = idOf(o), why = because(o);
      const t = q.task.get(id) ?? fail(`No thread ${id}.`);
      if (t.cleared_at !== null) fail(`star: ${id} is archived.`);
      patchTask(id, { starred: o.starred });
      said(id, `${o.starred ? "Starred" : "Unstarred"} by Claude${why ? `: ${why}` : ""}`, run);
      return `${o.starred ? "starred" : "unstarred"} ${id}`;
    },
  },
  send: {
    does: `Sends a thread in to-do or thinking to Dispatch, as the reader's Send to Dispatch does: it moves to implementing, for a run to open with dashboard_read({ task, as: "json" }). brief is a line added to its notes, e.g. what to research. At most ${MAX_SENDS} per apply. It wakes no run: open it now, or the next run takes it.`,
    fields: { id: { type: "string", description: "The thread's t_ id." }, "brief?": text(2000, "What the run should do, added to the thread's notes.") },
    check: (o) => { idOf(o); },
    run: (o, run) => {
      const id = idOf(o);
      if (typeof o.brief === "string" && o.brief.trim()) {
        const t = q.task.get(id) ?? fail(`No thread ${id}.`);
        patchTask(id, { body: `${t.body.trimEnd()}${t.body.trim() ? "\n\n" : ""}Brief from Claude: ${o.brief.trim()}` });
      }
      sendThread(id, null);
      said(id, "Sent to Dispatch by Claude", run);
      return `sent ${id}; it is in implementing`;
    },
  },
  post: {
    does: "Posts the next version of a thread in implementing, and replies under the reader's notes, as dashboard_post did: page, lands (decide, review, finish), replies, ask and heard.",
    fields: { id: { type: "string", description: "The thread's t_ id." }, "page?": { type: "string", description: "The next version's HTML, a whole self-contained page." },
      "lands?": { type: "string", enum: ["decide", "review", "finish"], description: "Where the page goes. Default: where the reader pressed Send." },
      "replies?": { type: "object", additionalProperties: { type: "string" }, description: "{ noteId: \"text\" }, ids from the thread's notes." },
      "ask?": text(600, "The reader's ask as it stands now, in your words."), "heard?": text(600, "How you read it: what this version does about it.") },
    check: (o) => { idOf(o); },
    prepare: (o, run) => preparePost(idOf(o), { page: o.page, replies: o.replies, lands: o.lands, ask: o.ask, heard: o.heard }, run),
  },
  order: {
    does: "Sets the order of Dispatch's groups, as the reader drags them: topic names, top first. Starred threads always sit in their own group above, and Unsorted below; a topic left out sorts above the listed ones, newest page first.",
    fields: { topics: { type: "array", maxItems: MAX_ORDER, items: { type: "string", maxLength: MAX_TOPIC }, description: "Every topic in the order the reader wants, top first." } },
    check: (o) => { checkOrder(o.topics); },
    run: (o) => {
      const was = orderOf().topics, set = writeOrder(o.topics).topics;
      return was.join("|") === set.join("|") ? "the group order was already that" : `groups now run: ${set.join(", ")}`;
    },
  },
  pad: {
    does: "Adds a line to the end of the reader's notepad. Never rewrites it.",
    fields: { text: text(4000, "One line; newlines become spaces.") },
    check: (o) => { if (typeof o.text !== "string" || !o.text.trim()) fail("pad: text is a line."); },
    run: (o) => {
      const cur = padOf().text, line = String(o.text).replace(/\s+/g, " ").trim().slice(0, 4000);
      writePad(`${cur.trimEnd()}${cur.trim() ? "\n" : ""}${line}`);
      return "added a line to the notepad";
    },
  },
  lake_goal: {
    does: "Adds a goal to the reader's lake, their new-tab page, or changes the fields named of one there. dashboard_read({ lake: true }) lists them with their ids. gone takes one off; its entries stay.",
    fields: { id: { type: "string", pattern: "^[a-z0-9_]{2,40}$", description: "The goal's id; a new one adds a goal." }, "name?": text(60, "Its name, as the reader would say it."),
      "line?": text(120, "One line that reminds the reader what to do."), "period?": { type: "string", enum: [...LAKE_PERIODS] }, "shape?": { type: "string", enum: [...LAKE_SHAPES], description: "The building it is." },
      "ord?": { type: "number", description: "Its place among goals of the same period, lowest first." }, "stage?": { type: ["string", "null"], maxLength: 40 }, "gone?": { type: "boolean" } },
    check: (o) => { if (!/^[a-z0-9_]{2,40}$/.test(String(o.id))) fail("lake_goal: id is 2 to 40 lowercase letters, digits or _."); },
    run: (o) => { const { op: _op, id, ...b } = o; const it = putItem(String(id), b); return `${b.gone ? "took off" : "saved"} ${it.id}: "${it.name}"`; },
  },
  lake_light: {
    does: "Records one time the reader did a goal, which lights its window on the lake. Only for something the reader says they did.",
    fields: { item: { type: "string", description: "The goal's id." }, day: { type: "string", description: "The reader's day it was done, YYYY-MM-DD." }, "text?": text(4000, "What happened, in the reader's words.") },
    check: (o) => { checkDay(o.day); },
    run: (o) => { const e = addEntry({ item: o.item, day: o.day, text: o.text }); return `lit ${e.item} on ${e.day}`; },
  },
  lake_note: {
    does: "Adds a line to the end of one of the reader's lists on the lake: notes, gifts or words. Never rewrites it.",
    fields: { list: { type: "string", enum: [...LAKE_LISTS] }, text: text(4000, "One line; newlines become spaces.") },
    check: (o) => { if (!(LAKE_LISTS as readonly unknown[]).includes(o.list)) fail(`lake_note: list is one of ${LAKE_LISTS.join(", ")}.`); if (typeof o.text !== "string" || !o.text.trim()) fail("lake_note: text is a line."); },
    run: (o) => {
      const key = String(o.list), cur = textOf(key).text, line = String(o.text).replace(/\s+/g, " ").trim();
      putText(key, `${cur.trimEnd()}${cur.trim() ? "\n" : ""}${line}`);
      return `added a line to ${key}`;
    },
  },
};

const fieldName = (k: string): string => k.replace(/\?$/, "");
export const DASH_OP_SCHEMAS = Object.entries(DASH_OPS).map(([name, o]) => ({
  type: "object", description: o.does, additionalProperties: false,
  properties: { op: { type: "string", enum: [name] }, ...Object.fromEntries(Object.entries(o.fields).map(([k, v]) => [fieldName(k), v])) },
  required: ["op", ...Object.keys(o.fields).filter((k) => !k.endsWith("?"))],
}));

/** Checks every op's shape before anything is prepared or written; the errors name the op by its place in the list. */
export function checkDashOps(raw: unknown): Op[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 50) fail("ops is a list of 1 to 50 ops.");
  const ops = (raw as unknown[]).map((o, i) => {
    const op = (o ?? {}) as Op;
    const def = DASH_OPS[String(op.op)] ?? fail(`ops[${i}]: op is one of ${Object.keys(DASH_OPS).join(", ")}.`);
    const known = new Set(["op", ...Object.keys(def.fields).map(fieldName)]);
    const extra = Object.keys(op).filter((k) => !known.has(k));
    if (extra.length) fail(`ops[${i}] (${op.op}): no field ${extra.join(", ")}.`);
    for (const k of Object.keys(def.fields)) if (!k.endsWith("?") && op[k] === undefined) fail(`ops[${i}] (${op.op}): ${k} is required.`);
    try { def.check(op); } catch (e) { if (e instanceof DashError) fail(`ops[${i}]: ${e.message}`); throw e; }
    return op;
  });
  if (ops.filter((o) => o.op === "send").length > MAX_SENDS) fail(`At most ${MAX_SENDS} sends in one apply.`);
  return ops;
}

/** Prepares the ops that await (a page), then hands back the one function that writes them all, in order, inside the commit. */
export async function prepareDashOps(ops: Op[], run: string | null): Promise<() => string> {
  const steps: (() => string)[] = [];
  for (const o of ops) {
    const def = DASH_OPS[o.op];
    steps.push(def.prepare ? await def.prepare(o, run) : () => def.run!(o, run));
  }
  return () => steps.map((step, i) => {
    try { return `- ${step()}`; } catch (e) { if (e instanceof DashError) fail(`ops[${i}] (${ops[i].op}): ${e.message} Nothing was applied.`); throw e; }
  }).join("\n");
}
