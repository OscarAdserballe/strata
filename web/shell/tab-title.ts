import { bareName } from "./added.ts";
import type { Screens } from "./screens.ts";

/** What the browser tab is called: the thing on screen, and "Strata" only for the home page. */
export function tabTitle(up: Pick<Screens, "library" | "libraryTab" | "review" | "cram" | "keeps">, board: string | null, source: string | null): string {
  const on = (what: string) => (board ? `${what} · ${board}` : what);
  if (up.review) return "Review";
  if (up.keeps.length) return up.keeps[0].library ? "Kept cards" : on("Kept cards");
  if (up.cram) return on("Cram");
  if (up.library) return up.libraryTab === "projects" ? "Projects" : up.libraryTab === "new" ? "New project" : "Strata";
  return (source && bareName(source)) || board || "Strata";
}
