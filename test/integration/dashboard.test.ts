// The dashboard: its page, its routes, and the two MCP tools that feed and read it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { useServer } from "../support/server.ts";

const server = useServer();
let token = "", n = 0;

const send = (path: string, method: string, body?: unknown, key?: string) => server.api(path, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
});
async function call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result;
  return { text: res.content[0].text as string, isError: !!res.isError };
}
const dash = async () => (await server.api("/api/dashboard")).body as { tasks: any[]; archived: number };
let k = 0;
const apply = (ops: unknown[], key = `dash-apply-${++k}-${Date.now()}`) => call("dashboard_apply", { key, ops });
const idsIn = (text: string) => [...text.matchAll(/\bt_[A-Za-z0-9]+/g)].map((m) => m[0]);
const archive = async () => (await server.api("/api/dashboard/archive")).body as { tasks: any[] };
const FROM = { source: "Slack · #beds · Mara", url: "https://example.slack.com/archives/C1/p1", quote: "the valves are replaced but nobody reset the timer" };

test("the page is served at /dashboard and starts empty", async () => {
  token = ((await server.api("/api/agent/tokens", { method: "POST", body: JSON.stringify({ name: "collector", write: true }) })).body as { token: string }).token;
  const page = await server.fetch("/dashboard");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>Focus<\/title>/);
  assert.match(html, /<script nonce="/, "inline scripts carry the response's CSP nonce");
  assert.deepEqual(await dash(), { rev: 0, tasks: [], archived: 0, links: [] });
});

test("an agent adds tasks with a line of context; each is a thread in Dispatch at once, holding what was asked", async () => {
  const ops = [
    { op: "add", title: "Fix the sticking gate on \"#12\"", context: "The latch jams on \"#12\" after rain. Two people hit it this week.", from: { source: "Notion · Garden committee sync · 23 Oct" },
      links: [{ kind: "slack", ref: "#north-beds", url: "https://example.slack.com/archives/C1/p1" }, { kind: "linear", ref: "GD-247", title: "Earlier latch repair" }] },
    { op: "add", title: "Reset the shared timer for bed six", from: FROM },
  ];
  const added = await apply(ops, "collect-run-000001");
  assert.equal(added.isError, false, added.text);
  assert.equal(idsIn(added.text).length, 2);
  assert.equal((await apply(ops, "collect-run-000001")).text, added.text, "a resent key adds nothing and replays the answer");
  assert.equal((await send("/api/dashboard/inbox", "POST", { title: "Seed catalogue order" }, "dash-own-000001")).status, 404, "there is no inbox to file into");

  const after = await dash();
  const gate = after.tasks.find((t) => t.title.startsWith("Fix the sticking"));
  assert.deepEqual([gate.stage, gate.dispatched, gate.body, gate.links.length, gate.createdFrom.source, gate.area], ["implementing", true, "The latch jams on \"#12\" after rain. Two people hit it this week.", 2, "Notion · Garden committee sync · 23 Oct", "work"], "the context becomes the thread's notes, and the area is guessed from the source");
  const timer = after.tasks.find((t) => t.title.startsWith("Reset"));
  assert.deepEqual([timer.stage, timer.createdFrom.quote], ["implementing", FROM.quote]);
});

test("add takes tasks only, refuses a bad one and writes none of the batch", async () => {
  const before = (await dash()).tasks.length;
  const bad = await apply([{ op: "add", title: "Fine on its own", from: FROM }, { op: "add", title: "No source" }]);
  assert.equal(bad.isError, true);
  assert.match(bad.text, /ops\[1\] \(add\): from is required/);
  assert.match((await apply([{ op: "add", title: "x", from: FROM, links: [{ kind: "jira", ref: "X-1" }] }])).text, /kind is one of linear/);
  assert.match((await apply([{ op: "add", title: "x", area: "hobby", from: FROM }])).text, /area is work or personal/);
  assert.match((await apply([{ op: "add", title: "x", from: FROM, to: "review" }])).text, /to is dispatch, todo or thinking/);
  assert.equal((await dash()).tasks.length, before);
  const long = await apply([{ op: "add", title: "Long context", context: "x".repeat(900), from: FROM, to: "todo" }]);
  assert.equal(long.isError, false, long.text);
  const row = (await dash()).tasks.find((t) => t.title === "Long context");
  assert.equal(row.body.length, 400, "context is cut to a line or two");
  await send(`/api/dashboard/tasks/${row.id}`, "PATCH", { stage: "dropped", cleared: true }, "dash-drop-long-01");
});

