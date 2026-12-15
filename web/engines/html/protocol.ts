// Messages across the sandbox wall. Offsets index the page's own text, walked the same way on both sides.

import type { LayerItem } from "../fold/layers.ts";

/** A mark on a page's words; one on a labelled box (data-strata-id) names it in `box`. */
export interface LiveMark { id: string; start: number; end: number; quote: string; note: boolean; box?: string | null }
export interface Box { left: number; top: number; width: number; height: number }
export type LayerIntent = "edit" | "leave" | "remove" | "reply" | "show" | "later" | "grade" | "format" | "keep" | "discard" | "ask" | "again";

export type ToPage =
  | { t: "marks"; marks: LiveMark[]; open: string | null }
  | { t: "layers"; items: LayerItem[]; scale: number; fresh?: boolean }
  | { t: "reveal"; n: number; quote: string | null; slug: string | null; box?: string | null }
  | { t: "clear" }
  /** the words to ask at: the selection, else the sentence at the top of the view */
  | { t: "here" }
  | { t: "state"; n: number; value: string | null; why?: string }
  | { t: "saved"; n: number; ok: boolean; why?: string };

export type FromPage =
  | { t: "ready"; words: number }
  /** the page has drawn itself (loaded, fonts in, two frames on), so it may be shown */
  | { t: "painted" }
  | { t: "sel"; start: number; end: number; quote: string; box: Box; at?: string | null; own?: string | null }
  | { t: "unsel" }
  /** answer to "here", or "/" pressed in the page; an empty quote when the page shows no words */
  | { t: "here"; start: number; end: number; quote: string }
  | { t: "mark"; id: string; box?: Box }
  | { t: "layer"; intent: LayerIntent; id: string; text?: string; back?: string; got?: boolean }
  | { t: "revealed"; n: number; found: boolean }
  | { t: "press" }
  | { t: "load"; n: number }
  | { t: "save"; n: number; value: string }
  | { t: "height"; h: number };

export const STRATA = "strata-live";
