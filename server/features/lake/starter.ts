import type { LakeItem } from "../../../shared/types/lake.ts";

// What a room's lake opens with. A row the reader changed or removed stands in front of its starter, so nothing is written on a read.
// The page gives some ids a part of their own: deep (hours), digest, cards, tom, moved, friends and blog (stages).
const it = (ord: number, id: string, name: string, line: string, period: LakeItem["period"], shape: LakeItem["shape"]): LakeItem => ({ id, name, line, period, shape, ord, stage: null });
export const STARTER: readonly LakeItem[] = [
  it(10, "write", "Write", "Fifteen minutes, before anything else", "day", "hut"),
  it(20, "deep", "Deep work", "The hard thing, while your mind is clear", "day", "boat"),
  it(30, "digest", "Digest", "See what’s new, and stop there", "day", "mail"),
  it(40, "cards", "Flashcards", "A few minutes of review", "day", "box"),
  it(50, "tom", "Write to tomorrow", "What comes first, while it’s fresh", "day", "fire"),
  it(10, "moved", "What moved?", "One thing that changed, big or small", "week", "mill"),
  it(20, "kind", "One kindness", "Something small, done or received", "week", "chapel"),
  it(30, "weak", "My weaknesses now", "What you’re worst at, said plainly", "week", "tower"),
  it(40, "blog", "Blog post", "From idea to draft to out", "month", "mast"),
  it(50, "book", "A book", "Finish one, and note a line", "month", "lib"),
  it(60, "film", "A film", "Watch one properly", "month", "screen"),
  it(70, "friends", "Friends", "An evening, every fourth Friday", "month", "lodge"),
  it(80, "pebble", "Send a pebble", "“This made me think of you”", "month", "cairn"),
  it(90, "admin", "Dull admin", "Boring tasks, in good company", "month", "barn"),
  it(100, "ask", "Ask ahead", "Someone a few years further on", "month", "camp"),
];
