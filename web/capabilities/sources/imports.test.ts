import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { STUCK_MS } from "../../../shared/imports/import-status.ts";

Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: {
  get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null,
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
} });

type Row = { id: string; stage: string; error: string | null; received: number; size: number };
const rows = new Map<string, Row>();
let down = false;
let hold: Promise<void> | null = null;
const calls: string[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = String(input instanceof Request ? input.url : input);
  calls.push(`${init?.method ?? "GET"} ${path}`);
  if (down) return Response.json({ error: "room down" }, { status: 503 });
  if (init?.method === "POST" && path.endsWith("/api/imports")) await hold;
  const id = /imports\/([^/?]+)/.exec(path)?.[1] ?? (JSON.parse(String(init?.body)) as { id: string }).id;
  if (!rows.has(id)) rows.set(id, { id, stage: "uploading", error: null, received: 0, size: 4 });
  const row = rows.get(id)!;
  if (path.includes("/bytes")) row.received = 4;
  if (path.endsWith("/complete")) row.stage = "stored";
  return Response.json({ import: row, chunkBytes: 1024 });
}) as typeof fetch;

mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
const { addImports, cancelUpload, localImports, resumeImport, subscribeImports } = await import("./imports.ts");
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };
const pass = async (ms: number) => { for (let at = 0; at < ms; at += 2000) { mock.timers.tick(2000); await settle(); } };
subscribeImports(() => {});

test("an upload the room ended while this browser was away is sent again, once, as a new import", async () => {
  down = true;
  await addImports([new File(["abcd"], "book.pdf")], "b"); await settle();
  const [{ id }] = localImports();
  rows.set(id, { id, stage: "cancelled", error: "No more of the file arrived for 30 minutes.", received: 0, size: 4 });
  down = false;
  resumeImport(id); await settle(); await pass(6000);
  assert.equal(rows.get(`${id}r`)?.stage, "stored");
  assert.deepEqual(localImports(), []);
});

test("an upload cancelled by hand is not sent again", async () => {
  down = true;
  await addImports([new File(["abcd"], "unwanted.pdf")], "b"); await settle();
  const [{ id }] = localImports();
  rows.set(id, { id, stage: "cancelled", error: null, received: 0, size: 4 });
  down = false;
  resumeImport(id); await settle(); await pass(6000);
  assert.equal(rows.has(`${id}r`), false);
  assert.deepEqual(localImports(), []);
});

test("cancelling an ended upload as it is about to be sent again wins", async () => {
  down = true;
  await addImports([new File(["abcd"], "changed-my-mind.pdf")], "b"); await settle();
  const [{ id }] = localImports();
  rows.set(id, { id, stage: "cancelled", error: "No more of the file arrived for 30 minutes.", received: 0, size: 4 });
  down = false;
  let release!: () => void;
  hold = new Promise((r) => { release = r; });
  resumeImport(id); await settle();
  const cancelled = cancelUpload(id);
  release(); hold = null;
  await cancelled; await pass(6000);
  assert.equal(rows.has(`${id}r`), false);
  assert.deepEqual(localImports(), []);
});

test("an upload that gave up stays for half an hour, gets one last try, then leaves", async () => {
  down = true;
  await addImports([new File(["abcd"], "stuck.pdf")], "b"); await settle();
  await pass(90_000);
  assert.equal(localImports()[0].retryAt, Number.MAX_SAFE_INTEGER, "it gave up");
  await pass(STUCK_MS - 120_000);
  assert.equal(localImports().length, 1, "still there before the half hour");
  const before = calls.length;
  await pass(180_000);
  assert.ok(calls.length > before, "it was tried again");
  assert.deepEqual(localImports(), []);
});

test("the last try succeeds when the room is back", async () => {
  down = true;
  await addImports([new File(["abcd"], "late.pdf")], "b"); await settle();
  await pass(90_000);
  const [{ id }] = localImports();
  down = false;
  await pass(STUCK_MS + 10_000);
  assert.equal(rows.get(id)?.stage, "stored");
  assert.deepEqual(localImports(), []);
});