test("threads move between stages by hand; an older client's backlog and morning pick both mean to-do", async () => {
  const { tasks } = await dash();
  const gate = tasks.find((t) => t.title.startsWith("Fix the sticking"));
  const picked = await send(`/api/dashboard/tasks/${gate.id}`, "PATCH", { morning: true, stage: "backlog" }, "dash-move-00001");
  assert.equal(picked.status, 200);
  assert.deepEqual([picked.body.stage, "morningAt" in picked.body], ["todo", false], "backlog is read as to-do and the morning pick is ignored");
  assert.equal((await send(`/api/dashboard/tasks/${gate.id}`, "PATCH", { stage: "thinking" }, "dash-move-00002")).body.stage, "thinking");
  const reviewed = await send(`/api/dashboard/tasks/${gate.id}`, "PATCH", { stage: "review", links: [{ kind: "github", ref: "trynolan/nolan#1438", url: "https://github.com/trynolan/nolan/pull/1438" }] }, "dash-move-00003");
  assert.deepEqual([reviewed.body.stage, reviewed.body.links.length], ["review", 1], "links are replaced, so Review's artifacts are whatever you pasted last");
  assert.equal((await send(`/api/dashboard/tasks/${gate.id}`, "PATCH", { stage: "nowhere" }, "dash-move-00004")).status, 400);
  assert.equal((await send(`/api/dashboard/tasks/${gate.id}`, "PATCH", { state: "claude" }, "dash-move-00006")).body.stage, "review", "the old state field is ignored, not an error");

});

