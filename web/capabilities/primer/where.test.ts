import { test } from "node:test";
import assert from "node:assert/strict";
import { holds, labelOf, lanesOf, pagesOf } from "./where.ts";

test("a plan's where reads as the pages it names", () => {
  assert.deepEqual(pagesOf("p. 20 (Proposition i)"), { from: 20, to: 20 });
  assert.deepEqual(pagesOf("pp. 17–20"), { from: 17, to: 20 });
  assert.deepEqual(pagesOf("pp. 19-20 (Proposition ii–iii)"), { from: 19, to: 20 });
  assert.deepEqual(pagesOf("§3.2"), null);
  assert.deepEqual(pagesOf(undefined), null);
  assert.deepEqual(pagesOf("pp. 9–3"), { from: 9, to: 9 });
});

test("the label is what the parentheses name", () => {
  assert.equal(labelOf("p. 28 (Theorem 4, Corollary)"), "Theorem 4, Corollary");
  assert.equal(labelOf("pp. 6–9"), "");
});

test("a span holds the pages between its ends", () => {
  assert.equal(holds({ from: 17, to: 20 }, 20), true);
  assert.equal(holds({ from: 17, to: 20 }, 21), false);
  assert.equal(holds(null, 1), false);
});

test("overlapping threads take lanes of their own on the rail", () => {
  assert.deepEqual(lanesOf([{ from: 6, to: 9 }, { from: 11, to: 13 }, { from: 13, to: 16 }, null, { from: 17, to: 20 }]), [0, 0, 1, -1, 0]);
});
