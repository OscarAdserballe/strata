// A share link opens one source and its primer to anyone holding it, read-only: no notes, cards, Ask or other boards.
import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { logEvent } from "../../platform/events/events.ts";
import { APP, externalPath } from "../../platform/config.ts";
import { db } from "../../platform/db/db.ts";
import { now } from "../../platform/db/sql.ts";
import type { ResourceRow } from "../../platform/db/rows.ts";
import { buildStamp, contentDisposition, etagOf, sendJson, sendRanged, serveStatic } from "../../platform/http/http.ts";
import { route, stateOf, type Route } from "../../platform/router/router.ts";
import { bytesOf, kindOf, rawOpen, sliceOf } from "../sources/blobs.ts";
import { LIVE_CSP, withBridge } from "../sources/live.ts";
import type { SharedMeta } from "../../../shared/types/index.ts";
import { q } from "../repo.ts";
import type { ShareRow } from "./repo.ts";

const ID = "([a-zA-Z0-9_-]+)";
const TOKEN = "([A-Za-z0-9_-]{16,64})";
const mint = (): string => randomBytes(18).toString("base64url");

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const titleOf = (r: ResourceRow): string => (r.filename ?? "source").replace(/\.(pdf|md|txt|html?)$/i, "");

/** The shared source and its primer, or null when the link was never made, taken back, or its source is gone. */
function opened(token: string): { share: ShareRow; src: ResourceRow; primer: ResourceRow | null } | null {
  const share = q.shareByToken.get(token);
  if (!share || share.revoked_at) return null;
  const src = q.resource.get(share.board_id, share.resource_id) as ResourceRow | undefined;
  if (!src) return null;
  const pid = q.primerOf.get(src.id)?.primer_id;
  const primer = pid ? (q.resource.get(share.board_id, pid) as ResourceRow | undefined) ?? null : null;
  return { share, src, primer };
}

const STYLE = `body{margin:0;background:#fbf8f2;color:#6c6861;font-family:Georgia,serif;display:grid;place-items:center;min-height:100vh}
.gone{text-align:center;font-style:italic;font-size:18px;padding:20px}`;

const gone = (res: ServerResponse): void => {
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Strata</title><style>${STYLE}</style></head><body><p class="gone">This link was taken back, or never was.</p></body></html>`);
};

/** A live page as the room frames it, with the bridge the reader talks to, and nothing that answers a save. */
function live(res: ServerResponse, html: string): void {
  res.removeHeader("X-Frame-Options");
  res.setHeader("Content-Security-Policy", LIVE_CSP);
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  res.end(withBridge(html));
}

// the shared reader is the room's own code, served under the token so nothing loads once the link is taken back
const ASSET = "((?:chunks/|pdfjs/)?[A-Za-z0-9_][A-Za-z0-9_.-]*)";

export const sharePublicRoutes: Route[] = [
  // the room's reader, read-only: no inline script, so the room's nonce policy holds unchanged
  route("GET", new RegExp(`^/s/${TOKEN}$`), async ({ res, ssn, params }) => {
    const o = opened(params[0]);
    if (!o) { gone(res); return; }
    const base = externalPath(`s/${params[0]}/`), v = await buildStamp();
    logEvent(db, APP, "share_view", { board: o.share.board_id, resource: o.src.id }, ssn);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
    res.end(`<!DOCTYPE html><html lang="en" data-base="${esc(base)}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#faf9f7"><title>${esc(titleOf(o.src))}</title><link rel="stylesheet" href="${base}dist/share.css?v=${v}"></head><body><div id="share"></div><script type="module" src="${base}dist/share.js?v=${v}"></script></body></html>`);
  }),

  route("GET", new RegExp(`^/s/${TOKEN}/meta$`), ({ res, params }) => {
    const o = opened(params[0]);
    if (!o) { sendJson(res, 404, { error: "this link was taken back" }); return; }
    const meta: SharedMeta = { title: titleOf(o.src), filename: o.src.filename ?? "source", kind: kindOf(o.src), primer: !!o.primer?.bytes_len, originUrl: o.src.origin_url ?? null };
    res.setHeader("X-Robots-Tag", "noindex");
    sendJson(res, 200, meta);
  }),

  route("GET", new RegExp(`^/s/${TOKEN}/primer$`), ({ res, params }) => {
    const o = opened(params[0]);
    if (!o?.primer?.bytes_len) { gone(res); return; }
    live(res, bytesOf(o.primer.id)?.toString("utf-8") ?? "");
  }),

  route("GET", new RegExp(`^/s/${TOKEN}/source$`), ({ req, res, params }) => {
    const o = opened(params[0]);
    if (!o) { gone(res); return; }
    const r = o.src, kind = kindOf(r);
    if (kind === "html" && r.bytes_len) { live(res, bytesOf(r.id)?.toString("utf-8") ?? ""); return; }
    res.setHeader("X-Robots-Tag", "noindex");
    if (kind === "pdf" && r.bytes_len) {
      sendRanged(req, res, {
        len: r.bytes_len,
        tag: etagOf(r.id, r.bytes_len, r.created_at, r.generation ?? 0),
        type: "application/pdf",
        // a share can be revised or taken back, so the browser must ask again each time
        cache: "no-store",
        disposition: contentDisposition(r.filename ?? "source.pdf"),
        read: (start, len) => sliceOf(r.id, start, len),
        open: (start, end) => rawOpen(r.id, r.bytes_len as number, start, end),
      });
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(r.text ?? (r.bytes_len ? bytesOf(r.id)?.toString("utf-8") ?? "" : ""));
  }),

  route("GET", new RegExp(`^/s/${TOKEN}/(pdf\\.worker\\.min\\.js|dist/${ASSET})$`), async ({ req, res, params }) => {
    if (!opened(params[0])) { gone(res); return; }
    await serveStatic(req, res, `/${params[1]}`, "");
  }),
];

export const shareRoutes: Route[] = [
  // a primer is shared through the source it is for, so the coworker gets both
  route("POST", new RegExp(`^/api/boards/${ID}/resources/${ID}/share$`), ({ res, ssn, params, commit }) => {
    const [boardId, asked] = params;
    if (!q.resource.get(boardId, asked)) { sendJson(res, 404, { error: "no such source" }); return; }
    const rid = q.primerFor.get(asked)?.resource_id ?? asked;
    commit(() => {
      const had = q.liveShareOf.get(rid);
      const token = had?.token ?? mint();
      if (!had) q.insShare.run(token, boardId, rid, now());
      logEvent(db, APP, "share_make", { board: boardId, resource: rid, fresh: !had }, ssn);
      return { status: 200, body: { token, path: externalPath(`s/${token}`), state: stateOf(boardId) } };
    });
  }, { receipt: "atomic" }),

  route("DELETE", new RegExp(`^/api/boards/${ID}/resources/${ID}/share$`), ({ res, ssn, params, commit }) => {
    const [boardId, asked] = params;
    if (!q.resource.get(boardId, asked)) { sendJson(res, 404, { error: "no such source" }); return; }
    const rid = q.primerFor.get(asked)?.resource_id ?? asked;
    commit(() => {
      q.revokeShares.run(now(), rid);
      logEvent(db, APP, "share_revoke", { board: boardId, resource: rid }, ssn);
      return { status: 200, body: { state: stateOf(boardId) } };
    });
  }, { receipt: "atomic" }),
];
