// Whether a source's primer stands beside it, and which face it shows: g flips it from the room's keys.
import { useSyncExternalStore } from "react";

export type BesideFace = "outline" | "page";
interface Beside { on: boolean; face: BesideFace }

const KEY = "strata.primerBeside";
const read = (): Beside => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && typeof v.on === "boolean") return { on: v.on, face: v.face === "page" ? "page" : "outline" }; } catch { /* private mode */ }
  return { on: true, face: "outline" };
};
let state: Beside | null = null;
const now = (): Beside => (state ??= read());
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
function set(patch: Partial<Beside>): void {
  const next = { ...now(), ...patch };
  if (next.on === now().on && next.face === now().face) return;
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  for (const l of listeners) l();
}

export const toggleBeside = (): void => set({ on: !now().on });
export const setBesideFace = (face: BesideFace): void => set({ face });
export const closeBeside = (): void => set({ on: false });
export const useBeside = (): Beside => useSyncExternalStore(subscribe, now, now);
