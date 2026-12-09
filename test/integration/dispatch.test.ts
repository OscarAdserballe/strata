// Dispatch: a thread's pages kept as versions, notes on the version they were written on, and where a posted page lands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { useServer } from "../support/server.ts";

const server = useServer({ env: { STRATA_ROUTINE_STUB: "1" } });
let token = "", n = 0, k = 0;

const send = (path: string, method: string, body?: unknown) => server.api(path, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json", "Idempotency-Key": `dispatch-${++k}-${Date.now()}` },
});
async function call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result;
  return { text: res.content[0].text as string, isError: !!res.isError };
}
const open = async (id: string) => { const r = await call("dashboard_open", { id }); assert.equal(r.isError, false, r.text); return JSON.parse(r.text); };
const post = async (id: string, args: Record<string, unknown>) => call("dashboard_post", { key: `post-${++k}-${Date.now()}`, id, ...args });
const pane = async () => (await server.api("/api/dashboard/dispatch")).body as { board: string | null; threads: any[] };
const thread = async (id: string) => (await pane()).threads.find((t) => t.id === id);
const page = (h: string, words: string) => `<!doctype html><html><body><h1>${h}</h1><p>${words}</p></body></html>`;
async function newThread(title: string, links: unknown[] = []): Promise<string> {
  const id = `t_${Math.random().toString(36).slice(2, 12)}`;
  const r = await send("/api/dashboard/tasks", "POST", { id, title, body: `Prompt for ${title}.`, links });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return id;
}
async function note(board: string, resourceId: string, quote: string, text: string): Promise<string> {
  const r = await send(`/api/boards/${board}/marks`, "POST", { resourceId, quote, start: 0, end: quote.length, note: text });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}

test("sending a thread hands it to Claude: Implementing, a press stored, the routine woken (stubbed) once a minute", async () => {
  token = ((await server.api("/api/agent/tokens", { method: "POST", body: JSON.stringify({ name: "dispatch", write: true }) })).body as { token: string }).token;
  const a = await newThread("Some process steps lack screenshots", [{ kind: "linear", ref: "TRY-1287" }]);
  const b = await newThread("Process overview is unintuitive");
  const sent = await send(`/api/dashboard/tasks/${a}/send`, "POST", {});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.deepEqual([sent.body.press.kind, sent.body.press.stage], ["send", "todo"]);
  assert.match(sent.body.press.session_url, /^https:\/\/example\.invalid\/stub-session\/\d+$/, "the stub makes up a session and logs the call");
  const again = await send(`/api/dashboard/tasks/${b}/send`, "POST", {});
  assert.equal(again.body.press.session_url, sent.body.press.session_url, "within the cooldown the running session is the one linked");

  const t = await thread(a);
  assert.deepEqual([t.stage, t.lands, t.versions.length, t.press.sessionUrl], ["implementing", "decide", 0, sent.body.press.session_url]);
  assert.equal((await send(`/api/dashboard/tasks/${a}/send`, "POST", {})).status, 400, "only a to-do or thinking thread is sent");
  assert.equal((await send(`/api/dashboard/tasks/${a}`, "PATCH", { stage: "decide" })).status, 400, "Decide is reached through Dispatch, not by hand");
  const focus = (await server.api("/api/dashboard")).body.tasks.find((x: any) => x.id === a);
  assert.equal(focus.dispatched, true, "Focus can tell a Dispatch thread from its own");
});

