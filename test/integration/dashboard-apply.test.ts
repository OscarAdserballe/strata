// dashboard_apply: an agent does what the reader does on the dashboard, and each op leaves the board as the reader's own route would.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.ts";

const server = useServer({ env: { STRATA_ROUTINE_STUB: "1" } });
let token = "", n = 0, k = 0;

const send = (path: string, method: string, body?: unknown) => server.api(path, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json", "Idempotency-Key": `dapply-${++k}-${Date.now()}` },
});
async function call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result;
  return { text: res.content[0].text as string, isError: !!res.isError };
}
const apply = (ops: unknown[]) => call("dashboard_apply", { key: `apply-${++k}-${Date.now()}`, ops });
const dash = async () => (await server.api("/api/dashboard")).body as { tasks: any[]; inbox?: unknown };
const archived = async () => ((await server.api("/api/dashboard/archive")).body as { tasks: any[] }).tasks;
const FROM = { source: "Slack · #beds · Mara", quote: "nobody reset the timer" };
const idsIn = (text: string, prefix: string) => [...text.matchAll(new RegExp(`\\b${prefix}[A-Za-z0-9]+`, "g"))].map((m) => m[0]);
// What a route and its op must agree on: everything but ids, times and the line saying Claude did it.
const same = (x: any) => { const { id: _i, at: _a, createdAt: _c, updatedAt: _u, clearedAt, updates: _up, ...rest } = x; return { ...rest, cleared: clearedAt !== null && clearedAt !== undefined }; };

test("setup", async () => {
  token = ((await server.api("/api/agent/tokens", { method: "POST", body: JSON.stringify({ name: "apply", write: true }) })).body as { token: string }).token;
});

test("an added task goes straight to Dispatch, or into to-do or thinking when asked; there is no inbox", async () => {
  const added = await apply([
    { op: "add", title: "Reset the timer", from: FROM },
    { op: "add", title: "An older routine's inbox add", from: FROM, to: "inbox" },
    { op: "add", title: "Measure the shelf", from: { source: "You" }, to: "thinking" },
    { op: "add", title: "Later, maybe", from: FROM, to: "todo" },
  ]);
  assert.equal(added.isError, false, added.text);
  assert.deepEqual(idsIn(added.text, "in_"), [], "nothing lands in an inbox");
  const d = await dash();
  assert.equal(d.inbox, undefined, "the board has no inbox");
  const timer = d.tasks.find((t) => t.title === "Reset the timer");
  assert.equal(timer.stage, "implementing");
  assert.equal(timer.dispatched, true);
  assert.match(timer.updates.at(-1).text, /^Added to Dispatch by Claude$/);
  assert.equal(timer.updates.at(-1).from.source, "Claude");
  assert.equal(d.tasks.find((t) => t.title === "An older routine's inbox add").stage, "implementing", "to: inbox means Dispatch now");
  assert.equal(d.tasks.find((t) => t.title === "Measure the shelf").stage, "thinking");
  assert.equal(d.tasks.find((t) => t.title === "Later, maybe").stage, "todo");
  const board = JSON.parse((await call("dashboard_read", { as: "json" })).text) as { id: string; stage: string }[];
  assert.ok(board.some((t) => t.id === timer.id && t.stage === "implementing"), "a run sees it waiting in implementing");
  assert.match((await apply([{ op: "move", id: "in_abcd1234", to: "todo" }])).text, /id is a t_ thread/);
});

test("move to dropped is delete: off the board, in the archive, and the reader brings it back", async () => {
  const [id] = idsIn((await apply([{ op: "add", title: "Old idea", from: FROM, to: "todo" }])).text, "t_");
  const r = await apply([{ op: "move", id, to: "dropped", because: "superseded" }]);
  assert.equal(r.isError, false, r.text);
  assert.equal((await dash()).tasks.some((t) => t.id === id), false);
  const gone = (await archived()).find((t) => t.id === id);
  assert.equal(gone.stage, "dropped");
  assert.match(gone.updates.at(-1).text, /todo → dropped by Claude: superseded/);
  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "todo", cleared: false })).status, 200);
  assert.equal((await dash()).tasks.find((t) => t.id === id).stage, "todo");
});

