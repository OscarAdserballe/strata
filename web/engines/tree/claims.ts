import type { TreeNode } from "../../../shared/types/index.ts";
import { anchorOf } from "../../../shared/reading/anchors.ts";
import { foldWords, quoteOfAnchor } from "../../../shared/reading/compile-quote.ts";

/** Where a claim sits in a PDF: its page, and the words it was drawn from when the tree kept them. */
export interface ClaimAt { page: number | null; quote: string | null }

export function claimAt(node: Pick<TreeNode, "anchor" | "excerpt">): ClaimAt {
  const placed = quoteOfAnchor(node.anchor), a = anchorOf({ source: node.anchor, excerpt: node.excerpt });
  return { page: placed?.page ?? a.slide, quote: placed?.quote ?? a.quote };
}

/** Every claim in reading order, the root first. */
export const flatClaims = (nodes: readonly TreeNode[]): TreeNode[] => nodes.flatMap((n) => [n, ...flatClaims(n.children ?? [])]);

/** The claim being read: the last one, in page order, that starts at or before the page in view. */
export function claimOn(nodes: readonly TreeNode[], page: number): string | null {
  let best: string | null = null, at = 0;
  for (const n of nodes) {
    const p = claimAt(n).page;
    if (p != null && p <= page && p > at) { best = n.id; at = p; }
  }
  return best;
}

interface Noted { id: string; page: number | null; quote: string; note: string | null }

/** Each noted mark under the claim whose words it shares, else the first claim on its page. */
export function notesByClaim<M extends Noted>(nodes: readonly TreeNode[], marks: readonly M[]): Map<string, M[]> {
  const claims = nodes.map((n) => { const at = claimAt(n); return { id: n.id, page: at.page, words: at.quote ? foldWords(at.quote).s : "" }; });
  const out = new Map<string, M[]>();
  for (const m of marks) {
    if (!m.note || m.page == null) continue;
    const words = foldWords(m.quote).s, here = claims.filter((c) => c.page === m.page);
    const home = here.find((c) => c.words.trim() && (c.words.includes(words) || words.includes(c.words))) ?? here[0];
    if (home) out.set(home.id, [...(out.get(home.id) ?? []), m]);
  }
  return out;
}
