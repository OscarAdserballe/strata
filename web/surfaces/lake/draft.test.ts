import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeText } from "../../data/entities/lake.ts";
import { Draft } from "./draft.ts";

const stash = (left: string | null = null) => { let v = left; return { get: () => v, set: (x: string | null) => { v = x; } }; };
const tick = () => new Promise((r) => setTimeout(r));

test("another tab's lines join, but not the beginning of a line I have since finished", () => {
  assert.equal(mergeText("Fix the gate", "Fix the ga"), "Fix the gate");
  assert.equal(mergeText("Fix the gate", "Fix the ga\nOther tab"), "Fix the gate\nOther tab\n");
});

test("typing on while a save is merged keeps the other tab's line: the next save waits, and carries it", async () => {
  const sent: string[] = [], land: ((text: string) => void)[] = [], kept = stash();
  const d = new Draft("", (text) => { sent.push(text); return new Promise((r) => land.push((t) => r({ text: t, rev: land.length }))); }, kept, () => {});
  d.type("My line"); void d.save();
  d.type("My line continued"); void d.save();
  assert.deepEqual(sent, ["My line"], "one save is out at a time");
  assert.equal(kept.get(), "My line continued", "the newer words are on the device meanwhile");
  land[0]("My line\nOther tab\n"); await tick();
  assert.deepEqual(sent.slice(1), ["My line continued\nOther tab\n"]);
  land[1]("My line continued\nOther tab\n"); await tick();
  assert.deepEqual([d.now, kept.get()], [null, null]);
});

test("a save that fails leaves the words on the device, and they open again", async () => {
  const kept = stash(), d = new Draft("", () => Promise.reject(new Error("down")), kept, () => {});
  d.type("Kept"); await d.save();
  assert.equal(new Draft("", () => Promise.reject(new Error()), kept, () => {}).now, "Kept");
});
