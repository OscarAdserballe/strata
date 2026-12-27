// Whether a source's primer stands beside it: g flips it from the room's keys.
import { useSyncExternalStore } from "react";

const KEY = "strata.primerBeside";
const read = (): boolean => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
let state: boolean | null = null;
const now = (): boolean => (state ??= read());
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function toggleBeside(): void {
  state = !now();
  try { localStorage.setItem(KEY, state ? "on" : "off"); } catch { /* private mode */ }
  for (const l of listeners) l();
}
export const useBeside = (): boolean => useSyncExternalStore(subscribe, now, now);
