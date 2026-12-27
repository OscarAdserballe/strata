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
  assert.match(html, /<title>hedging<\/title>/);
  assert.match(html, new RegExp(`data-base="/s/${token}/"`), "the reader finds everything under the link");
  assert.match(html, new RegExp(`<script type="module" src="/s/${token}/dist/share\\.js\\?v=`), "the room's own reader opens it");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, "no inline script, so the room's script policy holds");
  assert.equal(shell.headers.get("x-robots-tag"), "noindex");

  const said = await server.fetch(`/s/${token}/meta`);
  assert.deepEqual(await said.json(), { title: "hedging", filename: "hedging.md", kind: "text", primer: true, originUrl: null });
  const text = await server.fetch(`/s/${token}/source`);
  assert.equal(await text.text(), MD, "a markdown source's text, which the reader renders as the room does");

  const primer = await server.fetch(`/s/${token}/primer`);
  const drawn = await primer.text();
  assert.ok(drawn.startsWith(PAGE.replace("</body></html>", "")) && drawn.includes("<script>"), "the primer as drawn, with the bridge the reader frames it by");
  assert.match(primer.headers.get("content-security-policy") ?? "", /^sandbox allow-scripts/);
  assert.match(primer.headers.get("content-security-policy") ?? "", /connect-src 'none'/);
  assert.equal(primer.headers.get("x-frame-options"), null);

  const bundle = await server.fetch(`/s/${token}/dist/share.js`);
  assert.equal(bundle.status, 200, "the reader's code comes with the link");
  assert.match(bundle.headers.get("content-type") ?? "", /javascript/);
  assert.equal((await server.fetch(`/s/${token}/pdf.worker.min.js`)).status, 200);
  assert.equal((await server.fetch(`/s/${token}/dist/..%2Fpackage.json`)).status, 404, "nothing outside the bundle");

  const back = await server.api(`/api/boards/${board}/resources/${rid}/share`, { method: "DELETE", headers: key() });
  assert.equal(back.status, 200);
  assert.equal((await meta(board, rid)).share, undefined);
  const closed = await server.fetch(`/s/${token}`);
  assert.equal(closed.status, 404);
  assert.match(await closed.text(), /doesn’t work/);
  assert.equal((await server.fetch(`/s/${token}/primer`)).status, 404);
  assert.equal((await server.fetch(`/s/${token}/meta`)).status, 404);
  assert.equal((await server.fetch(`/s/${token}/dist/share.js`)).status, 404, "the reader's code closes with the link");

  const again = await server.api(`/api/boards/${board}/resources/${rid}/share`, { method: "POST", headers: key() });
  assert.notEqual(again.body.token, token, "sharing again makes a new link; the old one stays closed");
  await server.api(`/api/boards/${board}/resources/${rid}`, { method: "DELETE", headers: key() });
  assert.equal((await server.fetch(`/s/${again.body.token}`)).status, 404, "a deleted source takes its link with it");
});

test("a shared PDF is never cached, so a revision or a taken-back link reaches the coworker", async () => {
  const board = await newBoard(server, { title: "Rates" });
  const bytes = Buffer.from("%PDF-1.4\nshared for now");
  const made = await server.api(`/api/boards/${board}/resources`, { method: "POST", headers: key(), body: JSON.stringify({ filename: "hedging.pdf", base64: bytes.toString("base64") }) });
  const { body } = await server.api(`/api/boards/${board}/resources/${made.body.id}/share`, { method: "POST", headers: key() });
  const pdf = await server.fetch(`/s/${body.token}/source`);
  assert.equal(pdf.status, 200);
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), bytes);
  assert.equal(pdf.headers.get("cache-control"), "no-store");
  await server.api(`/api/boards/${board}/resources/${made.body.id}/share`, { method: "DELETE", headers: key() });
  assert.equal((await server.fetch(`/s/${body.token}/source`)).status, 404);
});