test("the three tools: board lists implementing first; open gives no page yet; post with a page lands in Decide as v1", async () => {
  const board = JSON.parse((await call("dashboard_board")).text) as { id: string; title: string; stage: string }[];
  assert.deepEqual(Object.keys(board[0]).sort(), ["id", "stage", "title"]);
  assert.equal(board[0].stage, "implementing");
  const a = board.find((t) => t.title.startsWith("Some process"))!.id;
  const first = await open(a);
  assert.deepEqual(Object.keys(first).sort(), ["id", "notes", "page", "stage", "text", "title"]);
  assert.deepEqual([first.stage, first.page, first.notes, first.text], ["implementing", null, [], "Prompt for Some process steps lack screenshots."]);

  for (const [bad, why] of [
    ["<!doctype html><html><body><div id=\"root\"></div></body></html>", /shows nothing/],
    ["<!doctype html><html><body><p>Hi</p><script>const x = <b>1</b>;</script></body></html>", /script 1, line 1: Unexpected token '<'/],
    ["<!doctype html><html><body><p>Hi</p><script>let a = 1", /never closed/],
    ["<!doctype html><html><body><p>Hi</p><script type=\"text/babel\">x</script></body></html>", /compile it/],
    ["<!doctype html><html><body><p>Hi</p><script src=\"app.js\"></script></body></html>", /https CDN/],
    ["PLACEHOLDER", /isn't an HTML document/],
    ["<!doctype html><html><body><p>PLACEHOLDER</p></body></html>", /placeholder/],
  ] as const) {
    const refused = await post(a, { page: bad });
    assert.ok(refused.isError && /wasn't posted/.test(refused.text) && why.test(refused.text), refused.text);
  }
  assert.equal((await thread(a)).versions.length, 0, "a refused page writes nothing");
  const r = await post(a, { page: page("Steps never get a screenshot", "I would make the agent name a recording frame for every step.") });
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /v1 posted; the thread is in Decide\./);
  const t = await thread(a);
  assert.deepEqual([t.stage, t.versions.map((v: any) => [v.n, v.landed, v.notes])], ["decide", [[1, "decide", 0]]]);
  const opened = await open(a);
  assert.match(opened.page, /recording frame/);
  assert.equal(opened.stage, "decide");
  const p = await pane();
  const res = (await server.api(`/api/boards/${p.board}`)).body.resources.find((x: any) => x.id === t.versions[0].resourceId);
  assert.deepEqual([res.filename, res.kind], ["try-1287.html", "html"], "the page is an HTML source on the dispatch board, named for the thread");
  assert.match((await post(a, { page: page("x", "y") })).text, /in decide, with the reader/, "no page while the thread is with the reader");
});

test("Send back keeps v1 with its notes, and the next page is v2 in Decide; replies go under the reader's note", async () => {
  const p = await pane();
  const t = p.threads.find((x) => x.title.startsWith("Some process"));
  const v1 = t.versions[0].resourceId;
  const mid = await note(p.board!, v1, "recording frame", "Which frame does it pick?");
  assert.equal((await thread(t.id)).versions[0].notes, 1);
  const pressed = await send(`/api/dashboard/tasks/${t.id}/press`, "POST", { kind: "back" });
  assert.equal(pressed.status, 200, JSON.stringify(pressed.body));
  const told = await open(t.id);
  assert.equal(told.stage, "implementing");
  assert.deepEqual(told.notes, [{ id: `hl_${mid}`, on: "recording frame", text: "Which frame does it pick?" }, { id: pressed.body.press.id, on: null, text: "Send back" }],
    "the press is the newest note, on nothing");
  assert.equal((await thread(t.id)).lands, "decide");

  const r = await post(t.id, { page: page("v2: the frame the agent picked", "It picks the frame that shows the step."), replies: { [`hl_${mid}`]: "The one nearest the step's timestamp." } });
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /1 reply under the reader's notes; v2 posted; the thread is in Decide\./);
  const after = await thread(t.id);
  assert.deepEqual(after.versions.map((v: any) => [v.n, v.landed, v.notes]), [[1, "decide", 1], [2, "decide", 0]], "every version is kept, each with its own notes");
  assert.notEqual(after.versions[0].resourceId, after.versions[1].resourceId);
  const list = (await server.api(`/api/boards/${p.board}`)).body.marks as any[];
  const v1note = list.find((m: any) => m.id === mid);
  assert.equal(v1note.resourceId, v1, "the note stays on the version it was written on");
  assert.deepEqual(v1note.replies.map((x: any) => [x.author, x.text]), [["agent", "The one nearest the step's timestamp."]]);
  assert.match(await (await server.fetch(`/api/boards/${p.board}/resources/${v1}/raw`)).text(), /recording frame/, "v1's page is still there");
  const fresh = await open(t.id);
  assert.deepEqual([fresh.notes, /picks the frame/.test(fresh.page)], [[], true], "open gives the newest version and only its notes");
  assert.match((await post(t.id, { replies: { hl_mk_nope: "x" } })).text, /not one of the reader's notes on this thread/);
});

test("an older client's Go still lands as before, with Done now Finish", async () => {
  const t = (await pane()).threads.find((x) => x.title.startsWith("Some process"));
  assert.equal((await send(`/api/dashboard/tasks/${t.id}/press`, "POST", { kind: "maybe" })).status, 400);
  assert.equal((await send(`/api/dashboard/tasks/${t.id}/press`, "POST", { kind: "go" })).status, 200);
  assert.equal((await thread(t.id)).lands, "review");
  assert.match((await post(t.id, { page: page("Built as you picked in v2", "Red on main, green on the PR.") })).text, /v3 posted; the thread is in Review\./);
  assert.equal((await send(`/api/dashboard/tasks/${t.id}/press`, "POST", { kind: "go" })).status, 200);
  assert.equal((await thread(t.id)).lands, "finish");
  assert.match((await post(t.id, { page: page("Merged", "PR merged.") })).text, /v4 posted; the thread is in Finish\./);
});

test("Send leaves where it lands to Claude: the post's lands puts it in Decide, Review or Finish, and Archive clears it", async () => {
  const id = await newThread("Fewer buttons in flow");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  assert.match((await post(id, { page: page("v1", "Two buttons."), lands: "nowhere" })).text, /lands is one of decide, review, finish/);
  assert.match((await post(id, { replies: {}, lands: "review" })).text, /lands goes with a page/);
  assert.match((await post(id, { page: page("v1", "Two buttons.") })).text, /v1 posted; the thread is in Decide\./, "no lands: a new thread's first page is a proposal");

  const sent = await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.deepEqual((await open(id)).notes.at(-1), { id: sent.body.press.id, on: null, text: "Send" }, "the press is a note on nothing");
  assert.match((await post(id, { page: page("Built", "Whole stack."), lands: "review" })).text, /v2 posted; the thread is in Review\./);

  await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal((await thread(id)).lands, "review", "without lands it goes back where it was pressed");
  assert.match((await post(id, { page: page("Merged", "Open a board: Finish lists it."), lands: "finish" })).text, /v3 posted; the thread is in Finish\./);
  const t = await thread(id);
  assert.deepEqual([t.stage, t.versions.map((v: any) => v.landed)], ["finish", ["decide", "review", "finish"]]);
  assert.equal((await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "go" })).status, 400, "Finish has no Go");

  const reopened = await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  assert.equal((await open(id)).notes.at(-1).text, "Reopen");
  assert.equal((await thread(id)).lands, "decide", "a reopened thread comes back as a proposal unless Claude says otherwise");
  await post(id, { page: page("Not doing it", "Filed as TRY-1."), lands: "finish" });

  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "finish" })).status, 200, "staying in Finish is not a move");
  const other = await newThread("Not in Finish yet");
  assert.equal((await send(`/api/dashboard/tasks/${other}`, "PATCH", { stage: "finish" })).status, 400, "Finish is reached through a post, not by hand");
  const lastPage = (await thread(id)).versions.at(-1).resourceId;
  const archived = await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "done", cleared: true });
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.equal(await thread(id), undefined, "an archived thread leaves the pane");
  const fold = (await server.api("/api/dashboard/archive")).body.tasks.find((x: any) => x.id === id);
  assert.deepEqual([fold.stage, fold.dispatched], ["done", true], "and is listed under Archived");
  assert.deepEqual([fold.pages, fold.lastPage], [4, lastPage], "with its last page, for the Archive card to open");
});

