// Cram's "asked & notes": every thread and note on a board, newest first, each where it was asked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.ts";
import { newBoard } from "./seed.ts";

const server = useServer();
const send = (method: string, path: string, body?: unknown) => server.api(path, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" },
});
const words = { id: "ak-00000002ab12cd34", start: 6, end: 16, quote: "beta gamma", page: null, rects: [], box: null };
interface T { id: string; kind: string; from: string; quote: string; kept: boolean; card: { id: string; course: string; front: string } | null; turns: { who: string; text: string }[] }

test("asked gathers card threads, words, chats and notes with their replies; cleared turns stay out", async () => {
  const board = await newBoard(server, { title: "Asked" });
  const { body: res } = await send("POST", `/api/boards/${board}/resources`, { filename: "iv.md", text: "Alpha beta gamma delta epsilon." });
  const deck = ((await server.api("/api/decks")).body.decks as { slug: string; total: number }[]).find((d) => d.total > 0)!.slug;
  assert.ok((await send("POST", `/api/boards/${board}/pairs`, { label: "iv", resourceId: res.id, deck })).status < 300);

  assert.equal((await send("POST", `/api/boards/${board}/chat`, { message: "Gone soon", here: { thread: null } })).status, 200);
  assert.equal((await send("DELETE", `/api/boards/${board}/messages`)).status, 200);
  assert.equal((await send("POST", `/api/boards/${board}/chat`, { message: "Why these two?", here: { thread: res.id }, ask: words })).status, 200);
  assert.equal((await send("POST", `/api/boards/${board}/chat`, { message: "And the page?", here: { thread: res.id } })).status, 200);
  const { body: mk } = await send("POST", `/api/boards/${board}/marks`, { resourceId: res.id, start: 0, end: 5, quote: "Alpha", note: "the instrument" });
  assert.equal((await send("POST", `/api/boards/${board}/marks/${mk.id}/replies`, { id: "mr-00000002ab12cd34", text: "and why" })).status, 201);
  const card = ((await server.api(`/api/decks/${deck}`)).body.cards as { id: string }[])[0].id;
  const turn = await server.fetch("/api/review/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ course: deck, card, message: "Explain this card" }) });
  assert.equal(turn.status, 200);
  await turn.text();
  assert.ok((await send("POST", `/api/decks/${deck}/keeps`, { add: [card] })).status < 300);

  const r = await server.api(`/api/boards/${board}/asked`);
  assert.equal(r.status, 200);
  const threads = r.body.threads as T[];
  const of = (kind: string) => threads.filter((t) => t.kind === kind);
  assert.deepEqual(threads.map((t) => t.kind).sort(), ["card", "note", "source", "words"], "the cleared board chat stays cleared");
  assert.equal(of("words")[0].quote, "beta gamma");
  assert.deepEqual(of("words")[0].turns.map((x) => x.who), ["you", "claude"]);
  assert.equal(of("source")[0].turns[0].text, "And the page?");
  assert.equal(of("words")[0].from, "iv", "grouped under the source's name");
  assert.deepEqual(of("note")[0].turns, [{ who: "you", text: "the instrument" }, { who: "you", text: "and why" }]);
  assert.equal(of("note")[0].quote, "Alpha");
  const c = of("card")[0];
  assert.deepEqual([c.card?.id, c.card?.course, !!c.card?.front], [card, deck, true]);
  assert.equal(c.turns[0].text, "Explain this card");
  assert.equal(c.kept, true, "a kept card's thread wears its star");

  assert.equal((await server.api("/api/boards/no-such-board/asked")).status, 404);
});
