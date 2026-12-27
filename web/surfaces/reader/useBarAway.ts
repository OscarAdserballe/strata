import { useEffect, useRef, useState } from "react";
import { pickMode } from "../../capabilities/annotate/mode.ts";

/** How long the bar stays: after a source opens, after the pointer leaves it, and after a key changes the mode it shows. */
const OPENED_MS = 3000;
const LEFT_MS = 700;
const MODE_MS = 1500;
/** A pointer only crossing the top edge on its way to the browser's tabs doesn't call the bar. */
const DWELL_MS = 100;

/** Whether the reader's bar is out of the way, and the pointer handlers for the strip at the top that brings it back. */
export function useBarAway(source: string) {
  const [away, setAway] = useState(false);
  const h = useRef({ over: false, timer: 0 }).current;
  const after = (ms: number, next: boolean): void => {
    clearTimeout(h.timer);
    h.timer = window.setTimeout(() => setAway(next && !h.over), ms);
  };
  useEffect(() => {
    setAway(false);
    after(OPENED_MS, true);
    return () => clearTimeout(h.timer);
  }, [source]);
  useEffect(() => pickMode.subscribe(() => { setAway(false); after(MODE_MS, true); }), []);
  return {
    away,
    // a move, not an enter: a page just loaded reports a pointer entering at 0,0 before the mouse has moved
    onPointerMove: (e: { buttons: number }): void => {
      if (h.over || e.buttons) return; // buttons: a selection dragged up to the edge
      h.over = true;
      after(DWELL_MS, false);
    },
    onPointerLeave: (): void => {
      h.over = false;
      after(away ? 0 : LEFT_MS, true);
    },
  };
}