test("Reopen in the archive sends an archived thread back to Claude with the notes on its last page", async () => {
  const id = await newThread("Reopen threads from archive");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  await post(id, { page: page("Merged", "Open the archive: Reopen is there."), lands: "finish" });
  const v = (await thread(id)).versions.at(-1), board = (await pane()).board!;
  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "done", cleared: true })).status, 200);
  await note(board, v.resourceId, "Reopen is there", "It should also let me write notes");

  assert.equal((await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "go" })).status, 400, "the archive reopens with send only");
  const reopened = await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  const t = await thread(id);
  assert.deepEqual([t.stage, t.lands, t.press.stage], ["implementing", "decide", "done"], "back in Dispatch, its next page a proposal");
  const opened = await open(id);
  assert.deepEqual(opened.notes.map((x: any) => x.text), ["It should also let me write notes", "Reopen"], "the note written in the archive goes with the press");
  assert.equal((await server.api("/api/dashboard/archive")).body.tasks.some((x: any) => x.id === id), false, "and it leaves the archive");

  const never = await newThread("Dropped before Dispatch");
  await send(`/api/dashboard/tasks/${never}`, "PATCH", { stage: "dropped", cleared: true });
  assert.equal((await send(`/api/dashboard/tasks/${never}/press`, "POST", { kind: "send" })).status, 400, "only a thread archived from Dispatch reopens there");
});

