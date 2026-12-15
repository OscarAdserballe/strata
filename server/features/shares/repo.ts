import { stmt } from "../../platform/db/sql.ts";

export interface ShareRow { token: string; board_id: string; resource_id: string; created_at: number; revoked_at: number | null }

export const sharesRepo = {
  shareByToken: stmt<ShareRow>("SELECT token,board_id,resource_id,created_at,revoked_at FROM shares WHERE token = ?"),
  liveShareOf: stmt<ShareRow>("SELECT token,board_id,resource_id,created_at,revoked_at FROM shares WHERE resource_id = ? AND revoked_at IS NULL"),
  liveSharesOf: stmt<ShareRow>("SELECT token,board_id,resource_id,created_at,revoked_at FROM shares WHERE board_id = ? AND revoked_at IS NULL"),
  insShare: stmt("INSERT INTO shares (token,board_id,resource_id,created_at) VALUES (?,?,?,?)"),
  revokeShares: stmt("UPDATE shares SET revoked_at = ? WHERE resource_id = ? AND revoked_at IS NULL"),
  delSharesOfResource: stmt("DELETE FROM shares WHERE resource_id = ?"),
  delBoardShares: stmt("DELETE FROM shares WHERE board_id = ?"),
};
