import { test } from "node:test";
import assert from "node:assert/strict";
import { mathKey, mathOf } from "./view.ts";

const fake = (tex: string, display: boolean) => `<math${display ? ' display="block"' : ""}>${tex}</math>`;

test("every formula in a live page's answer is typeset once, inline and display, whatever delimiters the model used", () => {
  const m = mathOf(["Clustering by $i$ forms $s_i = \\sum_t x_{it}$:\n\n$$B = \\sum_i s_i s_i'$$", "again $i$ and \\(t \\neq s\\)"], fake)!;
  assert.deepEqual(Object.keys(m).sort(), [mathKey("B = \\sum_i s_i s_i'", true), mathKey("i", false), mathKey("s_i = \\sum_t x_{it}", false), mathKey("t \\neq s", false)].sort());
  assert.equal(m[mathKey("B = \\sum_i s_i s_i'", true)], `<math display="block">B = \\sum_i s_i s_i'</math>`);
});

test("prose with prices is left alone, and nothing is typeset until KaTeX has loaded", () => {
  assert.deepEqual(mathOf(["it costs $5 and $10"], fake), {});
  assert.equal(mathOf(["$x$"], () => null), null);
});
