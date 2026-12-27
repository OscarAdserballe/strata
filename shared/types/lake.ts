/** The lake: the reader's own page for a new tab. A goal is kept by the day, the week or the month, and stands on it as a building. */
export type LakePeriod = "day" | "week" | "month";
export const LAKE_PERIODS: readonly LakePeriod[] = ["day", "week", "month"];
export const LAKE_SHAPES = ["hut", "boat", "mail", "box", "fire", "mill", "chapel", "tower", "dome", "works", "hall", "mast", "lib", "screen", "lodge", "cairn", "barn", "camp", "cabin"] as const;
export type LakeShape = (typeof LAKE_SHAPES)[number];
/** The lists kept until they are cleared; every other text is written for a day, under day-YYYY-MM-DD. */
export const LAKE_LISTS = ["notes", "gifts", "words"] as const;
export type LakeList = (typeof LAKE_LISTS)[number];

export interface LakeItem { id: string; name: string; line: string; period: LakePeriod; shape: LakeShape; ord: number; stage: string | null }
/** One time a goal was done; `day` is the reader's own day, which turns at four in the morning. */
export interface LakeEntry { id: string; item: string; day: string; at: number; text: string }
export interface LakeText { text: string; rev: number }
export interface LakeState {
  items: LakeItem[];
  /** Newest first, as far back as LAKE_DAYS. */
  entries: LakeEntry[];
  hours: Record<string, number>;
  texts: Record<string, LakeText>;
  digest: { boardId: string; resourceId: string; at: number } | null;
  /** Hours since the epoch in which a card was graded: only the client knows the reader's midnight. */
  reviewed: number[];
}
/** How far back the page can look. */
export const LAKE_DAYS = 56;