test("a press needs a page on you, and a resent post writes one version", async () => {
  const id = await newThread("Get rid of per-step configurable timeouts");
  assert.equal((await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "go" })).status, 400, "nothing to press on in to-do");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  const args = { key: "post-resent-000001", id, page: page("Timeouts", "One timeout for the run.") };
  const once = await call("dashboard_post", args);
  assert.equal((await call("dashboard_post", args)).text, once.text, "the same key replays the first answer");
  assert.equal((await thread(id)).versions.length, 1);
  assert.match((await call("dashboard_open", { id: "t_nothere" })).text, /No thread t_nothere/);
});

test("a page carries the ask and how Claude read it, kept per version; both or neither, and only with a page", async () => {
  const id = await newThread("See the prompt behind a thread");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  assert.match((await post(id, { page: page("v1", "Two fields."), ask: "Show what I sent." })).text, /ask and heard go together/);
  assert.match((await post(id, { replies: {}, ask: "a", heard: "b" })).text, /ask and heard go with a page/);
  assert.match((await post(id, { page: page("v1", "Two fields."), ask: " ", heard: "b" })).text, /ask is empty/);
  assert.match((await post(id, { page: page("v1", "Two fields."), ask: "x".repeat(601), heard: "b" })).text, /at most 600/);
  await post(id, { page: page("v1", "Two fields."), ask: "Let me see\n what I  sent.", heard: "Two fields above each page." });
  await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  await post(id, { page: page("v2", "No ask.") });
  assert.deepEqual((await thread(id)).versions.map((v: any) => [v.n, v.ask, v.heard]),
    [[1, "Let me see what I sent.", "Two fields above each page."], [2, null, null]], "each version keeps its own; a page without them shows the page alone");
});

test("Later and To thinking take a thread out of Dispatch with its pages, and Send brings it back to carry on", async () => {
  const id = await newThread("A Later button on Dispatch");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  await post(id, { page: page("v1", "Three options."), ask: "Later on cards.", heard: "Three options." });
  const later = await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "todo" });
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.equal(await thread(id), undefined, "Later takes it out of Dispatch");
  assert.equal((await server.api("/api/dashboard")).body.tasks.find((x: any) => x.id === id).stage, "todo");
  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "thinking" })).status, 200);
  const back = await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  assert.equal(back.status, 200, "Send to Dispatch works from Thinking");
  assert.deepEqual([back.body.press.stage, back.body.press.version], ["thinking", null]);
  assert.match((await open(id)).page, /Three options/, "its pages were kept: Claude opens the last one and carries on");
  await post(id, { page: page("v2", "Built."), ask: "Later on cards.", heard: "Built." });
  assert.deepEqual([(await thread(id)).stage, (await thread(id)).versions.length], ["decide", 2]);
  await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "thinking" });
  assert.equal((await send(`/api/dashboard/tasks/${id}`, "PATCH", { stage: "implementing" })).status, 400, "Implementing is still only reached by a press");
});

