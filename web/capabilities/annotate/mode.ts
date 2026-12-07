// Module state, not a screen's: picking a mode repaints the bar, never the room.

export type PickMode = "read" | "highlight" | "note" | "ask" | "card";
export const PICK_MODES: readonly PickMode[] = ["read", "highlight", "note", "ask", "card"];
export const PICK_LABELS: Record<PickMode, string> = { read: "Read", highlight: "Highlight", note: "Note", ask: "Ask", card: "Card" };

const KEY = "strata.pickMode";
function read(): PickMode {
  try { const m = localStorage.getItem(KEY) as PickMode | null; return m && PICK_MODES.includes(m) ? m : "read"; } catch { return "read"; }
}

let mode: PickMode = read();
const heard = new Set<() => void>();

export const pickMode = {
  subscribe(cb: () => void): () => void { heard.add(cb); return () => heard.delete(cb); },
  getSnapshot: (): PickMode => mode,
  set(m: PickMode): void {
    if (m === mode) return;
    mode = m;
    try { localStorage.setItem(KEY, m); } catch { /* private mode: the mode still holds for this visit */ }
    for (const cb of [...heard]) cb();
  },
};

/** what a selection does in this mode where asks and cards may be off (notesOnly): null offers the menu */
export function actFor(m: PickMode, offer: { ask: boolean; card: boolean }): Exclude<PickMode, "read"> | null {
  if (m === "read") return null;
  if ((m === "ask" && !offer.ask) || (m === "card" && !offer.card)) return null;
  return m;
}

/** the modes a notes-only page (Dispatch) acts on; Ask and Card fall back to Note there, so the shared setting never leaves a selection doing nothing */
export const NOTES_ONLY_MODES: readonly PickMode[] = ["read", "highlight", "note"];
export const notesOnlyMode = (m: PickMode): PickMode => (NOTES_ONLY_MODES.includes(m) ? m : "note");
