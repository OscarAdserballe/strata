import { test } from "node:test";
import assert from "node:assert/strict";
import { tabTitle } from "./tab-title.ts";

const room = { library: false, libraryTab: "today" as const, review: false, cram: false, keeps: [] };

test("a tab is named after what it shows", () => {
  assert.equal(tabTitle(room, "Mathematical Optimization", "MO_Topic1_Part2_Introduction.pdf"), "MO Topic1 Part2 Introduction");
  assert.equal(tabTitle(room, "Mathematical Optimization", null), "Mathematical Optimization");
  assert.equal(tabTitle({ ...room, cram: true }, "Econometrics", "a.pdf"), "Cram · Econometrics");
  assert.equal(tabTitle({ ...room, keeps: [{ board: true }] }, "Econometrics", null), "Kept cards · Econometrics");
});

test("a screen over a source names the tab, not the source under it", () => {
  assert.equal(tabTitle({ ...room, library: true, review: true }, "Econometrics", "a.pdf"), "Review");
  assert.equal(tabTitle({ ...room, library: true, libraryTab: "projects" }, "Econometrics", "a.pdf"), "Projects");
  assert.equal(tabTitle({ ...room, library: true, keeps: [{ library: true }] }, "Econometrics", "a.pdf"), "Kept cards");
});

test("home, and a page with nothing open yet, is just Strata", () => {
  assert.equal(tabTitle({ ...room, library: true }, null, null), "Strata");
  assert.equal(tabTitle(room, null, null), "Strata");
});
