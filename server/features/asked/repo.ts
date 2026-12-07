import { stmt } from "../../platform/db/sql.ts";

export const askedRepo = {
  decksOf: stmt<{ deck: string; resource_id: string | null }>("SELECT deck, resource_id FROM pairs WHERE board_id = ? AND deck IS NOT NULL ORDER BY ord"),
  namesOf: stmt<{ id: string; filename: string | null }>("SELECT id, filename FROM resources WHERE board_id = ?"),
  turnsOf: stmt<{ role: string; text: string; idx: number; resource_id: string | null; ask_id: string | null; created_at: number; quote: string | null }>(
    `SELECT m.role, m.text, m.idx, m.resource_id, m.ask_id, m.created_at, a.quote FROM messages m
     LEFT JOIN asks a ON a.board_id = m.board_id AND a.id = m.ask_id
     WHERE m.board_id = ? AND m.archived = 0 ORDER BY m.idx`),
  cardTurnsOf: stmt<{ card: string; idx: number; role: string; text: string; created_at: number; type: string | null; payload: string | null; kept: number }>(
    `SELECT m.card, m.idx, m.role, m.text, m.created_at, c.type, c.payload, EXISTS(SELECT 1 FROM card_keeps k WHERE k.id = m.card) AS kept FROM card_messages m
     LEFT JOIN cards c ON c.id = m.card WHERE m.course = ? AND m.archived = 0 ORDER BY m.card, m.idx`),
  notesOf: stmt<{ id: string; resource_id: string; quote: string; note: string; created_at: number; updated_at: number }>(
    "SELECT id, resource_id, quote, note, created_at, updated_at FROM marks WHERE board_id = ? AND note IS NOT NULL AND trim(note) <> ''"),
  repliesOf: stmt<{ mark_id: string; author: string; text: string; created_at: number }>(
    "SELECT mark_id, author, text, created_at FROM mark_replies WHERE board_id = ? ORDER BY mark_id, created_at"),
};