test("send dispatches a thread at once, with the brief in its notes; Dispatch-only stages stay out of reach", async () => {
  const [id] = idsIn((await apply([{ op: "add", title: "Research the cheapest x-ray", from: FROM, to: "todo" }])).text, "t_");
  const r = await apply([{ op: "send", id, brief: "Find three clinics near Nørrebro and their prices." }]);
  assert.equal(r.isError, false, r.text);
  const t = (await dash()).tasks.find((x) => x.id === id);
  assert.equal(t.stage, "implementing");
  assert.match(t.body, /Brief from Claude: Find three clinics/);
  const opened = JSON.parse((await call("dashboard_read", { task: id, as: "json" })).text);
  assert.equal(opened.stage, "implementing", "dashboard_read as json opens the thread, as dashboard_open did");

  for (const to of ["implementing", "decide", "finish"]) {
    const no = await apply([{ op: "move", id, to }]);
    assert.equal(no.isError, true, `move to ${to} is refused`);
  }
  assert.match((await apply([{ op: "move", id, to: "todo" }])).text, /implementing, with a run/);
});

test("all or nothing: one bad op writes none, and a resent key replays", async () => {
  const before = (await dash()).tasks.length;
  const bad = await apply([{ op: "add", title: "Should not land", from: FROM }, { op: "move", id: "t_nothere", to: "todo" }]);
  assert.equal(bad.isError, true);
  assert.match(bad.text, /ops\[1\] \(move\): No thread t_nothere\. Nothing was applied\./);
  assert.equal((await dash()).tasks.length, before, "the add before it rolled back");

  const args = { key: "apply-replay-000001", ops: [{ op: "pad", text: "Remember the measurements." }] };
  const once = await call("dashboard_apply", args);
  assert.equal((await call("dashboard_apply", args)).text, once.text);
  const pad = (await server.api("/api/dashboard/pad")).body as { text: string };
  assert.equal(pad.text.split("Remember the measurements.").length - 1, 1, "the pad got one line, not two");

  const four = await apply(["a", "b", "c", "d"].map((x) => ({ op: "send", id: `t_${x}aaaa` })));
  assert.match(four.text, /At most 3 sends/);
});

test("each op leaves the board as the reader's own route does", async () => {
  const task = async (title: string) => (await dash()).tasks.filter((t) => t.title === title);
  const byYou = { id: "t_byyou0001" };
  await send("/api/dashboard/tasks", "POST", { id: byYou.id, title: "Keep me", area: "work", stage: "thinking" });
  const byAgent = { id: idsIn((await apply([{ op: "add", title: "Keep me", from: { source: "You" }, area: "work", to: "thinking" }])).text, "t_")[0] };

  // edit and move a thread
  await send(`/api/dashboard/tasks/${byYou.id}`, "PATCH", { title: "Kept and renamed", body: "New notes", stage: "review" });
  await apply([{ op: "edit", id: byAgent.id, title: "Kept and renamed", body: "New notes" }, { op: "move", id: byAgent.id, to: "review" }]);
  const [x, y] = await task("Kept and renamed");
  assert.deepEqual(same(y), same(x), "edit + move = PATCH tasks/:id");

  // done clears it, as the page's move does
  await send(`/api/dashboard/tasks/${x.id}`, "PATCH", { stage: "done", cleared: true });
  await apply([{ op: "move", id: y.id, to: "done" }]);
  const gone = (await archived()).filter((t) => t.title === "Kept and renamed");
  assert.equal(gone.length, 2);
  assert.deepEqual(same(gone[1]), same(gone[0]), "move done = the page's Done");

});

test("the old tool names still answer, for a release", async () => {
  const board = JSON.parse((await call("dashboard_board")).text);
  assert.deepEqual(JSON.parse((await call("dashboard_read", { as: "json" })).text), board);
});

