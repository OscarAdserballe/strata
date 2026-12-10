import { useSyncExternalStore } from "react";
import { PICK_LABELS, PICK_MODES, pickMode, type PickMode } from "./mode.ts";
import "./pick-modes.css";

const what = (m: PickMode): string => m === "read" ? "selecting text only selects it, to copy"
  : `selecting text ${m === "highlight" ? "highlights it" : m === "note" ? "opens a note on it" : m === "ask" ? "asks about it" : "writes a card on it"}`;

/** The Read / Highlight / Note … switch: one setting the reader and Dispatch share, each offering the modes its pages can act on. */
export default function PickModes({ modes, here = (m) => m }: { modes: readonly PickMode[]; here?: (m: PickMode) => PickMode }) {
  const mode = here(useSyncExternalStore(pickMode.subscribe, pickMode.getSnapshot));
  return (
    <span className="pick-modes" role="radiogroup" aria-label="selecting text">
      {modes.map((m) =>
        <button key={m} role="radio" aria-checked={mode === m} className={"pick-mode" + (mode === m ? " on" : "")} title={`${what(m)} · ⌥${PICK_MODES.indexOf(m) + 1}`}
          onMouseDown={(e) => e.preventDefault()} onClick={() => pickMode.set(m)}>{PICK_LABELS[m]}</button>)}
    </span>
  );
}
