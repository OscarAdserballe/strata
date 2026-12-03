import { test } from "node:test";
import assert from "node:assert/strict";
import { sentenceAround } from "./sentence.ts";

const of = (text: string, at: number) => { const s = sentenceAround(text, at); return s && text.slice(s.start, s.end); };

test("a point in a paragraph gives the sentence it falls in", () => {
  const t = "Pooled OLS is consistent. Its SEs are wrong when a_i repeats. Clustering fixes them.";
  assert.equal(of(t, 0), "Pooled OLS is consistent.");
  assert.equal(of(t, 30), "Its SEs are wrong when a_i repeats.");
  assert.equal(of(t, t.length - 3), "Clustering fixes them.");
});

test("a line break ends a sentence, and a point on blank space moves on to the next words", () => {
  const t = "Panel data drill\n\n  Error correlation implies invalid SEs";
  assert.equal(of(t, 3), "Panel data drill");
  assert.equal(of(t, 17), "Error correlation implies invalid SEs");
});

test("a decimal or an initial inside a sentence doesn't end it; a run-on is cut at a word", () => {
  assert.equal(of("The estimate is 0.42 with SE 0.1, so it's significant.", 0), "The estimate is 0.42 with SE 0.1, so it's significant.");
  const long = "word ".repeat(100).trim();
  const s = sentenceAround(long, 0)!;
  assert.ok(s.end - s.start <= 280 && long[s.end] === " ", JSON.stringify(s));
});

test("blank text gives nothing", () => {
  assert.equal(sentenceAround("   \n ", 2), null);
  assert.equal(sentenceAround("", 0), null);
});