test("a thread's topic and tags: set on add or edit, shown to runs and on Dispatch, and the reader moves it to another group", async () => {
  const added = await apply([{ op: "add", title: "Gift for Grandma", from: FROM, to: "todo", topic: "  Christmas   gifts ", tags: ["tea", "Tea", "book"] }]);
  assert.equal(added.isError, false, added.text);
  const [id] = idsIn(added.text, "t_");
  let t = (await dash()).tasks.find((x) => x.id === id);
  assert.equal(t.topic, "Christmas gifts");
  assert.deepEqual(t.tags, ["tea", "book"], "a tag said twice is kept once");
  assert.match((await call("dashboard_read", { task: id })).text, /Topic: Christmas gifts · tags: tea, book/);

  assert.equal((await apply([{ op: "edit", id, tags: ["a", "b", "c", "d"] }])).isError, true, "at most three tags");
  assert.equal((await apply([{ op: "edit", id, topic: "x".repeat(41) }])).isError, true, "a topic is short");
  const r = await apply([{ op: "edit", id, topic: "Family", tags: [], because: "grouped with the other family errands" }]);
  assert.equal(r.isError, false, r.text);
  t = (await dash()).tasks.find((x) => x.id === id);
  assert.equal(t.topic, "Family");
  assert.deepEqual(t.tags, []);

  await apply([{ op: "send", id }]);
  const board = JSON.parse((await call("dashboard_read", { as: "json" })).text) as { id: string; topic?: string }[];
  assert.equal(board.find((x) => x.id === id)?.topic, "Family", "a run sees the topics already in use");
  const pane = (await server.api("/api/dashboard/dispatch")).body as { threads: { id: string; topic: string | null; tags: string[] }[] };
  assert.equal(pane.threads.find((x) => x.id === id)?.topic, "Family");

  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { topic: "" })).status, 200);
  assert.equal((await dash()).tasks.find((x) => x.id === id).topic, null, "empty is Unsorted");
});

test("a star holds through Send and shows in the pane and to the agent; the reader's star and the op agree; archiving clears it", async () => {
  const pane = async () => ((await server.api("/api/dashboard/dispatch")).body as { threads: any[] }).threads;
  const [a, b] = idsIn((await apply([{ op: "add", title: "Star me by hand", from: FROM }, { op: "add", title: "Star me by op", from: FROM }])).text, "t_");
  assert.equal((await send(`/api/dashboard/tasks/${a}`, "PATCH", { starred: true })).status, 200);
  const r = await apply([{ op: "star", id: b, starred: true, because: "you said it matters most" }]);
  assert.equal(r.isError, false, r.text);
  const [pa, pb] = [a, b].map((id) => async () => (await pane()).find((t) => t.id === id));
  assert.ok((await pa()).starredAt && (await pb()).starredAt, "both are starred in the pane");
  const board = JSON.parse((await call("dashboard_read", { as: "json" })).text) as { id: string; starred?: boolean }[];
  assert.equal(board.find((t) => t.id === b)?.starred, true, "a run sees the star");
  assert.match((await dash()).tasks.find((t) => t.id === b).updates.at(-1).text, /Starred by Claude: you said it matters most/);
  assert.equal((await send(`/api/dashboard/tasks/${a}`, "PATCH", { starred: "yes" })).status, 400);

  await send(`/api/dashboard/tasks/${a}`, "PATCH", { starred: false });
  assert.equal((await pa()).starredAt, null, "unstarred");
  await send(`/api/dashboard/tasks/${b}`, "PATCH", { stage: "dropped", cleared: true });
  await send(`/api/dashboard/tasks/${b}`, "PATCH", { stage: "todo", cleared: false });
  const back = JSON.parse((await call("dashboard_read", { as: "json" })).text).find((t: any) => t.id === b);
  assert.equal(back.starred, undefined, "a star doesn't come back from the archive");
  await send(`/api/dashboard/tasks/${b}`, "PATCH", { stage: "dropped", cleared: true });
  assert.equal((await send(`/api/dashboard/tasks/${b}`, "PATCH", { starred: true })).status, 200, "a star sent before the archive arrived is not an error");
  await send(`/api/dashboard/tasks/${b}`, "PATCH", { stage: "todo", cleared: false });
  const late = JSON.parse((await call("dashboard_read", { as: "json" })).text).find((t: any) => t.id === b);
  assert.equal(late.starred, undefined, "a late star doesn't land on an archived thread");
  assert.match((await apply([{ op: "star", id: b, starred: "x" }])).text, /starred is true or false/);
});
