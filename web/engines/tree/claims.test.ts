import { test } from "node:test";
import assert from "node:assert/strict";
import { claimAt, claimOn, flatClaims, notesByClaim } from "./claims.ts";

const nodes = [{ id: "n1", label: "root", anchor: "section-i-p1", children: [
  { id: "n1.1", label: "a", anchor: 'p. 7 · quote: "routine problems stay on the floor"' },
  { id: "n1.2", label: "b", anchor: "section-iii-a-p13", excerpt: "all layers learn equal intervals of problems" },
  { id: "n1.3", label: "c", anchor: "section-iii-a-p13", excerpt: "spans of control are constant across layers" },
] }];
const flat = flatClaims(nodes);

test("a claim's place is its page and words, from a quote anchor or a slug that ends in its page", () => {
  assert.deepEqual(claimAt(flat[1]), { page: 7, quote: "routine problems stay on the floor" });
  assert.deepEqual(claimAt(flat[2]), { page: 13, quote: "all layers learn equal intervals of problems" });
  assert.deepEqual(claimAt({ anchor: "", excerpt: undefined }), { page: null, quote: null });
});

test("the claim being read is the last to start by the page in view", () => {
  assert.equal(claimOn(flat, 6), "n1");
  assert.equal(claimOn(flat, 12), "n1.1");
  assert.equal(claimOn(flat, 40), "n1.2");
  assert.equal(claimOn(flat, 0), null);
});

test("a note sits under the claim whose words it is on, else the first on its page, and a bare highlight nowhere", () => {
  const mark = (id: string, page: number, quote: string, note: string | null = "x") => ({ id, page, quote, note });
  const by = notesByClaim(flat, [
    mark("m1", 13, "Spans of control are constant"), mark("m2", 13, "something else entirely"),
    mark("m3", 7, "routine problems", null), mark("m4", 30, "no claim here"),
  ]);
  assert.deepEqual([...by].map(([k, v]) => [k, v.map((m) => m.id)]), [["n1.3", ["m1"]], ["n1.2", ["m2"]]]);
});
