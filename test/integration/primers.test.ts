// A primer end to end: the reader asks, the routine finds the ask, draws a page and links it, and the reader sees both doors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.ts";
import { addMarkdown, MD, newBoard } from "./seed.ts";

const server = useServer();
let n = 0;
const PAGE = '<!doctype html><html><body><h1 data-strata-id="answer">Duration hedging, in one picture</h1><script>document.title = "x";</script></body></html>';

async function tool(token: string, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const r = await server.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const body = await r.json();
  return { text: body.result.content[0].text as string, isError: !!body.result.isError };
}
const PLAN = { question: "How does a bank hedge a bond book against rate moves?",
  threads: [{ name: "Duration", gist: "How far a price moves when rates do.", where: "§1" }, { name: "The hedge", gist: "Shorting futures of matched duration." }],
  results: [{ claim: "A duration-matched short leaves only convexity exposed.", where: "§3" }], watch: ["DV01", "convexity"] };
const meta = async (board: string, rid: string) =>
  ((await server.api(`/api/boards/${board}`)).body.resources as { id: string; primer?: { id: string | null; askedAt: number | null; plan?: unknown }; primerOf?: string }[]).find((r) => r.id === rid)!;

test("the reader asks for a primer, the routine draws it, and each page opens the other", async () => {
  const token = ((await server.api("/api/agent/tokens", { method: "POST", body: JSON.stringify({ name: "routine", write: true }) })).body as { token: string }).token;
  const board = await newBoard(server, { title: "Rates" });
  const rid = await addMarkdown(server, board, "hedging.md", MD);
  assert.equal((await meta(board, rid)).primer, undefined, "no primer until one is asked for");

  const asked = await server.api(`/api/boards/${board}/resources/${rid}/primer`, { method: "POST", headers: { "Idempotency-Key": "primer-ask-0001" } });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal((await meta(board, rid)).primer?.id, null);
  assert.ok((await meta(board, rid)).primer?.askedAt);

  const who = await tool(token, "whoami", {});
  assert.match(who.text, /## Primers asked for/);
  assert.ok(who.text.includes(`src_${rid} "hedging"`), who.text);
  assert.match((await tool(token, "get_context", { id: `src_${rid}` })).text, /primer: none yet · asked for/);
  assert.doesNotMatch((await tool(token, "get_guide", { topic: "primer" })).text, /<!doctype html>/i, "a brief, not a template");

  const pid = await addMarkdown(server, board, "Primer · hedging.html", PAGE);
  const unread = await tool(token, "apply", { board, key: "primer-link-unrd", ops: [{ op: "set_primer", source: `src_${rid}`, primer: `src_${pid}`, plan: PLAN }] });
  assert.ok(unread.isError && /set_primer needs the receipt from get_guide/.test(unread.text) && unread.text.includes("## primer"), "a primer from an agent that skipped the guide is refused, and the refusal is the guide");
  const guide = /Receipt: (primer-[0-9a-f]{8})\./.exec((await tool(token, "get_guide", { topic: "primer" })).text)?.[1];
  assert.ok(guide, "the primer guide ends with its receipt");
  assert.ok(unread.text.includes(`guide: "${guide}"`));
  const wrong = await tool(token, "apply", { board, key: "primer-link-bad1", ops: [{ op: "set_primer", guide, source: `src_${pid}`, primer: `src_${rid}`, plan: PLAN }] });
  assert.ok(wrong.isError && /not an HTML page/.test(wrong.text), wrong.text);
  const planless = await tool(token, "apply", { board, key: "primer-link-nopl", ops: [{ op: "set_primer", guide, source: `src_${rid}`, primer: `src_${pid}` }] });
  assert.ok(planless.isError && /plan is required/.test(planless.text), "the page comes with the plan it was drawn from");
  const linked = await tool(token, "apply", { board, key: "primer-link-0001", ops: [{ op: "set_primer", guide, source: `src_${rid}`, primer: `src_${pid}`, plan: PLAN }] });
  assert.equal(linked.isError, false, linked.text);

  assert.deepEqual((await meta(board, rid)).primer, { id: pid, askedAt: null, plan: PLAN }, "linking clears the ask and keeps the plan");
  assert.match((await tool(token, "get_context", { id: `src_${rid}` })).text, /primer plan: How does a bank hedge .* threads: Duration; The hedge/);
  assert.equal((await meta(board, pid)).primerOf, rid);
  const pairs = async () => ((await server.api(`/api/boards/${board}`)).body.pairs as { resourceId: string }[]).filter((p) => p.resourceId === pid).length;
  assert.equal(await pairs(), 1, "a primer has its place on the board, as every source does");
  const again = await tool(token, "apply", { board, key: "primer-link-0002", ops: [{ op: "set_primer", guide, source: `src_${rid}`, primer: `src_${pid}`, plan: PLAN }] });
  assert.equal(again.isError, false, again.text);
  assert.equal(await pairs(), 1, "linking it again adds no second one");
  assert.doesNotMatch((await tool(token, "whoami", {})).text, /Primers asked for/);
  const self = await server.api(`/api/boards/${board}/resources/${pid}/primer`, { method: "POST", headers: { "Idempotency-Key": "primer-ask-0002" } });
  assert.equal(self.status, 422, "a primer has no primer of its own");

  await server.api(`/api/boards/${board}/resources/${pid}`, { method: "DELETE", headers: { "Idempotency-Key": "primer-del-00001" } });
  assert.equal((await meta(board, rid)).primer, undefined, "deleting the page drops the link");
});
