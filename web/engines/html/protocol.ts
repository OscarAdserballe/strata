// Messages across the sandbox wall. Offsets index the page's own text, walked the same way on both sides.

import type { LayerItem } from "../fold/layers.ts";
import type { Act, At, Floating, Size, Tie, Typed } from "../fold/float.ts";

/** A mark on a page's words; one on a labelled box (data-strata-id) names it in `box`. */
export interface LiveMark { id: string; start: number; end: number; quote: string; note: boolean; box?: string | null }
export interface Box { left: number; top: number; width: number; height: number }
export type LayerIntent = "edit" | "leave" | "remove" | "reply" | "show" | "later" | "grade" | "format" | "keep" | "discard" | "ask" | "again";

export type Floated =
  | { act: Act; args: (string | boolean)[] }
  | { act: "shut"; typed: Typed }
  | { act: "mini"; on: boolean }
  | { act: "size"; size: Size }
  | { act: "home"; typed: Typed }
  | { act: "land"; at: At; typed: Typed };

export type ToPage =
  | { t: "marks"; marks: LiveMark[]; open: string | null }
  | { t: "layers"; items: LayerItem[]; scale: number; fresh?: boolean; floats?: boolean }
  /** what was done in a sheet of this page while it lay over the panes */
  | { t: "float"; key: string; did: Floated }
  | { t: "reveal"; n: number; quote: string | null; slug: string | null; box?: string | null }
  /** remembers where the page is being read, and goes back there */
  | { t: "hold"; on: boolean }
  | { t: "clear" }
  /** the words to ask at: the selection, else the sentence at the top of the view */
  | { t: "here" }
  /** read this page a part at a time, from part `at`; `end` is the button after the last one */
  | { t: "deck"; at: number; end: string | null }
  | { t: "step"; by: number }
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
  /** a sheet leaving the page: the room draws it from the items it sent, never from what the page says */
  | { t: "lift"; key: string; at: At; typed: Typed }
  | { t: "drag"; key: string; x: number; y: number }
  | { t: "drop"; key: string }
  | { t: "floats"; list: Floating[] }
  | { t: "ties"; list: Tie[] }
  | { t: "revealed"; n: number; found: boolean }
  | { t: "press" }
  /** a key the room answers, pressed in the page */
  | { t: "key"; key: "f" }
  | { t: "part"; at: number; of: number }
  /** the pointer came within EDGE of the page's top */
  | { t: "near"; y: number }
  | { t: "end" }
  | { t: "load"; n: number }
  | { t: "save"; n: number; value: string }
  | { t: "height"; h: number };

export const STRATA = "strata-live";
/** how near the top, in pixels on screen, the pointer calls the reader's bar */
export const EDGE = 28;
