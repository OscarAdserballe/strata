// dashboard_read({ lake: true }): the lake as Markdown, goals first, then the days, newest first.
import { paged } from "../agent/render.ts";
import { lakeOf } from "./lake.ts";

const HEAD = { day: "Every day", week: "Every week", month: "Every month" };

export function renderLake(cursor: unknown, budget: number): string {
  const s = lakeOf(), name = new Map(s.items.map((i) => [i.id, i.name]));
  const out: string[] = [];
  for (const p of ["day", "week", "month"] as const) out.push(`## ${HEAD[p]}\n${s.items.filter((i) => i.period === p).map((i) => {
    const last = s.entries.find((e) => e.item === i.id);
    return `- ${i.name} · ${i.id}${i.stage ? ` · ${i.stage}` : ""}: ${i.line || "no line"}${last ? ` · last ${last.day}` : ""}`;
  }).join("\n")}`);
  for (const [k, title] of [["notes", "Notes"], ["gifts", "Gift list"], ["words", "Words to return to"]]) if (s.texts[k]?.text.trim()) out.push(`## ${title}\n${s.texts[k].text.trim()}`);
  const days = [...new Set([...s.entries.map((e) => e.day), ...Object.keys(s.hours), ...Object.keys(s.texts).filter((k) => k.startsWith("day-")).map((k) => k.slice(4))])].sort().reverse();
  for (const d of days) {
    const wrote = s.texts[`day-${d}`]?.text.trim(), did = s.entries.filter((e) => e.day === d);
    out.push([`## ${d}${s.hours[d] ? ` · ${s.hours[d]} h of deep work` : ""}`, ...(wrote ? [`Written for this day:\n${wrote}`] : []),
      ...did.map((e) => `- ${name.get(e.item) ?? e.item}${e.text ? `: ${e.text}` : ""}`)].join("\n"));
  }
  return paged("# The lake: the reader's goals, and what they wrote and did by day\n", out, cursor, budget, (c) => `dashboard_read({ lake: true, cursor: "${c}" })`, "Nothing on the lake yet.");
}
