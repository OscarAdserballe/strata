import { test } from "node:test";
import assert from "node:assert/strict";
import { addedLabel, bareName } from "./added.ts";

const now = new Date(2026, 11, 5, 10).getTime();
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();

test("recent sources say how long ago, older ones the day", () => {
  assert.equal(addedLabel(at(2026, 11, 5, 8), now), "today");
  assert.equal(addedLabel(at(2026, 11, 4, 23), now), "yesterday");
  assert.equal(addedLabel(at(2026, 11, 3), now), "2 days ago");
  assert.equal(addedLabel(at(2026, 10, 12), now), "12 Nov");
  assert.equal(addedLabel(at(2025, 10, 12), now), "12 Nov 2025");
  assert.equal(addedLabel(0, now), "");
});

test("a filename loses its extension and underscores; a title is left alone", () => {
  assert.equal(bareName("Panel_data_ch14_Wooldridge.pdf"), "Panel data ch14 Wooldridge");
  assert.equal(bareName("KAN-CEADO1004U Econometrics - 2026/2027.md"), "KAN-CEADO1004U Econometrics - 2026/2027");
  assert.equal(bareName("Attention Is All You Need"), "Attention Is All You Need");
  assert.equal(bareName("snake_case in a title"), "snake_case in a title");
  assert.equal(bareName(".pdf"), ".pdf");
});
