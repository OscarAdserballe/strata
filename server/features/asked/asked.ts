// Everything the reader asked on a board, and every note they wrote, as threads to read back before an exam.
import type { AskedThread, AskedTurn } from "../../../shared/types/index.ts";
import { parseJson } from "../../platform/db/sql.ts";
import { askedRepo as r } from "./repo.ts";

const stem = (f: string | null | undefined): string => String(f ?? "").replace(/\.[a-z0-9]+$/i, "") || "a source";
const who = (role: string): AskedTurn["who"] => (role === "user" || role === "you" ? "you" : "claude");

const faceOf = (type: string | null, p: Record<string, unknown>): { front: string; back: string } => {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  if (type === "mcq") return { front: s(p.stem), back: s(p.explanation) };
  if (type === "trick") return { front: s(p.problem), back: s(p.trick) || s(p.solution) };
  return { front: s(p.front), back: s(p.back) };
};

export function askedThreads(board: string): AskedThread[] {
  const names = new Map(r.namesOf.all(board).map((x) => [x.id, stem(x.filename)]));
  const out: AskedThread[] = [];

  const byKey = new Map<string, AskedThread>();
  for (const m of r.turnsOf.all(board)) {
    const key = m.ask_id ? `w:${m.ask_id}` : m.resource_id ? `s:${m.resource_id}` : "b";
    let t = byKey.get(key);
    if (!t) {
      t = { id: key, kind: m.ask_id ? "words" : m.resource_id ? "source" : "board", resource: m.resource_id,
        from: m.resource_id ? names.get(m.resource_id) ?? "a source" : "the board", card: null, quote: m.quote ?? "", turns: [], at: 0, kept: false };
      byKey.set(key, t);
      out.push(t);
    }
    t.turns.push({ who: who(m.role), text: m.text });
    t.at = Math.max(t.at, m.created_at);
  }

  const seen = new Set<string>();
  for (const p of r.decksOf.all(board)) {
    if (seen.has(p.deck)) continue;
    seen.add(p.deck);
    let t: AskedThread | null = null;
    for (const m of r.cardTurnsOf.all(p.deck)) {
      if (!t || t.card?.id !== m.card) {
        t = { id: `c:${p.deck}/${m.card}`, kind: "card", resource: p.resource_id, from: p.resource_id ? names.get(p.resource_id) ?? p.deck : p.deck,
          card: { id: m.card, course: p.deck, ...faceOf(m.type, parseJson<Record<string, unknown>>(m.payload, {})) },
          quote: "", turns: [], at: 0, kept: !!m.kept };
        out.push(t);
      }
      t.turns.push({ who: who(m.role), text: m.text });
      t.at = Math.max(t.at, m.created_at);
    }
  }

  const replies = new Map<string, AskedTurn[]>();
  for (const x of r.repliesOf.all(board)) {
    const list = replies.get(x.mark_id) ?? [];
    list.push({ who: x.author === "agent" ? "claude" : "you", text: x.text });
    replies.set(x.mark_id, list);
  }
  for (const n of r.notesOf.all(board)) {
    out.push({ id: `n:${n.id}`, kind: "note", resource: n.resource_id, from: names.get(n.resource_id) ?? "a source", card: null,
      quote: n.quote, turns: [{ who: "you", text: n.note }, ...(replies.get(n.id) ?? [])], at: n.updated_at || n.created_at, kept: false });
  }

  return out.filter((t) => t.turns.some((x) => x.who === "you")).sort((a, b) => b.at - a.at);
}
