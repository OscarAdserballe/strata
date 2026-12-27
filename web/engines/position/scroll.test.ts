import test from "node:test";
import assert from "node:assert/strict";
import { glideTo } from "./scroll.ts";

test("a glide lands on its words when the page is laid out again on the way", async () => {
  const g = globalThis as unknown as { requestAnimationFrame?: unknown }, was = g.requestAnimationFrame;
  g.requestAnimationFrame = (f: (t: number) => void) => setTimeout(() => f(performance.now()), 8);
  try {
    let at = 9000;
    const rect = (top: number, height: number) => ({ top, height, width: 100 }) as DOMRect;
    const sc = { scrollTop: 0, getBoundingClientRect: () => rect(0, 900) } as unknown as HTMLElement;
    glideTo(sc, { getBoundingClientRect: () => rect(at - sc.scrollTop, 20) }, 100);
    setTimeout(() => { at = 6600; }, 150);
    await new Promise((r) => { setTimeout(r, 700); });
    assert.ok(Math.abs(sc.scrollTop - 6500) <= 2, `landed at ${sc.scrollTop}`);
  } finally { g.requestAnimationFrame = was; }
});
