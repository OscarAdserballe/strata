import { test } from "node:test";
import assert from "node:assert/strict";
import type { LakeItem, LakeState } from "../../../shared/types/lake.ts";
import { dayOf, doneOf, fourthFriday, lightOf, parts, phaseOf, shift, since } from "./when.ts";
import { nudges, quarter, seenFrom } from "./state.ts";

const goal = (id: string, period: LakeItem["period"], ord = 10): LakeItem => ({ id, name: id, line: "", period, shape: "cabin", ord, stage: null });
const state = (o: Partial<LakeState>): LakeState => ({ items: [], entries: [], hours: {}, texts: {}, digest: null, reviewed: [], ...o });
const did = (item: string, day: string) => ({ id: `l_${item}${day}`, item, day, at: 0, text: "" });

test("the day turns at four in the morning, and its parts follow the clock", () => {
  assert.equal(dayOf(new Date(2026, 11, 28, 3, 59)), "2026-12-27");
  assert.equal(dayOf(new Date(2026, 11, 28, 4, 0)), "2026-12-28");
  assert.deepEqual([3, 4, 11, 12, 17, 18, 23].map((h) => phaseOf(new Date(2026, 11, 28, h))), ["eve", "am", "am", "pm", "pm", "eve", "eve"]);
  assert.equal(shift("2026-03-01", -1), "2026-02-28");
});

test("a day's window goes out in the morning; a week's and a month's run down, and never below dark", () => {
  assert.deepEqual([0, 1].map((n) => lightOf(goal("a", "day"), n)), [1, 0]);
  assert.ok(Math.abs(lightOf(goal("a", "week"), 3) - 4 / 7) < 1e-9);
  assert.equal(lightOf(goal("a", "month"), 15), .5);
  assert.equal(lightOf(goal("a", "month"), 90), 0);
  assert.equal(lightOf(goal("a", "week"), null), 0);
});

test("hours light the deep work, a graded card lights the flashcards, and a past day doesn't see what came after", () => {
  const s = state({ hours: { "2026-12-27": 2 }, reviewed: [Math.floor(new Date(2026, 11, 28, 1).getTime() / 3_600_000)], entries: [did("kind", "2026-12-27")] }), done = doneOf(s);
  assert.equal(since(s, done, goal("deep", "day"), "2026-12-27"), 0);
  assert.equal(since(s, done, goal("deep", "day"), "2026-12-28"), null);
  assert.equal(since(s, done, goal("cards", "day"), "2026-12-27"), 0, "one in the morning is still the day before");
  assert.equal(since(s, done, goal("cards", "day"), "2026-12-28"), null);
  assert.equal(since(s, done, goal("kind", "week"), "2026-12-26"), null);
  assert.equal(since(s, done, goal("kind", "week"), "2026-12-29"), 2);
});

test("the fourth Friday is this month's until it has passed", () => {
  assert.equal(fourthFriday("2026-12-24"), "2026-12-25");
  assert.equal(fourthFriday("2026-12-25"), "2026-12-25");
  assert.equal(fourthFriday("2026-12-26"), "2027-01-22");
});

test("the first line stands alone, and a long opening line is cut after its first sentence", () => {
  assert.equal(parts("  \n"), null);
  assert.deepEqual(parts("Oil the gate\n\nThen the latch"), { head: "Oil the gate", rest: ["Then the latch"] });
  const long = `Oil the gate. ${"And look at the hinge while you are there, ".repeat(4)}`;
  assert.equal(parts(long)?.head, "Oil the gate.");
  assert.equal(parts(long)?.rest.length, 1);
});

test("what has waited longest is offered first, and what was just done is not", () => {
  const items = [goal("film", "month"), goal("kind", "week"), goal("book", "month"), goal("write", "day")];
  const s = state({ items, entries: [did("film", "2026-12-01"), did("kind", "2026-12-15"), did("book", "2026-12-27")] });
  assert.deepEqual(nudges(s, seenFrom(s, "2026-12-28"), "2026-12-28").map((n) => n.item.id), ["kind", "film"]);
  assert.deepEqual([1, 5, 31, 100].map((m) => quarter(m * 60_000)), [0, .25, .5, 1.75]);
});
