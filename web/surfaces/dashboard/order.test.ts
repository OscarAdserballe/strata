import { test } from "node:test";
import assert from "node:assert/strict";
import type { DispatchThread } from "../../data/entities/dashboard.ts";
import { grouped, inGroup, MAX_ORDER, moved } from "./order.ts";

const t = (id: string, versions: number, first: number, starredAt: number | null = null): DispatchThread => ({
  id, title: id, stage: "decide", starredAt, links: [], updatedAt: first, press: null, lands: null,
  versions: Array.from({ length: versions }, (_, i) => ({ n: i + 1, resourceId: `r-${id}-${i}`, at: first + i, landed: "decide", notes: 0 })),
});

test("a group runs starred first, then most versions, then newest", () => {
  const threads = [t("new-v1", 1, 900), t("old-v1", 1, 100), t("v4", 4, 200), t("starred-v2", 2, 50, 7), t("v5", 5, 300), t("starred-v1", 1, 600, 9)];
  assert.deepEqual([...threads].sort(inGroup).map((x) => x.id), ["starred-v2", "starred-v1", "v5", "v4", "new-v1", "old-v1"]);
});

test("a thread whose first page is still coming sorts under those with a page", () => {
  const none = { ...t("none", 0, 0), updatedAt: 500 };
  assert.deepEqual([none, t("v1", 1, 400)].sort(inGroup).map((x) => x.id), ["v1", "none"]);
});

const on = (x: DispatchThread, topic: string | null, last = 0): DispatchThread => ({ ...x, topic, updatedAt: last, versions: x.versions.map((v) => ({ ...v, at: last })) });

test("starred threads leave their topic for one group on top; unstarred they go home", () => {
  const ts = [on(t("egis", 1, 0, 5), "Dovista", 10), on(t("resist", 1, 0), "Dovista", 10), on(t("alert", 1, 0), "Cloud", 90)];
  const g = grouped(ts);
  assert.deepEqual(g.map((x) => [x.name, x.threads.map((y) => y.id)]), [["★ Starred", ["egis"]], ["Cloud", ["alert"]], ["Dovista", ["resist"]]]);
  assert.deepEqual(grouped(ts.map((x) => ({ ...x, starredAt: null }))).find((x) => x.name === "Dovista")?.threads.map((y) => y.id), ["egis", "resist"]);
});

test("groups follow the reader's order, whatever got a page last; a new topic sits just under Starred, Unsorted stays last", () => {
  const ts = [on(t("a", 1, 0), "Life", 900), on(t("b", 1, 0), "Strata", 10), on(t("c", 1, 0), null, 999), on(t("d", 1, 0), "Brand new", 5), on(t("e", 1, 0), "Devin", 50)];
  assert.deepEqual(grouped(ts, ["strata", "Devin", "Life"]).map((x) => x.name), ["Brand new", "Strata", "Devin", "Life", "Unsorted"]);
});

test("moving a group swaps it with its neighbour among the topics, and stops at either end", () => {
  const g = grouped([on(t("s", 1, 0, 1), "X", 0), on(t("a", 1, 0), "A", 0), on(t("b", 1, 0), "B", 0), on(t("u", 1, 0), null, 0)], ["A", "B"]);
  assert.deepEqual(moved(g, "b", -1), ["B", "A"]);
  assert.equal(moved(g, "a", -1), null, "Starred stays above");
  assert.equal(moved(g, "b", 1), null, "Unsorted stays below");
});

test("moving a group keeps a hidden topic's saved place: only the shown topics trade slots, and a new one joins above the placed", () => {
  const saved = ["Strata", "Devin", "Life", "Worker"];
  const g = grouped([on(t("s", 1, 0), "Strata", 0), on(t("hid", 1, 0, 9), "Devin", 0), on(t("l", 1, 0), "Life", 0), on(t("w", 1, 0), "Worker", 0), on(t("n", 1, 0), "New", 0)], saved);
  assert.deepEqual(g.filter((x) => x.topic).map((x) => x.name), ["New", "Strata", "Life", "Worker"], "Devin's only thread is starred, so its group is hidden");
  assert.deepEqual(moved(g, "worker", -1, saved), ["New", "Strata", "Devin", "Worker", "Life"]);
  assert.deepEqual(moved(g, "life", -1, saved), ["New", "Life", "Devin", "Strata", "Worker"], "Devin stays second among the saved");
  assert.deepEqual(moved(g, "strata", -1, saved), ["Strata", "New", "Devin", "Life", "Worker"]);
});

test("a saved order at the server's limit gives up hidden topics from the bottom, never a shown one", () => {
  const hidden = Array.from({ length: MAX_ORDER - 1 }, (_, i) => `Old ${i}`);
  const saved = ["A", ...hidden];
  const g = grouped([on(t("a", 1, 0), "A", 0), on(t("b", 1, 0), "B", 0)], saved);
  const out = moved(g, "a", -1, saved)!;
  assert.equal(out.length, MAX_ORDER);
  assert.deepEqual(out.slice(0, 3), ["A", "B", "Old 0"]);
  assert.ok(!out.includes(`Old ${MAX_ORDER - 2}`), "the lowest hidden topic went");
});
