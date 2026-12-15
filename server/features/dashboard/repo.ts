import { stmt } from "../../platform/db/sql.ts";

export interface TaskRow {
  id: string; title: string; body: string; state: string; waiting_on: string | null; parent_id: string | null;
  links: string; prompt: string | null; created_from: string | null; created_at: number; updated_at: number;
  pinned_at: number | null; cleared_at: number | null; area: string | null;
  stage: string | null; morning_at: number | null; topic?: string | null; tags?: string | null; starred_at?: number | null;
}
export interface UpdateRow { id: string; task_id: string; at: number; text: string; from_json: string | null; links: string; run?: string | null }
export interface InboxRow { id: string; kind: string; item: string; at: number; handled_at: number | null; outcome: string | null; result_id: string | null }
export interface VersionRow { task_id: string; n: number; resource_id: string; landed: string; at: number; ask: string | null; heard: string | null; run?: string | null }
export interface PressRow { id: string; task_id: string; kind: string; stage: string; version: number | null; at: number; session_url: string | null }
export interface NoteRow { id: string; resource_id: string; quote: string; note: string; box: string | null; created_at: number }
export interface ReplyRow { id: string; mark_id: string; author: string; text: string; created_at: number }
export interface PadRow { text: string; rev: number; updated_at: number }
export interface OrderRow { topics: string; rev: number; updated_at: number }
export interface ClaimRow { task_id: string; run: string; until: number; at: number }
export interface TakeRow { id: string; task_id: string; run: string; at: number; why: string }
export interface RunRow { run: string; session_url: string | null; first_at: number; last_at: number }
export interface RoutineRow { url: string; token: string; ran_at: number | null; session_url: string | null; error: string | null; updated_at: number }

