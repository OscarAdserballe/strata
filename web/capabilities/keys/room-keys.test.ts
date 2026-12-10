import { test } from "node:test";
import assert from "node:assert/strict";
import { makeKeyHandler } from "./room-keys.ts";
import { pickMode } from "../annotate/mode.ts";

const noop = () => {};
const actions = new Proxy({}, { get: () => noop });
const handler = (card: unknown = null) => makeKeyHandler({
  board: () => ({ src: { tokens: 1 }, onHome: false }),
  reader: () => ({ card, done: false }),
  pageRef: { current: null }, driftRef: { current: null }, actions,
} as never);
const key = (code: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: "¡", code, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false, repeat: false, target: null, preventDefault: noop, ...mods }) as unknown as KeyboardEvent;

test("⌥1–⌥5 pick the bar's mode, whatever character the layout types", () => {
  const on = handler();
  on(key("Digit3", { altKey: true })); assert.equal(pickMode.getSnapshot(), "note");
  on(key("Digit5", { altKey: true })); assert.equal(pickMode.getSnapshot(), "card");
  on(key("Digit1", { altKey: true })); assert.equal(pickMode.getSnapshot(), "read");
});
test("a bare digit leaves the mode alone, so it can still grade the card in hand", () => {
  pickMode.set("highlight");
  handler({ id: "c1", type: "basic" })(key("Digit2", { key: "2" }));
  assert.equal(pickMode.getSnapshot(), "highlight");
});
