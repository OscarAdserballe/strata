import { test } from "node:test";
import assert from "node:assert/strict";
import { actFor, notesOnlyMode } from "./mode.ts";

const all = { ask: true, card: true };

test("Read offers the menu", () => assert.equal(actFor("read", all), null));
test("the other modes act at once", () => {
  for (const m of ["highlight", "note", "ask", "card"] as const) assert.equal(actFor(m, all), m);
});
test("where asks or cards are off, those modes offer the menu instead", () => {
  assert.equal(actFor("ask", { ask: false, card: true }), null);
  assert.equal(actFor("card", { ask: true, card: false }), null);
  assert.equal(actFor("note", { ask: false, card: false }), "note");
});
test("a notes-only page keeps Read, Highlight and Note, and takes Ask or Card as Note", () => {
  assert.deepEqual((["read", "highlight", "note", "ask", "card"] as const).map(notesOnlyMode), ["read", "highlight", "note", "note", "note"]);
  assert.equal(actFor(notesOnlyMode("read"), { ask: false, card: false }), null);
});