test("a run claims the thread it opens: another run is refused until the first posts, ends its session or its lease lapses", async () => {
  async function run(): Promise<{ id: string; call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError: boolean }> }> {
    const init = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "initialize", params: { protocolVersion: "2025-06-18" } }) });
    const sid = init.headers.get("mcp-session-id") ?? "";
    assert.match(sid, /^run_[A-Za-z0-9_-]{16}$/, "initialize hands out a session id");
    return { id: sid, call: async (name, args = {}) => {
      const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Mcp-Session-Id": sid },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
      const res = (await r.json()).result;
      return { text: res.content[0].text as string, isError: !!res.isError };
    } };
  }
  const [r1, r2] = [await run(), await run()];
  assert.notEqual(r1.id, r2.id);
  const id = await newThread("Two runs, one thread");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  const claimedOn = async (r: typeof r1) => (JSON.parse((await r.call("dashboard_board")).text) as { id: string; claimed?: string }[]).find((t) => t.id === id)!.claimed;
  assert.equal(await claimedOn(r1), undefined, "nobody holds a freshly sent thread");

  assert.equal((await r1.call("dashboard_open", { id })).isError, false);
  assert.equal(await claimedOn(r1), "you");
  assert.match(String(await claimedOn(r2)), /^another run, for 1 min; 60 min left$/);
  const refused = await r2.call("dashboard_open", { id });
  assert.ok(refused.isError && /Another run is working on this thread/.test(refused.text), refused.text);
  const anon = await call("dashboard_open", { id });
  assert.ok(anon.isError, "a client without a session can't take it either");
  const posted = await r2.call("dashboard_post", { key: `claim-post-${Date.now()}`, id, page: page("Mine", "Second run's page.") });
  assert.ok(posted.isError && /Another run/.test(posted.text), posted.text);
  assert.equal((await thread(id)).versions.length, 0, "the refused post wrote nothing");
  assert.equal((await r1.call("dashboard_open", { id })).isError, false, "the holder opens it again, renewing");

  const ended = await server.fetch("/mcp", { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "Mcp-Session-Id": r1.id, "Idempotency-Key": `end-${Date.now()}` } });
  assert.deepEqual([ended.status, await ended.json()], [200, { released: 1 }]);
  assert.equal((await r2.call("dashboard_open", { id })).isError, false, "an ended run's thread is free");
  assert.ok((await r1.call("dashboard_open", { id })).isError, "and now the second run holds it");
  const done = await r2.call("dashboard_post", { key: `claim-post-${Date.now()}-2`, id, page: page("Done", "Second run's page."), ask: "Two runs.", heard: "One wins." });
  assert.equal(done.isError, false, done.text);
  assert.equal(await claimedOn(r1), undefined, "a posted page lets the thread go");

  await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal((await r1.call("dashboard_open", { id })).isError, false, "a new press is a new round, for whichever run comes");
  const db = new DatabaseSync(server.db, { timeout: 5000 });
  try {
    db.prepare("UPDATE dashboard_claims SET until = ? WHERE task_id = ?").run(Date.now() - 1, id);
    assert.equal((await r2.call("dashboard_open", { id })).isError, false, "a lapsed lease is anyone's");
    const evs = db.prepare("SELECT event, json_extract(props,'$.took') AS took FROM events WHERE session = ? AND event IN ('dispatch_claim','dispatch_release') ORDER BY id").all(r1.id) as { event: string; took: string | null }[];
    assert.deepEqual(evs.map((e) => `${e.event}${e.took ? `:${e.took}` : ""}`), ["dispatch_claim:took", "dispatch_claim:renewed", "dispatch_release", "dispatch_claim:took"], "claims and releases are logged per run");
  } finally { db.close(); }
});


