import { stmt, activity } from "../../platform/db/sql.ts";
import type { ResourceRow } from "../../platform/db/rows.ts";

export const registerRepo = {
  // Pin the covering index: without fresh ANALYZE stats SQLite picks the id index and visits large rows.
  allResources: stmt<ResourceRow & { board_title: string; board_type: string | null }>(
    `SELECT r.id,r.board_id,r.filename,r.mime,NULL AS text,r.tokens,r.included,r.created_at,r.kind,
            r.origin_url,r.bytes_len,r.done_at, b.title AS board_title, b.type AS board_type
     FROM resources r INDEXED BY resources_metadata JOIN boards b ON b.id = r.board_id
     WHERE b.type IS NULL OR b.type != 'eval'
     ORDER BY r.created_at ASC, r.id ASC`),
  readProgressAll: activity<{ resource: string | null; deepest: number | null; ms: number | null; at: number | null }>(
    "SELECT resource,MAX(deepest) deepest,SUM(ms) ms,MAX(at) at FROM activity_read GROUP BY resource"),
  readViewsAll: activity<{ resource: string | null; at: number | null }>(
    "SELECT resource,MAX(at) at FROM activity_views GROUP BY resource"),
  treeStateAll: stmt<{ resource_id: string; busy: number; failed: number }>(
    `SELECT resource_id,
       SUM(CASE WHEN status IN ('preparing','queued','running','carding') THEN 1 ELSE 0 END) AS busy,
       SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS failed
     FROM trees GROUP BY resource_id`),
  pairDecksAll: stmt<{ board_id: string; id: string; resource_id: string; deck: string }>(
    `SELECT board_id,id,resource_id,deck FROM pairs WHERE resource_id IS NOT NULL AND deck IS NOT NULL`),
  pairsAll: stmt<{ board_id: string; id: string; resource_id: string | null }>(
    `SELECT board_id,id,resource_id FROM pairs WHERE resource_id IS NOT NULL`),
  deckSeenAll: activity<{ slug: string; n: number }>(
    "SELECT c.course slug,COUNT(DISTINCT c.id) n FROM activity_cards a JOIN cards c ON c.id=a.card WHERE a.seen>0 GROUP BY c.course"),
  projectsAll: stmt<{ id: string; title: string; purpose: string | null; ends_at: string | null; archived_at: number | null; starred_at: number | null; touched_at: number | null }>(
    "SELECT id,title,purpose,ends_at,archived_at,starred_at,touched_at FROM boards WHERE (type IS NULL OR type NOT IN ('eval','inbox'))"),
  groupsAll: stmt<{ board_id: string; id: string; name: string; ord: number; by_date: string | null }>(
    "SELECT board_id,id,name,ord,by_date FROM board_groups ORDER BY board_id, ord ASC, created_at ASC"),
  placesAll: stmt<{ board_id: string; item: string; group_id: string | null; ord: number | null; pinned: number }>(
    "SELECT board_id,item,group_id,ord,pinned FROM board_places"),
  // Boards lead both joins, so imports and resources are read by index, wherever the page was moved to.
  digestPage: stmt<{ boardId: string; resourceId: string }>(
    `SELECT r.board_id AS boardId, r.id AS resourceId FROM (
       SELECT i.resource_id AS id FROM boards b
       CROSS JOIN imports i ON i.board_id = b.id AND i.origin_ref = 'digest/today' AND i.origin = 'digest' AND i.stage = 'imported'
       ORDER BY i.created_at DESC LIMIT 1) page
     CROSS JOIN boards home CROSS JOIN resources r ON r.board_id = home.id AND r.id = page.id LIMIT 1`),
  hoursAll: activity<{ hour: number; ms: number; cards: number }>("SELECT hour,ms,cards FROM activity_hours ORDER BY hour"),
  keptSince: stmt<{ course: string; created_at: number }>("SELECT course, created_at FROM card_keeps WHERE created_at >= ? ORDER BY created_at ASC"),
};
