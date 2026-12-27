import type { Anchor } from "../../../shared/reading/anchors.ts";
import { pageTop } from "../pdf/landing.ts";
import { zoomOf } from "../zoom/zoom.ts";
import { anchorEl } from "./anchors-dom.ts";

// a second glide takes over from the first, which would otherwise pull the page back to where it was going
const gliding = new WeakMap<HTMLElement, object>();
export const stopGlide = (sc: HTMLElement): void => { gliding.delete(sc); };
export function glideTo(sc: HTMLElement | null, el: { getBoundingClientRect(): DOMRect } | null, pad?: number): void {
  if (!sc || !el) return;
  const mine = {};
  gliding.set(sc, mine);
  const z = zoomOf(sc);
  let target = sc.scrollTop;
  // measured every frame: a pane opening or a page getting its real height moves the place while we are on the way
  const aim = () => {
    const r = el.getBoundingClientRect();
    if (r.width || r.height) target = (r.top - sc.getBoundingClientRect().top) / z + sc.scrollTop - (pad || 22);
    return target;
  };
  const from = sc.scrollTop, t0 = performance.now(), ms = 430;
  const ease = (t: number) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  (function step(now: number) { if (gliding.get(sc) !== mine) return; const t = Math.min(1, (now - t0) / ms); sc.scrollTop = from + (aim() - from) * ease(t); if (t < 1) requestAnimationFrame(step); })(t0);
  setTimeout(() => { if (gliding.get(sc) === mine && Math.abs(sc.scrollTop - aim()) > 2) sc.scrollTop = target; }, ms + 70);
}

// PDF pages render progressively, so the anchored page may not exist yet; wait for it.
export function waitForAnchor(host: () => ParentNode | null, kind: string, a: Anchor, ms = 6000): Promise<Element | null> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    (function look() {
      const el = anchorEl(host(), kind, a);
      if (el || performance.now() - t0 > ms) { resolve(el || null); return; }
      setTimeout(look, 150);
    })();
  });
}

// Land flush with the page top: any lead-in shows the end of the previous page instead.
export function landOnPageNow(sc: HTMLElement | null, page: number | null): boolean {
  if (!page || !sc) return false;
  const el = sc.querySelector<HTMLElement>("#pg-" + page);
  if (!el) return false;
  sc.scrollTop = pageTop(el);
  return true;
}

export function restoreScroll(sc: HTMLElement, want: number): number {
  sc.scrollTop = Math.min(want, Math.max(0, sc.scrollHeight - sc.clientHeight));
  return sc.scrollTop;
}