test("every page and line from Claude names its run, and the thread's history says which run took it and why", async () => {
  async function run(session?: string) {
    const init = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "initialize", params: { protocolVersion: "2025-06-18" } }) });
    const sid = init.headers.get("mcp-session-id") ?? "";
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Mcp-Session-Id": sid },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: { ...(session ? { session } : {}), ...args } } }) });
      const res = (await r.json()).result;
      return { text: res.content[0].text as string, isError: !!res.isError };
    };
    return { id: sid, call };
  }
  const one = await run("https://claude.ai/code/session_one"), two = await run();
  const id = await newThread("Who wrote this page?");
  await send(`/api/dashboard/tasks/${id}/send`, "POST", {});
  assert.ok((await one.call("dashboard_read", { task: id, as: "json", session: "javascript:alert(1)" })).isError, "a session is an https link");
  assert.equal((await one.call("dashboard_read", { task: id, as: "json" })).isError, false);
  assert.deepEqual((await thread(id)).run?.sessionUrl, "https://claude.ai/code/session_one", "Implementing names the run that has it, not the woken one");
  const v1 = await one.call("dashboard_apply", { key: `hist-${Date.now()}`, ops: [{ op: "post", id, page: page("v1", "Three options."), ask: "Who?", heard: "This run." }] });
  assert.equal(v1.isError, false, v1.text);
  assert.equal((await thread(id)).versions[0].run.sessionUrl, "https://claude.ai/code/session_one", "the page keeps its run after the claim goes");

  await send(`/api/dashboard/tasks/${id}/press`, "POST", { kind: "send" });
  assert.equal((await two.call("dashboard_open", { id })).isError, false);
  const db = new DatabaseSync(server.db, { timeout: 5000 });
  try { db.prepare("UPDATE dashboard_claims SET until = ? WHERE task_id = ?").run(Date.now() - 1, id); } finally { db.close(); }
  assert.equal((await one.call("dashboard_open", { id })).isError, false, "the first run takes it back once the lease lapses");
  const v2 = await one.call("dashboard_apply", { key: `hist-${Date.now()}-2`, ops: [{ op: "post", id, page: page("v2", "Built."), lands: "review", ask: "Who?", heard: "Built." }] });
  assert.equal(v2.isError, false, v2.text);
  await one.call("dashboard_apply", { key: `hist-${Date.now()}-3`, ops: [{ op: "move", id, to: "done", because: "merged" }] });

  const h = (await server.api(`/api/dashboard/tasks/${id}/history`)).body as { events: { kind: string; who: string; text: string; run: { sessionUrl: string | null } | null }[] };
  const line = (e: (typeof h.events)[number]) => `${e.who === "you" ? "you" : e.run?.sessionUrl ? "one" : "two"}: ${e.text}`;
  assert.deepEqual(h.events.map(line), [
    "you: Sent to Dispatch",
    "one: took it after your press",
    "one: posted v1 → Decide",
    "you: Send on v1",
    "two: took it after your press",
    "one: took it over from the run before, which had let it go",
    "one: posted v2 → Review",
    "one: Moved review → done by Claude: merged",
  ]);
  const arc = (await server.api("/api/dashboard/archive")).body as { tasks: { id: string; lastRun: { sessionUrl: string | null } | null }[] };
  assert.equal(arc.tasks.find((t) => t.id === id)?.lastRun?.sessionUrl, "https://claude.ai/code/session_one", "the Archive card names the last run");
  assert.equal((await server.api("/api/dashboard/tasks/t_nothing_here/history")).status, 400);
});

test("a screenshot pasted into a thread reaches the run as an image after its img: ref, in every way it reads the thread", async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const up = await server.api("/api/images", { method: "POST", body: JSON.stringify({ data: png }) });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const img = (up.body as { image: { id: string } }).image.id;
  const id = `t_${Math.random().toString(36).slice(2, 12)}`;
  const made = await send("/api/dashboard/tasks", "POST", { id, title: "The broken header", body: `It looks like this:\n\n![](img:${img})\n\nand this one is gone: ![](img:0123456789abcdef)` });
  assert.equal(made.status, 201, JSON.stringify(made.body));

  const raw = async (name: string, args: Record<string, unknown>) => {
    const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
    return (await r.json()).result as { content: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean };
  };
  for (const [name, args] of [["dashboard_open", { id }], ["dashboard_read", { task: id, as: "json" }], ["dashboard_read", { task: id }]] as const) {
    const r = await raw(name, args);
    assert.equal(r.isError, undefined, JSON.stringify(r));
    assert.deepEqual(r.content.slice(1).map((c) => c.type === "image" ? `${c.mimeType} ${c.data === png}` : c.text), [`img:${img}`, "image/png true"], `${name} ${JSON.stringify(args)}`);
    assert.match(r.content[0].text!, /The image pasted into this thread follows, after its img: ref\. No longer stored: img:0123456789abcdef\./);
  }
  const board = await raw("dashboard_read", {});
  assert.equal(board.content.length, 1, "the whole board stays text");
});
