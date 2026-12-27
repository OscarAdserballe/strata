import { activity, stmt } from "../../platform/db/sql.ts";

export interface ItemRow { id: string; name: string; line: string; period: string; shape: string; ord: number; stage: string | null; gone: number }
export interface EntryRow { id: string; item: string; day: string; at: number; text: string }
export interface TextRow { key: string; text: string; rev: number }

export const lakeRepo = {
  items: stmt<ItemRow>("SELECT id, name, line, period, shape, ord, stage, gone FROM lake_items"),
  anyItem: stmt<{ one: number }>("SELECT 1 AS one FROM lake_items LIMIT 1"),
  putItem: stmt(`INSERT INTO lake_items (id, name, line, period, shape, ord, stage, gone, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, line = excluded.line, period = excluded.period, shape = excluded.shape,
      ord = excluded.ord, stage = excluded.stage, gone = excluded.gone, updated_at = excluded.updated_at`),
  entries: stmt<EntryRow>("SELECT id, item, day, at, text FROM lake_entries WHERE day >= ? AND gone = 0 ORDER BY day DESC, at DESC, rowid DESC"),
  entry: stmt<EntryRow>("SELECT id, item, day, at, text FROM lake_entries WHERE id = ?"),
  addEntry: stmt("INSERT OR IGNORE INTO lake_entries (id, item, day, at, text, gone) VALUES (?,?,?,?,?,0)"),
  dropEntry: stmt("UPDATE lake_entries SET gone = 1 WHERE id = ?"),
  hours: stmt<{ day: string; hours: number }>("SELECT day, hours FROM lake_hours WHERE day >= ?"),
  putHours: stmt("INSERT INTO lake_hours (day, hours, updated_at) VALUES (?,?,?) ON CONFLICT(day) DO UPDATE SET hours = excluded.hours, updated_at = excluded.updated_at"),
  days: stmt<TextRow>("SELECT key, text, rev FROM lake_texts WHERE key >= ? AND key < 'day.'"),
  text: stmt<TextRow>("SELECT key, text, rev FROM lake_texts WHERE key = ?"),
  putText: stmt(`INSERT INTO lake_texts (key, text, rev, updated_at) VALUES (?,?,1,?)
    ON CONFLICT(key) DO UPDATE SET text = excluded.text, rev = lake_texts.rev + 1, updated_at = excluded.updated_at`),
  // Boards lead both joins, so imports and resources are read by index.
  digest: stmt<{ boardId: string; resourceId: string; at: number }>(
    `SELECT r.board_id AS boardId, r.id AS resourceId, page.at AS at FROM (
       SELECT i.resource_id AS id, i.created_at AS at FROM boards b
       CROSS JOIN imports i ON i.board_id = b.id AND i.origin_ref = 'digest/today' AND i.origin = 'digest' AND i.stage = 'imported'
       ORDER BY i.created_at DESC LIMIT 1) page
     CROSS JOIN boards home CROSS JOIN resources r ON r.board_id = home.id AND r.id = page.id LIMIT 1`),
  reviewed: activity<{ hour: number }>("SELECT hour FROM activity_hours WHERE hour >= ? AND cards > 0 ORDER BY hour"),
};
