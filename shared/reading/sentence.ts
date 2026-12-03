// The sentence a point in a text falls in: what a question asked with no words picked hangs on.

const END = /[.?!…]/;

/** The sentence holding `at` (a line break also ends one), at most `max` characters, trimmed; null in blank text. */
export function sentenceAround(text: string, at: number, max = 280): { start: number; end: number } | null {
  let i = Math.max(0, Math.min(at, text.length));
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i >= text.length) { i = Math.min(at, text.length); while (i > 0 && /\s/.test(text[i - 1])) i--; if (!i) return null; i--; }
  let start = i;
  while (start > 0 && i - start < max && text[start - 1] !== "\n" && !(/\s/.test(text[start - 1]) && END.test(text[start - 2] ?? ""))) start--;
  while (start < i && /\s/.test(text[start])) start++;
  let end = Math.max(i, start);
  while (end < text.length && end - start < max && text[end] !== "\n" && !(END.test(text[end]) && (end + 1 >= text.length || /\s/.test(text[end + 1])))) end++;
  if (end < text.length && END.test(text[end])) end++;
  else if (end - start >= max) { const sp = text.lastIndexOf(" ", end); if (sp > start + max / 2) end = sp; }
  while (end > start && /\s/.test(text[end - 1])) end--;
  return end > start ? { start, end } : null;
}
