import { test } from "node:test";
import assert from "node:assert/strict";
import { type Glide, HELD, glide } from "./glide.ts";

const run = (events: [at: number, by: number][]) => {
  let held: Glide = HELD;
  const steps: number[] = [];
  for (const [at, by] of events) { const r = glide(held, by, 10_000 + at); held = r.held; if (r.step) steps.push(r.step); }
  return steps;
};
const push = (from: number, sign = 1): [number, number][] => [4, 20, 60, 90, 70, 50, 35, 25, 15, 10, 6, 4, 2, 1].map((d, i) => [from + i * 16, sign * d]);

test("one push of a trackpad, glide and all, is one step", () => {
  assert.deepEqual(run(push(0)), [1]);
});
test("a push after a pause steps again, either way", () => {
  assert.deepEqual(run([...push(0), ...push(600), ...push(1200, -1)]), [1, 1, -1]);
});
test("a new push inside a long glide steps once the first has had time to land", () => {
  const long: [number, number][] = Array.from({ length: 60 }, (_, i) => [i * 16, Math.max(1, 90 - i * 2)]);
  assert.deepEqual(run(long), [1]);
  assert.deepEqual(run([...long, ...push(960)]), [1, 1]);
});
test("a mouse wheel's notches step one part each when they come apart", () => {
  assert.deepEqual(run([[0, 100], [400, 100], [800, 100]]), [1, 1, 1]);
});
test("a touch too light to mean it does nothing", () => {
  assert.deepEqual(run([[0, 4], [16, 6], [400, 5]]), []);
});