test("dashboard_read gives the board by stage as Markdown, and one thread in full", async () => {
  await apply([{ op: "add", title: "Rain gauge reading", context: "Mara asked for last week's numbers.", from: { source: "Notion · Garden committee sync · 23 Oct" }, to: "todo" }]);
  const all = await call("dashboard_read");
  assert.equal(all.isError, false, all.text);
  assert.match(all.text, /^# Dashboard · /);
  assert.match(all.text, /\nTo-do 1 · Thinking \d+ · Decide \d+ · Implementing \d+ · Review 1/);
  assert.match(all.text, /## Review\n### Fix the sticking gate on "#12" · t_\w+ · work\nLinks: github trynolan\/nolan#1438 <https:\/\/github\.com\/trynolan\/nolan\/pull\/1438>\nFrom: Notion · Garden committee sync · 23 Oct\n\nThe latch jams/);
  assert.match(all.text, /## To-do\n### Rain gauge reading · t_\w+ · work\nFrom: Notion · Garden committee sync · 23 Oct\n\nMara asked for last week's numbers\./);
  assert.doesNotMatch(all.text, /Inbox|Scratch pad|## Sources/);

  const one = await call("dashboard_read", { task: "Reset the shared timer for bed six" });
  assert.match(one.text, /^### Reset the shared timer for bed six · t_\w+ · work\nFrom: Slack · #beds · Mara — "the valves are replaced/);
  assert.match((await call("dashboard_read", { stages: ["thinking"] })).text, /Nothing on the dashboard yet\./);
  assert.match((await call("dashboard_read", { task: "nope" })).text, /No task "nope"/);
});

test("dashboard_read shows the notepad, each line marked with the thread made from it, so a run adds only what is new", async () => {
  const pad = (await server.api("/api/dashboard/pad")).body as { rev: number };
  await server.api("/api/dashboard/pad", { method: "PUT", body: JSON.stringify({ text: "# Thoughts\n- Investigate late deliveries\n\n  - [ ] Mara wants the seed count first\nthe light is nice today\n" }),
    headers: { "Content-Type": "application/json", "Idempotency-Key": "dash-pad-read-01", "If-Match": `"${pad.rev}"` } });
  const before = (await call("dashboard_read")).text;
  assert.match(before, /## Notepad \(a line marked → already has its thread\)\n# Thoughts\n- Investigate late deliveries\n  - \[ \] Mara wants the seed count first\nthe light is nice today/);
  const made = await apply([
    { op: "add", title: "Investigate late compost deliveries", area: "work", from: { source: "Notepad", quote: "Investigate late deliveries" }, to: "todo" },
    { op: "add", title: "Mara wants the seed count first", area: "work", from: { source: "Notepad", quote: "- [ ] Mara wants the seed count first" }, to: "todo" },
  ]);
  const [a, b] = idsIn(made.text);
  const after = (await call("dashboard_read")).text;
  assert.match(after, new RegExp(`\n- Investigate late deliveries → ${a} \\(todo\\)\n  - \\[ \\] Mara wants the seed count first → ${b} \\(todo\\)\nthe light is nice today`), "a quote matches its line whatever the bullet or spacing");
  assert.doesNotMatch((await call("dashboard_read", { stages: ["todo"] })).text, /## Notepad/, "a narrowed read leaves it out");
});

test("done and dropped threads go to the archive and come back to to-do", async () => {
  const { tasks } = await dash();
  const a = tasks.find((t) => t.title.startsWith("Investigate late"));
  const b = tasks.find((t) => t.title.startsWith("Mara wants"));
  const done = await send(`/api/dashboard/tasks/${a.id}`, "PATCH", { stage: "done", cleared: true }, "dash-done-00001");
  assert.deepEqual([done.body.stage, done.body.clearedAt > 0], ["done", true]);
  await send(`/api/dashboard/tasks/${b.id}`, "PATCH", { stage: "dropped", cleared: true }, "dash-done-00002");
  const board = await dash();
  assert.equal(board.tasks.some((t) => t.id === a.id || t.id === b.id), false, "cleared threads leave the board");
  assert.equal(board.archived, 3, "with the long-context thread dropped earlier");
  assert.doesNotMatch((await call("dashboard_read")).text, /### Investigate late/, "an ended thread is only a line under Handled");
  assert.match((await call("dashboard_read", { done_since: "2020-01-01" })).text, /## Done\n### Investigate late compost deliveries · t_\w+ · work · archived/);
  assert.deepEqual((await archive()).tasks.map((t) => t.id).filter((id) => id === a.id || id === b.id).sort(), [a.id, b.id].sort());
  const back = await send(`/api/dashboard/tasks/${a.id}`, "PATCH", { cleared: false, stage: "todo" }, "dash-done-00003");
  assert.deepEqual([back.body.clearedAt, back.body.stage], [null, "todo"]);
  assert.ok((await dash()).tasks.some((t) => t.id === a.id), "a restored thread is back on the board");
});

test("every thread is work or personal: guessed from its source, set by the agent or the page, and dashboard_read filters by it", async () => {
  const r = await apply([
    { op: "add", title: "Area from Slack", from: { source: "Slack · #beds · 24 Oct" }, to: "todo" },
    { op: "add", title: "Area from a brain dump", from: { source: "Notion · Personal brain dump · 22 Oct" }, to: "todo" },
    { op: "add", title: "Area said outright", area: "work", from: { source: "Notion · Personal brain dump · 22 Oct" }, to: "todo" },
  ]);
  assert.equal(r.isError, false, r.text);
  const made = (await dash()).tasks.filter((t) => String(t.title).startsWith("Area "));
  assert.deepEqual(made.map((t) => t.area), ["work", "personal", "work"]);
  assert.equal((await send(`/api/dashboard/tasks/${made[1].id}`, "PATCH", { area: "work" }, "dash-area-edit-01")).body.area, "work");
  const tasks = (await dash()).tasks.filter((t) => t.title.startsWith("Area "));
  assert.ok(tasks.length === 3 && tasks.every((t) => t.area === "work"));
  const back = await send(`/api/dashboard/tasks/${tasks[0].id}`, "PATCH", { area: "personal" }, "dash-area-move-01");
  assert.equal(back.body.area, "personal");
  assert.equal((await send(`/api/dashboard/tasks/${tasks[0].id}`, "PATCH", { area: "hobby" }, "dash-area-move-02")).status, 400);
  const mine = await send("/api/dashboard/tasks", "POST", { id: "t_areawork1", title: "Made on the work board", area: "work", stage: "todo" }, "dash-area-make-01");
  assert.equal(mine.status, 201);
  assert.deepEqual([(await dash()).tasks.find((t) => t.id === "t_areawork1").area, (await dash()).tasks.find((t) => t.id === "t_areawork1").stage], ["work", "todo"]);
  assert.equal((await send("/api/dashboard/tasks", "POST", { id: "t_areawork2", title: "Nowhere", stage: "done" }, "dash-area-make-02")).status, 400, "a new thread starts in an open stage");
  const work = (await call("dashboard_read", { area: "work" })).text;
  assert.match(work, /^# Dashboard · work · /);
  assert.match(work, /## To-do\n(?:(?!\n## )[\s\S])*### Made on the work board · t_areawork1 · work/, "under To-do, with no other stage heading before it");
  assert.doesNotMatch(work, /Area from Slack/, "a thread moved to personal leaves the work read");
});

test("every write answers with the board and the Dispatch pane as they now are, under a revision that only rises", async () => {
  const before = (await dash()) as unknown as { rev: number };
  const made = await send("/api/dashboard/tasks", "POST", { id: "t_revcheck01", title: "Revision check", area: "work" }, "dash-rev-000001");
  assert.equal(made.status, 201);
  assert.ok(made.body.board.rev >= before.rev, "the answer's board is no older than what was read");
  assert.ok(made.body.board.tasks.some((t: { id: string }) => t.id === "t_revcheck01"), "the answer holds the write");
  assert.equal(made.body.pane.rev, made.body.board.rev, "the board and the pane share one revision");
  const moved = await send("/api/dashboard/tasks/t_revcheck01", "PATCH", { stage: "todo" }, "dash-rev-000002");
  assert.ok(moved.body.board.rev >= made.body.board.rev);
  assert.equal(moved.body.board.tasks.find((t: { id: string }) => t.id === "t_revcheck01").stage, "todo");
});

test("a thread's notes are kept as typed: a save mid-sentence keeps its trailing space and newline", async () => {
  const typed = "- buy tape\n- fetch poster \n- ";
  await send("/api/dashboard/tasks", "POST", { id: "t_0123456789abcdef", title: "Notes as typed", area: "work", stage: "thinking" }, "dash-text-00000");
  assert.equal((await send("/api/dashboard/tasks/t_0123456789abcdef", "PATCH", { body: typed }, "dash-text-00001")).body.body, typed, "notes are kept as typed, trailing spaces and newlines too");
  assert.equal((await send("/api/dashboard/tasks/t_0123456789abcdef", "PATCH", { body: 7 }, "dash-text-00002")).status, 400);
});

test("the notepad is one document: a write on an older rev is a 409 carrying the current text, and nothing is written", async () => {
  const put = (text: unknown, rev: number | null, key: string) => server.api("/api/dashboard/pad", {
    method: "PUT", body: JSON.stringify({ text }), headers: { "Content-Type": "application/json", "Idempotency-Key": key, ...(rev === null ? {} : { "If-Match": `"${rev}"` }) },
  });
  const r0 = ((await server.api("/api/dashboard/pad")).body as { rev: number }).rev;
  const first = await put("- the chat drag sticks at the top\n", r0, "pad-write-000001");
  assert.deepEqual([first.status, first.body], [200, { text: "- the chat drag sticks at the top\n", rev: r0 + 1 }]);
  assert.deepEqual((await put("- the chat drag sticks at the top\n", r0, "pad-write-000001")).body, first.body, "a resent key replays the answer");

  const other = await put("- the chat drag sticks at the top\n- a second tab's line\n", r0 + 1, "pad-write-000002");
  assert.equal(other.body.rev, r0 + 2);
  const stale = await put("- the chat drag sticks at the top\n- this tab's line\n", r0 + 1, "pad-write-000003");
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.conflict, { rev: r0 + 2, value: { text: "- the chat drag sticks at the top\n- a second tab's line\n", rev: r0 + 2 } });
  assert.equal((await server.api("/api/dashboard/pad")).body.text, "- the chat drag sticks at the top\n- a second tab's line\n");

  assert.equal((await put(42, r0 + 2, "pad-write-000004")).status, 400, "text is text");
  assert.equal((await put("x".repeat(200001), r0 + 2, "pad-write-000005")).status, 400, "too long is refused, never cut");
  assert.equal((await server.api("/api/dashboard/pad")).body.rev, r0 + 2);
});

test("Dispatch's group order is one list written whole: the pane carries it, a stale rev is a 409, and an agent sets it with an op", async () => {
  const put = (topics: unknown, rev: number, key: string) => server.api("/api/dashboard/order", {
    method: "PUT", body: JSON.stringify({ topics }), headers: { "Content-Type": "application/json", "Idempotency-Key": key, "If-Match": `"${rev}"` },
  });
  const pane0 = (await server.api("/api/dashboard/dispatch")).body as { rev: number; order: { topics: string[]; rev: number } };
  assert.deepEqual(pane0.order, { topics: [], rev: 0 });
  const first = await put(["Strata", " Devin ", "strata"], 0, "order-write-0001");
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.pane.order, { topics: ["Strata", "Devin"], rev: 1 }, "trimmed, and a name said twice is kept once");
  assert.ok(first.body.pane.rev >= pane0.rev, "the pane's revision moves with it");
  const stale = await put(["Devin"], 0, "order-write-0002");
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.conflict.value, { topics: ["Strata", "Devin"], rev: 1 });
  assert.equal((await put("Strata", 1, "order-write-0003")).status, 400, "topics is a list");
  assert.equal((await put(["x".repeat(41)], 1, "order-write-0004")).status, 400, "each a topic name");
  const r = await apply([{ op: "order", topics: ["Devin", "Strata", "Life"] }]);
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /groups now run: Devin, Strata, Life/);
  assert.deepEqual(((await server.api("/api/dashboard/dispatch")).body as { order: unknown }).order, { topics: ["Devin", "Strata", "Life"], rev: 2 });
});

test("dashboard_read lists what you dropped or finished in the last 7 days, by source, so the routine doesn't add it again", async () => {
  const added = await apply([{ op: "add", title: "Reply to Mara on bed sizes", from: FROM, to: "todo", links: [{ kind: "slack", ref: "#north-beds", url: "https://example.slack.com/archives/C9/p9" }] }]);
  assert.equal(added.isError, false, added.text);
  assert.equal((await apply([{ op: "move", id: idsIn(added.text)[0], to: "dropped", because: "already answered" }])).isError, false);
  await send("/api/dashboard/tasks", "POST", { id: "t_handled0001", title: "Rotate the staging key", area: "work", stage: "todo", links: [{ kind: "linear", ref: "TRY-902", url: "https://linear.app/x/issue/TRY-902" }] }, "dash-handled-02");
  await send("/api/dashboard/tasks/t_handled0001", "PATCH", { stage: "done", cleared: true }, "dash-handled-03");
  const db = new DatabaseSync(server.db, { timeout: 5000 });
  try {
    const old = db.prepare("INSERT INTO dashboard_inbox (id,kind,item,at,handled_at,outcome) VALUES (?,?,?,?,?,?)");
    old.run("in_oldhandled", "task", JSON.stringify({ kind: "task", title: "Dropped long ago", from: FROM, links: [] }), Date.now() - 9 * 86_400_000, Date.now() - 8 * 86_400_000, "dropped");
    old.run("in_lastinbox", "task", JSON.stringify({ kind: "task", title: "Dropped from the old inbox", from: FROM, links: [] }), Date.now() - 3 * 86_400_000, Date.now() - 2 * 86_400_000, "dropped");
  } finally { db.close(); }
  const text = (await call("dashboard_read")).text;
  const handled = text.slice(text.indexOf("## Handled in the last 7 days"));
  assert.ok(text.includes("## Handled in the last 7 days"), text);
  assert.match(handled, /\nSlack\n(?:- .*\n)*- dropped \d{4}-\d\d-\d\d · "Reply to Mara on bed sizes" · #north-beds <https:\/\/example\.slack\.com\/archives\/C9\/p9>/);
  assert.match(handled, /- done \d{4}-\d\d-\d\d · "Rotate the staging key" · TRY-902 <https:\/\/linear\.app\/x\/issue\/TRY-902>/);
  assert.doesNotMatch(handled, /Dropped long ago/, "an item handled 8 days ago isn't listed");
  assert.match(handled, /- dropped \d{4}-\d\d-\d\d · "Dropped from the old inbox"/, "what the old inbox dropped this week still counts as handled");
  assert.doesNotMatch((await call("dashboard_read", { stages: ["todo"] })).text, /## Handled/, "a read narrowed to stages leaves it out");
});