export const dashboardRepo = {
  tasks: stmt<TaskRow>("SELECT * FROM dashboard_tasks WHERE cleared_at IS NULL ORDER BY created_at, rowid"),
  allTasks: stmt<TaskRow>("SELECT * FROM dashboard_tasks ORDER BY created_at, rowid"),
  cleared: stmt<TaskRow>("SELECT * FROM dashboard_tasks WHERE cleared_at IS NOT NULL ORDER BY updated_at DESC, rowid"),
  task: stmt<TaskRow>("SELECT * FROM dashboard_tasks WHERE id = ?"),
  insTask: stmt("INSERT INTO dashboard_tasks (id,title,body,state,waiting_on,parent_id,links,prompt,created_from,created_at,updated_at,area,stage) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"),
  setStar: stmt("UPDATE dashboard_tasks SET starred_at = ?, updated_at = ? WHERE id = ?"),
  setArea: stmt("UPDATE dashboard_tasks SET area = ?, updated_at = ? WHERE id = ?"),
  setTopic: stmt("UPDATE dashboard_tasks SET topic = ?, updated_at = ? WHERE id = ?"),
  setTags: stmt("UPDATE dashboard_tasks SET tags = ?, updated_at = ? WHERE id = ?"),
  setTask: stmt("UPDATE dashboard_tasks SET title=?, body=?, state=?, waiting_on=?, parent_id=?, links=?, prompt=?, pinned_at=?, cleared_at=?, updated_at=?, stage=?, morning_at=? WHERE id = ?"),
  updates: stmt<UpdateRow>("SELECT * FROM dashboard_updates ORDER BY at, rowid"),
  updatesOf: stmt<UpdateRow>("SELECT * FROM dashboard_updates WHERE task_id = ? ORDER BY at, rowid"),
  insUpdate: stmt("INSERT INTO dashboard_updates (id, task_id, at, text, from_json, links, run) VALUES (?,?,?,?,?,?,?)"),
  // The inbox is gone; what it dropped still counts as handled for a week.
  inboxDroppedSince: stmt<InboxRow>("SELECT * FROM dashboard_inbox WHERE outcome = 'dropped' AND handled_at >= ? ORDER BY handled_at, rowid"),
  setStage: stmt("UPDATE dashboard_tasks SET stage = ?, state = ?, morning_at = NULL, pinned_at = NULL, cleared_at = ?, updated_at = ? WHERE id = ?"),
  // Dispatch: versions and presses; a version whose source was removed from its board is skipped.
  versions: stmt<VersionRow>("SELECT v.* FROM dashboard_versions v JOIN resources r ON r.id = v.resource_id ORDER BY v.task_id, v.n"),
  versionsOf: stmt<VersionRow>("SELECT v.* FROM dashboard_versions v JOIN resources r ON r.id = v.resource_id WHERE v.task_id = ? ORDER BY v.n"),
  lastN: stmt<{ n: number }>("SELECT COALESCE(MAX(n), 0) AS n FROM dashboard_versions WHERE task_id = ?"),
  insVersion: stmt("INSERT INTO dashboard_versions (task_id, n, resource_id, landed, at, ask, heard, run) VALUES (?,?,?,?,?,?,?,?)"),
  presses: stmt<PressRow>("SELECT * FROM dashboard_presses ORDER BY task_id, at, rowid"),
  pressesOf: stmt<PressRow>("SELECT * FROM dashboard_presses WHERE task_id = ? ORDER BY at, rowid"),
  lastPress: stmt<PressRow>("SELECT * FROM dashboard_presses WHERE task_id = ? ORDER BY at DESC, rowid DESC LIMIT 1"),
  insPress: stmt("INSERT INTO dashboard_presses (id, task_id, kind, stage, version, at, session_url) VALUES (?,?,?,?,?,?,?)"),
  // The dashboard's revision: every write stamps a thread's updated_at or an inbox item's at or handled_at.
  dashRev: stmt<{ rev: number }>(`SELECT COALESCE(MAX(r), 0) AS rev FROM (SELECT MAX(updated_at) AS r FROM dashboard_tasks
    UNION ALL SELECT MAX(COALESCE(handled_at, at)) FROM dashboard_inbox UNION ALL SELECT MAX(updated_at) FROM dashboard_order)`),
  // A run's lease on a thread: taken or renewed by the run holding it, or by any run once it lapsed.
  claims: stmt<ClaimRow>("SELECT * FROM dashboard_claims"),
  claimOf: stmt<ClaimRow>("SELECT * FROM dashboard_claims WHERE task_id = ?"),
  putClaim: stmt(`INSERT INTO dashboard_claims (task_id, run, until, at) VALUES (?,?,?,?)
    ON CONFLICT(task_id) DO UPDATE SET run = excluded.run, until = excluded.until,
      at = CASE WHEN dashboard_claims.run = excluded.run THEN dashboard_claims.at ELSE excluded.at END`),
  dropClaim: stmt("DELETE FROM dashboard_claims WHERE task_id = ?"),
  dropRun: stmt("DELETE FROM dashboard_claims WHERE run = ?"),
  // A thread's history: every run that took it, and the runs' sessions; a handful of rows per thread.
  insTake: stmt("INSERT INTO dashboard_takes (id, task_id, run, at, why) VALUES (?,?,?,?,?)"),
  takesOf: stmt<TakeRow>("SELECT * FROM dashboard_takes WHERE task_id = ? ORDER BY at, rowid"),
  lastTakeOf: stmt<TakeRow>("SELECT * FROM dashboard_takes WHERE task_id = ? ORDER BY at DESC, rowid DESC LIMIT 1"),
  lastTakes: stmt<TakeRow>("SELECT t.* FROM dashboard_takes t JOIN (SELECT task_id, MAX(at) AS at FROM dashboard_takes GROUP BY task_id) m ON m.task_id = t.task_id AND m.at = t.at"),
  runs: stmt<RunRow>("SELECT * FROM dashboard_runs"),
  run: stmt<RunRow>("SELECT * FROM dashboard_runs WHERE run = ?"),
  putRun: stmt(`INSERT INTO dashboard_runs (run, session_url, first_at, last_at) VALUES (?,?,?,?)
    ON CONFLICT(run) DO UPDATE SET session_url = COALESCE(excluded.session_url, dashboard_runs.session_url), last_at = excluded.last_at`),
  dispatched: stmt<{ task_id: string }>("SELECT DISTINCT task_id FROM dashboard_presses"),
  // The reader's notes are marks with words in them, on the version's source.
  noteCounts: stmt<{ resource_id: string; n: number }>(`SELECT m.resource_id, COUNT(*) AS n FROM dashboard_versions v
    JOIN marks m ON m.resource_id = v.resource_id WHERE m.note IS NOT NULL AND trim(m.note) <> '' GROUP BY m.resource_id`),
  notesOn: stmt<NoteRow>("SELECT id, resource_id, quote, note, box, created_at FROM marks WHERE resource_id = ? AND note IS NOT NULL AND trim(note) <> '' ORDER BY created_at, id"),
  repliesOn: stmt<ReplyRow>("SELECT id, mark_id, author, text, created_at FROM mark_replies WHERE resource_id = ? ORDER BY created_at, id"),
  noteMark: stmt<{ id: string; board_id: string; resource_id: string; note: string | null }>("SELECT id, board_id, resource_id, note FROM marks WHERE id = ?"),
  insAgentReply: stmt("INSERT INTO mark_replies (id,board_id,mark_id,resource_id,author,text,created_at,updated_at) VALUES (?,?,?,?,'agent',?,?,?)"),
  // The notepad: one Markdown document written whole; rev rises by one each write, for If-Match.
  pad: stmt<PadRow>("SELECT text, rev, updated_at FROM dashboard_pad WHERE id = 1"),
  putPad: stmt(`INSERT INTO dashboard_pad (id, text, rev, updated_at) VALUES (1, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET text = excluded.text, rev = dashboard_pad.rev + 1, updated_at = excluded.updated_at`),
  // Dispatch's group order: one list written whole; rev rises by one each write, for If-Match.
  order: stmt<OrderRow>("SELECT topics, rev, updated_at FROM dashboard_order WHERE id = 1"),
  putOrder: stmt(`INSERT INTO dashboard_order (id, topics, rev, updated_at) VALUES (1, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET topics = excluded.topics, rev = dashboard_order.rev + 1, updated_at = excluded.updated_at`),
  routine: stmt<RoutineRow>("SELECT url, token, ran_at, session_url, error, updated_at FROM dashboard_routine WHERE id = 1"),
  putRoutine: stmt(`INSERT INTO dashboard_routine (id,url,token,updated_at) VALUES (1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET url=excluded.url, token=excluded.token, ran_at=NULL, session_url=NULL, error=NULL, updated_at=excluded.updated_at`),
  dropRoutine: stmt("DELETE FROM dashboard_routine WHERE id = 1"),
  routineRan: stmt("UPDATE dashboard_routine SET ran_at = ?, session_url = ?, error = ? WHERE id = 1"),
};
