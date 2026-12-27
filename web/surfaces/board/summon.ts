import { useSyncExternalStore } from "react";

/** `unit`: the unit the reader's path asked for, open when the page next shows */
export interface BoardPageUp { pin: boolean; done: boolean; unit: string | null }

let now: BoardPageUp = { pin: false, done: false, unit: null };
const subs = new Set<() => void>();
const set = (next: BoardPageUp) => {
  if (next.pin === now.pin && next.done === now.done && next.unit === now.unit) return;
  now = next;
  for (const s of subs) s();
};

export const boardPage = {
  get: (): BoardPageUp => now,
  subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
  over: (): boolean => now.pin || now.done,
  show(force?: boolean): void { set({ ...now, pin: force === undefined ? !now.pin : force }); },
  hide(): void { set({ ...now, pin: false, done: false }); },
  unpin(): void { set({ ...now, pin: false }); },
  openUnit(unit: string | null): void { set({ ...now, unit }); },
  finished(done: boolean): void { set({ ...now, done }); },
};

export function useBoardPageUp(): BoardPageUp {
  return useSyncExternalStore(boardPage.subscribe, boardPage.get);
}
