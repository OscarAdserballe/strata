import type { DispatchThread } from "../../data/entities/dashboard.ts";

// a press doesn't change when Claude first wrote, so a sent card greys where it sits and turns plain there again
export const since = (t: DispatchThread): number => t.versions[0]?.at ?? t.press?.at ?? t.updatedAt;

/** Inside a group: starred first, then the threads that have been round the loop most, then the newest. */
export const inGroup = (a: DispatchThread, b: DispatchThread): number =>
  Number(!!b.starredAt) - Number(!!a.starredAt) || b.versions.length - a.versions.length || since(b) - since(a);
