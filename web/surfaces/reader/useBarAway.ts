import { useEffect, useRef, useState } from "react";
import { pickMode } from "../../capabilities/annotate/mode.ts";
import { EDGE } from "../../engines/html/protocol.ts";
import { topEdge } from "../../platform/topEdge.ts";

/** How long the bar stays: after a source opens, once called, after the pointer leaves it, and after a key changes the mode it shows. */
const OPENED_MS = 3000;
const CALLED_MS = 2000;
const LEFT_MS = 700;
const MODE_MS = 1500;

/** Whether the reader's bar is out of the way. Coming near the window's top, or leaving through it, brings the bar back. */
export function useBarAway(source: string) {
  const [away, setAway] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const h = useRef({ moved: false, timer: 0 }).current;
  const showFor = (ms: number): void => {
    setAway(false);
    clearTimeout(h.timer);
    // moved: a page just loaded calls whatever is at 0,0 hovered until the mouse first moves
    h.timer = window.setTimeout(() => { if (!(h.moved && ref.current?.matches(":hover"))) setAway(true); }, ms);
  };
  useEffect(() => {
    showFor(OPENED_MS);
    return () => clearTimeout(h.timer);
  }, [source]);
  useEffect(() => pickMode.subscribe(() => showFor(MODE_MS)), []);
  useEffect(() => {
    const near = (y: number): void => {
      h.moved = true;
      if (y < 200 && y < (ref.current?.getBoundingClientRect().top ?? 0) + EDGE) showFor(CALLED_MS);
    };
    // buttons: a selection or a window dragged up to the edge
    const move = (e: PointerEvent): void => { if (!e.buttons) near(e.clientY); };
    // a quick hand is in the browser's tabs before a single move lands near the edge; between the sides, the upper half can only be left through the top
    const leave = (e: MouseEvent): void => {
      if (!e.buttons && e.clientX > 0 && e.clientX < innerWidth - 1 && e.clientY < innerHeight / 2) showFor(CALLED_MS);
    };
    const root = document.documentElement, off = topEdge.subscribe(near);
    addEventListener("pointermove", move, { passive: true });
    root.addEventListener("mouseleave", leave);
    return () => { off(); removeEventListener("pointermove", move); root.removeEventListener("mouseleave", leave); };
  }, []);
  return { away, edge: { ref, onPointerLeave: (): void => { if (h.moved && !away) showFor(LEFT_MS); } } };
}
