import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrations.ts";

test("dashboard bodies are put in parts once: body and quote become Context, source and links become Sources", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const add = db.prepare("INSERT INTO dashboard_tasks (id,title,body,state,links,created_from,created_at,updated_at) VALUES (?,?,?,?,?,?,0,0)");
  add.run("t_old00001", "Tomato yield", "Two crates a week.", "you",
    JSON.stringify([{ kind: "notion", ref: "Allotment brainstorm", url: "https://app.notion.com/p/1" }]),
    JSON.stringify({ source: "Notion · Allotment brainstorm · 23 Oct", url: "https://app.notion.com/p/1", quote: "the beds never catch up" }));
  add.run("t_old00002", "Mine", "", "you", "[]", JSON.stringify({ source: "You" }));
  add.run("t_new00001", "Parted", "## Context\nAlready in parts.", "you", "[]", null);
  db.prepare("INSERT INTO dashboard_inbox (id,kind,item,at) VALUES (?,?,?,0)").run("in_old0001", "task",
    JSON.stringify({ kind: "task", title: "Reply to Mara", body: "Asked in #beds.", from: { source: "Slack · #beds · 24 Oct" }, links: [] }));
  migrate(db);
  migrate(db);
  const body = (id: string) => (db.prepare("SELECT body FROM dashboard_tasks WHERE id = ?").get(id) as { body: string }).body;
  assert.equal(body("t_old00001"), "## Context\nTwo crates a week.\n\n> “the beds never catch up”\n\n## Sources\n- Notion · Allotment brainstorm · 23 Oct <https://app.notion.com/p/1>\n- notion: Allotment brainstorm");
  assert.equal(body("t_old00002"), "", "an empty task of your own stays empty");
  assert.equal(body("t_new00001"), "## Context\nAlready in parts.");
  const item = JSON.parse((db.prepare("SELECT item FROM dashboard_inbox WHERE id = 'in_old0001'").get() as { item: string }).item);
  assert.equal(item.body, "## Context\nAsked in #beds.\n\n## Sources\n- Slack · #beds · 24 Oct");
});

test("existing dashboard tasks get an area from their source once; one already set stays", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const add = db.prepare("INSERT INTO dashboard_tasks (id,title,body,state,links,created_from,created_at,updated_at,area) VALUES (?,?,?,?,?,?,0,0,?)");
  add.run("t_a1", "Gate", "", "you", "[]", JSON.stringify({ source: "Notion · Irrigation design review · 22 Oct" }), null);
  add.run("t_a2", "Flights", "", "you", "[]", JSON.stringify({ source: "Notion · Personal brain dump · 22 Oct" }), null);
  add.run("t_a3", "Frost", "", "you", "[]", JSON.stringify({ source: "Slack · #frost-watch · 24 Oct" }), null);
  add.run("t_a4", "Chosen", "", "you", "[]", JSON.stringify({ source: "Slack · #beds" }), "personal");
  migrate(db);
  const area = (id: string) => (db.prepare("SELECT area FROM dashboard_tasks WHERE id = ?").get(id) as { area: string }).area;
  assert.deepEqual(["t_a1", "t_a2", "t_a3", "t_a4"].map(area), ["work", "personal", "work", "personal"]);
});

test("existing dashboard tasks get a stage once: open and pinned ones go to to-do with no morning pick, Claude's to review", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const add = db.prepare("INSERT INTO dashboard_tasks (id,title,body,state,links,created_at,updated_at,pinned_at,stage) VALUES (?,?,?,?,'[]',0,0,?,?)");
  add.run("t_s1", "Open", "", "you", null, null);
  add.run("t_s2", "Pinned", "", "you", 5, null);
  add.run("t_s3", "With Claude", "", "claude", null, null);
  add.run("t_s4", "Parked", "", "later", null, null);
  add.run("t_s5", "Finished", "", "done", 7, null);
  add.run("t_s6", "Already staged", "", "you", null, "thinking");
  migrate(db);
  migrate(db);
  const row = (id: string) => ({ ...(db.prepare("SELECT stage, morning_at FROM dashboard_tasks WHERE id = ?").get(id) as { stage: string; morning_at: number | null }) });
  assert.deepEqual(["t_s1", "t_s2", "t_s3", "t_s4", "t_s5", "t_s6"].map(row), [
    { stage: "todo", morning_at: null }, { stage: "todo", morning_at: null }, { stage: "review", morning_at: null },
    { stage: "todo", morning_at: null }, { stage: "done", morning_at: null }, { stage: "thinking", morning_at: null },
  ]);
});

