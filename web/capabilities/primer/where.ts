// A plan's `where` ("p. 20 (Proposition i)", "pp. 17–20") as the PDF pages it names; null when it names none.
export interface PageSpan { from: number; to: number }

export function pagesOf(where: string | undefined): PageSpan | null {
  const m = /\bpp?\.\s*(\d+)(?:\s*[–—-]\s*(\d+))?/.exec(where ?? "");
  if (!m) return null;
  const from = +m[1], to = m[2] ? +m[2] : from;
  return to >= from ? { from, to } : { from, to: from };
}

/** What follows the pages, e.g. "Proposition i" from "p. 20 (Proposition i)". */
export const labelOf = (where: string | undefined): string => /\(([^)]+)\)/.exec(where ?? "")?.[1] ?? "";

export const holds = (s: PageSpan | null, page: number): boolean => !!s && page >= s.from && page <= s.to;

/** Each span a lane, the first whose last span ends before it starts, so overlapping threads sit apart. */
export function lanesOf(spans: (PageSpan | null)[]): number[] {
  const ends: number[] = [];
  return spans.map((s) => {
    if (!s) return -1;
    let l = ends.findIndex((e) => e < s.from);
    if (l < 0) { l = ends.length; ends.push(0); }
    ends[l] = s.to;
    return l;
  });
}
