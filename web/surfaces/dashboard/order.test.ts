import { test } from "node:test";
import assert from "node:assert/strict";
import type { DispatchThread } from "../../data/entities/dashboard.ts";
import { inGroup } from "./order.ts";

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