test("a thread left in the backlog or picked for tomorrow morning is in to-do after the migration, with no pick", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const add = db.prepare("INSERT INTO dashboard_tasks (id,title,body,state,links,created_at,updated_at,pinned_at,stage,morning_at) VALUES (?,?,?,'you','[]',0,0,?,?,?)");
  add.run("t_b1", "Kept for later", "", null, "backlog", null);
  add.run("t_b2", "Picked", "", 9, "todo", 9);
  add.run("t_b3", "Thinking", "", null, "thinking", null);
  migrate(db);
  const row = (id: string) => ({ ...(db.prepare("SELECT stage, morning_at, pinned_at FROM dashboard_tasks WHERE id = ?").get(id) as object) });
  assert.deepEqual(["t_b1", "t_b2", "t_b3"].map(row), [
    { stage: "todo", morning_at: null, pinned_at: null }, { stage: "todo", morning_at: null, pinned_at: null }, { stage: "thinking", morning_at: null, pinned_at: null },
  ]);
});

test("the inbox is gone: each item still waiting becomes a thread sent to Dispatch, once; handled ones stay history", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const add = db.prepare("INSERT INTO dashboard_inbox (id,kind,item,at,handled_at,outcome) VALUES (?,?,?,?,?,?)");
  add.run("in_wait0001", "task", JSON.stringify({ kind: "task", title: "Reply to Mara", body: "Asked in #beds.", area: "work", from: { source: "Slack · #beds" }, links: [{ kind: "slack", ref: "#beds" }] }), 5, null, null);
  add.run("in_wait0002", "update", JSON.stringify({ kind: "update", text: "Seed count first.\nThen the rota." }), 6, null, null);
  add.run("in_gone0001", "task", JSON.stringify({ kind: "task", title: "Dropped already" }), 1, 2, "dropped");
  migrate(db);
  migrate(db);
  const threads = db.prepare("SELECT id, title, body, stage, area, links, created_at FROM dashboard_tasks ORDER BY created_at").all() as Record<string, unknown>[];
  assert.deepEqual(threads.map((t) => [t.id, t.title, t.stage, t.area]), [["t_wait0001", "Reply to Mara", "implementing", "work"], ["t_wait0002", "Seed count first.", "implementing", "personal"]]);
  assert.equal(threads[0].created_at, 5, "a thread keeps when its item came in");
  assert.deepEqual(JSON.parse(String(threads[0].links)), [{ kind: "slack", ref: "#beds" }]);
  assert.deepEqual(db.prepare("SELECT task_id, kind, stage FROM dashboard_presses ORDER BY task_id").all().map((r) => ({ ...r })), [
    { task_id: "t_wait0001", kind: "send", stage: "todo" }, { task_id: "t_wait0002", kind: "send", stage: "todo" }], "each is sent, so Dispatch shows it as waiting on a run");
  assert.deepEqual(db.prepare("SELECT id, outcome, result_id FROM dashboard_inbox ORDER BY id").all().map((r) => ({ ...r })), [
    { id: "in_gone0001", outcome: "dropped", result_id: null }, { id: "in_wait0001", outcome: "kept", result_id: "t_wait0001" }, { id: "in_wait0002", outcome: "kept", result_id: "t_wait0002" }]);
});

test("a primer linked without a place on the board gets one, once; one that has a place keeps it", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  db.exec("DELETE FROM settings WHERE key = 'primer-places'");
  const source = db.prepare("INSERT INTO resources (id,board_id,filename,kind,created_at) VALUES (?,'b1',?,'html',0)");
  for (const [id, name] of [["r-paper", "paper.pdf"], ["r-new", "Primer.html"], ["r-two", "Other.pdf"], ["r-had", "Had.html"]]) source.run(id, name);
  db.exec("INSERT INTO pairs (id,board_id,label,resource_id,ord) VALUES ('pr-had','b1','Had','r-had',4)");
  db.exec("INSERT INTO primers (resource_id,board_id,primer_id) VALUES ('r-paper','b1','r-new'),('r-two','b1','r-had')");
  migrate(db);
  const places = () => db.prepare("SELECT resource_id, label, ord, section_id IS NOT NULL AS sectioned FROM pairs ORDER BY ord").all().map((r) => ({ ...r }));
  const want = [{ resource_id: "r-had", label: "Had", ord: 4, sectioned: 1 }, { resource_id: "r-new", label: "Primer", ord: 5, sectioned: 1 }];
  assert.deepEqual(places(), want);
  db.exec("DELETE FROM pairs WHERE resource_id = 'r-new'");
  migrate(db);
  assert.equal(places().length, 1, "a place taken off later stays off");
});
