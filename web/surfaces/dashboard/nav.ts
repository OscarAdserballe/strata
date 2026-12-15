import { useSyncExternalStore } from "react";
import { StrataPath } from "../../data/api.ts";

// Where you are on the dashboard: the mode is the path (/dashboard or /dispatch), the view and tab are the query.
export type Mode = "focus" | "dispatch";
export type View = "triage" | "thinking" | "review" | "board";
export type Sub = "todo";
export interface Nav { mode: Mode; view: View; sub: Sub }

const VIEWS: Record<Mode, View[]> = { focus: ["triage", "thinking", "review"], dispatch: ["triage", "board"] };
// Decide, With Claude, Review, Finish and Archive were tabs; their old links open the one board
const OLD = ["decide", "implementing", "built", "finish", "archive"];
/** An old ?view=archive link opens the board with the archive unfolded. */
export const archiveLinked = typeof location !== "undefined" && new URLSearchParams(location.search).get("view") === "archive";
// Focus opens where the hour puts you, as it always has; Dispatch opens on what waits for you
const byHour = (): View => { const h = new Date().getHours(); return h < 11 ? "thinking" : h >= 13 && h < 16 ? "review" : "triage"; };

function read(): Nav {
  const p = new URLSearchParams(location.search);
  // a bare /dashboard opens Dispatch: it is the dashboard's home, and Focus's links all carry a view
  const mode: Mode = /\/dispatch\/?$/.test(location.pathname) || (!p.get("view") && !location.hash) ? "dispatch" : "focus";
  // An old link to the inbox or the backlog opens to-do: the inbox is gone, and new work goes straight to Dispatch.
  const inbox = location.hash === "#inbox";
  const v = p.get("view");
  const view: View = inbox ? "triage" : mode === "dispatch" && v && OLD.includes(v) ? "board" : v && VIEWS[mode].includes(v as View) ? v as View : mode === "focus" ? byHour() : "board";
  return { mode, view, sub: "todo" };
}

let now: Nav = typeof location === "undefined" ? { mode: "focus", view: "triage", sub: "todo" } : read();
const heard = new Set<() => void>();
const tell = () => { for (const cb of [...heard]) cb(); };
const path = (n: Nav): string => {
  const p = new URLSearchParams({ view: n.view, ...(n.view === "triage" ? { sub: n.sub } : {}) });
  return `${StrataPath(n.mode === "focus" ? "/dashboard" : "/dispatch")}?${p}`;
};

if (typeof location !== "undefined" && now.mode === "dispatch" && !/\/dispatch\/?$/.test(location.pathname)) history.replaceState(null, "", path(now));

/** Moves the dashboard; a mode's own last view is where switching back to it lands. */
const last: Partial<Record<Mode, View>> = {};
export function go(patch: Partial<Nav>): void {
  last[now.mode] = now.view;
  const mode = patch.mode ?? now.mode;
  const view = patch.view ?? (patch.mode && patch.mode !== now.mode ? last[mode] ?? (mode === "focus" ? byHour() : "board") : now.view);
  const next: Nav = { mode, view: VIEWS[mode].includes(view) ? view : VIEWS[mode][1], sub: patch.sub ?? now.sub };
  if (next.mode === now.mode && next.view === now.view && next.sub === now.sub) return;
  now = next;
  history.pushState(null, "", path(next));
  document.title = next.mode === "focus" ? "Focus" : "Dispatch";
  tell();
}
export const navNow = (): Nav => now;
function subscribe(cb: () => void): () => void {
  if (!heard.size) addEventListener("popstate", pop);
  heard.add(cb);
  return () => { heard.delete(cb); if (!heard.size) removeEventListener("popstate", pop); };
}
function pop(): void { now = read(); document.title = now.mode === "focus" ? "Focus" : "Dispatch"; tell(); }
export const useNav = (): Nav => useSyncExternalStore(subscribe, navNow, navNow);
