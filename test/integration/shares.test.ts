// A share link end to end: the reader makes one, a coworker opens the source and its primer with it, and taking it back closes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { useServer } from "../support/server.ts";
import { addMarkdown, MD, newBoard } from "./seed.ts";

const server = useServer();
let k = 0;
const key = () => ({ "Idempotency-Key": `share-key-${String(++k).padStart(6, "0")}` });
const PAGE = '<!doctype html><html><body><h1>Duration hedging, in one picture</h1></body></html>';
const meta = async (board: string, rid: string) =>
  ((await server.api(`/api/boards/${board}`)).body.resources as { id: string; share?: string }[]).find((r) => r.id === rid)!;

test("a share link opens one source and its primer, read-only, until it is taken back", async () => {
  const board = await newBoard(server, { title: "Rates" });
  const rid = await addMarkdown(server, board, "hedging.md", MD);
  const pid = await addMarkdown(server, board, "Primer · hedging.html", PAGE);
  const db = new DatabaseSync(server.db);
  db.prepare("INSERT INTO primers (resource_id,board_id,primer_id,built_at) VALUES (?,?,?,1)").run(rid, board, pid);
  db.close();
  assert.equal((await meta(board, rid)).share, undefined, "nothing is shared until the reader asks");

  const made = await server.api(`/api/boards/${board}/resources/${rid}/share`, { method: "POST", headers: key() });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const token = made.body.token as string;
  assert.match(token, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(made.body.path, `/s/${token}`);
  assert.equal((await meta(board, rid)).share, token, "the board's state says the source is shared");
  const fromPrimer = await server.api(`/api/boards/${board}/resources/${pid}/share`, { method: "POST", headers: key() });
  assert.equal(fromPrimer.body.token, token, "sharing the primer shares its source, under the same link");

  const shell = await server.fetch(`/s/${token}`);
  assert.equal(shell.status, 200);
  const html = await shell.text();
  assert.match(html, /<h1>hedging<\/h1>/);
  assert.match(html, new RegExp(`<iframe title="primer" src="/s/${token}/primer">`), "the primer opens first");
  assert.match(html, /shared from Strata · read-only/);
  assert.equal(shell.headers.get("x-robots-tag"), "noindex");
  const paper = await (await server.fetch(`/s/${token}?view=paper`)).text();
  assert.ok(paper.includes('class="prose"') && !paper.includes("<iframe"), "a markdown source is shown as its text");

  const primer = await server.fetch(`/s/${token}/primer`);
  assert.equal(await primer.text(), PAGE, "the primer as drawn, without the room's bridge");
  assert.match(primer.headers.get("content-security-policy") ?? "", /^sandbox allow-scripts/);
  assert.match(primer.headers.get("content-security-policy") ?? "", /connect-src 'none'/);
  assert.equal(primer.headers.get("x-frame-options"), null);
  assert.equal((await server.fetch(`/s/${token}/source`)).status, 404, "a markdown source has no frame of its own");

  const back = await server.api(`/api/boards/${board}/resources/${rid}/share`, { method: "DELETE", headers: key() });
  assert.equal(back.status, 200);
  assert.equal((await meta(board, rid)).share, undefined);
  const closed = await server.fetch(`/s/${token}`);
  assert.equal(closed.status, 404);
  assert.match(await closed.text(), /taken back/);
  assert.equal((await server.fetch(`/s/${token}/primer`)).status, 404);

  const again = await server.api(`/api/boards/${board}/resources/${rid}/share`, { method: "POST", headers: key() });
  assert.notEqual(again.body.token, token, "sharing again makes a new link; the old one stays closed");
  await server.api(`/api/boards/${board}/resources/${rid}`, { method: "DELETE", headers: key() });
  assert.equal((await server.fetch(`/s/${again.body.token}`)).status, 404, "a deleted source takes its link with it");
});
