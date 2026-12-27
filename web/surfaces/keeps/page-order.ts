import { StrataAPI, StrataSourceText } from "../../data/api.ts";
import { compileQuote, quoteOfAnchor, type QuoteText } from "../../../shared/reading/compile-quote.ts";
import type { ResourceMeta } from "../../../shared/types/index.ts";

type Src = Pick<ResourceMeta, "id" | "kind" | "generation">;
type Placed = { id: string; ord?: number; source?: unknown };

/** Cards in the order their words come in the source, so choosing reads down it; cards with no place go last. */
export function pageOrder<C extends Placed>(cards: readonly C[], text: QuoteText | null): C[] {
  const at = new Map(cards.map((c) => {
    const q = quoteOfAnchor(c.source);
    if (!q) return [c, [Infinity, Infinity]];
    const words = q.page ? text?.pages?.[q.page - 1] : text?.text;
    const r = words ? compileQuote(q.quote, { text: words }) : null;
    return [c, [q.page ?? 0, r?.ok ? r.at.start : Infinity]];
  }));
  const by = (a: number, b: number) => (a === b ? 0 : a - b);
  return [...cards].sort((a, b) => by(at.get(a)![0], at.get(b)![0]) || by(at.get(a)![1], at.get(b)![1]) || (a.ord || 0) - (b.ord || 0));
}

let held: { key: string; text: Promise<QuoteText | null> } | null = null;
/** The words cards are placed by; null when they can't be read. The last source's are kept. */
export function placesOf(board: string, src: Src): Promise<QuoteText | null> {
  const key = [board, src.id, src.generation ?? ""].join("/");
  if (held?.key === key) return held.text;
  const read: Promise<QuoteText> = src.kind === "pdf"
    ? StrataAPI.pageText(board, src.id).then((pages) => ({ pages }))
    : StrataSourceText(board, src.id, src.generation).then((t) => ({ text: src.kind === "html" ? plain(t) : t }));
  const text = read.catch(() => { if (held?.key === key) held = null; return null; });
  held = { key, text };
  return text;
}
export const warmPlaces = (board: string | null | undefined, src: Src | null | undefined): void => { if (board && src) void placesOf(board, src); };

const plain = (html: string): string => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
