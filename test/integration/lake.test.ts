// The lake's own routes, and the dashboard_apply ops that do the same for an agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LAKE_DAYS, type LakeState } from "../../shared/types/lake.ts";
import { useServer } from "../support/server.ts";

const server = useServer();
let k = 0, n = 0, token = "";
const send = (path: string, method: string, body?: unknown, headers: Record<string, string> = {}) => server.api(path, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json", "Idempotency-Key": `lake-${++k}-${Date.now()}`, ...headers },
});
const lake = async () => (await server.api("/api/lake")).body as LakeState;
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
async function call(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result;
  return { text: res.content[0].text as string, isError: !!res.isError };
}
const apply = (ops: unknown[]) => call("dashboard_apply", { key: `lake-${++k}-${Date.now()}`, ops });

test("a new room's lake has goals, each with its line, and nothing written; reading it writes nothing", async () => {
  const s = await lake();
  assert.ok(s.items.length > 10);
  assert.deepEqual(s.items.filter((i) => !i.line), []);
  assert.deepEqual([s.entries, s.hours, s.digest, s.texts.notes], [[], {}, null, { text: "", rev: 0 }]);
  assert.equal((await server.api("/api/register")).body.lake, false, "the room's Dashboard link stays where it was");
  assert.match(await (await server.fetch("/lake")).text(), /id="lake"/);
});

test("goals are changed, added, taken off and put back", async () => {
  assert.equal((await send("/api/lake/items/kind", "PUT", { line: "Bread for a neighbour" })).body.line, "Bread for a neighbour");
  assert.equal((await send("/api/lake/items/g_row", "PUT", { name: "  Row  out ", period: "week" })).body.name, "Row out");
  await send("/api/lake/items/film", "PUT", { gone: true });
  let s = await lake();
  assert.equal(s.items.find((i) => i.id === "kind")?.name, "One kindness", "a field not sent stays");
  assert.equal(s.items.filter((i) => i.period === "week").at(-1)?.id, "g_row");
  assert.ok(!s.items.some((i) => i.id === "film"));
  await send("/api/lake/items/film", "PUT", { gone: false });
  s = await lake();
  assert.ok(s.items.some((i) => i.id === "film"));
  assert.equal((await server.api("/api/register")).body.lake, true);
  for (const bad of [{ period: "year" }, { name: " " }, { shape: "castle" }, { name: "x".repeat(61) }]) assert.equal((await send("/api/lake/items/kind", "PUT", bad)).status, 400, JSON.stringify(bad));
  assert.equal((await send("/api/lake/items/g_none", "PUT", { line: "no name" })).status, 400);
});

test("a goal is lit once per id, for the day named, and taken back", async () => {
  const e = { id: "l_0123456789", item: "kind", day: day(0), text: "Bread" };
  assert.equal((await send("/api/lake/entries", "POST", e)).status, 201);
  await send("/api/lake/entries", "POST", { ...e, text: "sent again" });
  assert.deepEqual((await lake()).entries.map((x) => x.text), ["Bread"]);
  await send(`/api/lake/entries/${e.id}`, "DELETE");
  assert.deepEqual((await lake()).entries, []);
  assert.equal((await send("/api/lake/entries", "POST", { item: "nothing", day: day(0) })).status, 400);
  assert.equal((await send("/api/lake/entries", "POST", { item: "kind", day: "27 Dec" })).status, 400);
});

test("hours and texts are kept by day, and days older than the page can show are left out", async () => {
  await send(`/api/lake/hours/${day(1)}`, "PUT", { hours: 2.5 });
  await send(`/api/lake/hours/${day(LAKE_DAYS + 5)}`, "PUT", { hours: 4 });
  assert.deepEqual((await lake()).hours, { [day(1)]: 2.5 });
  assert.equal((await send(`/api/lake/hours/${day(1)}`, "PUT", { hours: 25 })).status, 400);
  const key = `day-${day(0)}`;
  assert.deepEqual((await send(`/api/lake/texts/${key}`, "PUT", { text: "Oil the gate" }, { "If-Match": '"0"' })).body, { text: "Oil the gate", rev: 1 });
  const stale = await send(`/api/lake/texts/${key}`, "PUT", { text: "Paint it" }, { "If-Match": '"0"' });
  assert.equal(stale.status, 409, "a copy that hasn't seen the text can't overwrite it");
  assert.equal((await lake()).texts[key].text, "Oil the gate");
  assert.equal((await send("/api/lake/texts/diary", "PUT", { text: "x" })).status, 400);
});

test("every write moves the room's revision, so the page can order what it reads", async () => {
  const rev = async () => Number((await server.fetch("/api/lake")).headers.get("X-Strata-Rev"));
  let was = await rev();
  for (const go of [() => send("/api/lake/items/kind", "PUT", { line: "again" }), () => send("/api/lake/entries", "POST", { item: "kind", day: day(0) }),
    () => send(`/api/lake/hours/${day(0)}`, "PUT", { hours: 1 }), () => send("/api/lake/texts/notes", "PUT", { text: "a line" })]) {
    await go();
    const is = await rev(); assert.ok(is > was); was = is;
  }
});

test("an agent reads the lake and adds a goal, a light and a line, and a bad op changes nothing", async () => {
  token = ((await server.api("/api/agent/tokens", { method: "POST", body: JSON.stringify({ name: "lake", write: true }) })).body as { token: string }).token;
  const done = await apply([{ op: "lake_goal", id: "swim", name: "Swim", period: "week", line: "Any water will do" }, { op: "lake_light", item: "swim", day: day(0), text: "The harbour" }, { op: "lake_note", list: "notes", text: "and\nanother" }]);
  assert.equal(done.isError, false, done.text);
  const s = await lake();
  assert.equal(s.entries.find((e) => e.item === "swim")?.text, "The harbour");
  assert.equal(s.texts.notes.text, "a line\nand another");
  const bad = await apply([{ op: "lake_goal", id: "swim", gone: true }, { op: "lake_light", item: "nothing", day: day(0) }]);
  assert.equal(bad.isError, true);
  assert.ok((await lake()).items.some((i) => i.id === "swim"), "all or nothing");
  const read = await call("dashboard_read", { lake: true });
  for (const said of ["swim", "Any water will do", "Oil the gate", "The harbour"]) assert.ok(read.text.includes(said), said);
});
