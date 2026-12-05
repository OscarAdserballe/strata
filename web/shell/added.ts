// When a source came into the room, said the way its row and the reader's bar show it.

const DAY = 86_400_000;

/** "today", "2 days ago" inside a week; "12 Nov" this year; "12 Nov 2025" before. */
export function addedLabel(ts: number, now = Date.now()): string {
  if (!ts) return "";
  const at = new Date(ts), today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
    - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (at.getFullYear() !== today.getFullYear()) opts.year = "numeric";
  return at.toLocaleDateString("en-GB", opts);
}

/** The exact moment, for a hover. */
export const addedExact = (ts: number): string =>
  ts ? "added " + new Date(ts).toLocaleString(undefined, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

/** A filename as a name: no extension, underscores as spaces. A title without an extension is left alone. */
export function bareName(name: string): string {
  const m = /^(.+?)\.(pdf|md|markdown|txt|html?|epub)$/i.exec(name.trim());
  if (!m) return name;
  return m[1].replace(/_+/g, " ").replace(/\s+/g, " ").trim() || name;
}
