// A share link opens one source and its primer to anyone holding it, read-only: no notes, cards, Ask or other boards.
import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { logEvent } from "../../platform/events/events.ts";
import { APP, externalPath } from "../../platform/config.ts";
import { db } from "../../platform/db/db.ts";
import { now } from "../../platform/db/sql.ts";
import type { ResourceRow } from "../../platform/db/rows.ts";
import { contentDisposition, etagOf, sendJson, sendRanged } from "../../platform/http/http.ts";
import { route, stateOf, type Route } from "../../platform/router/router.ts";
import { bytesOf, kindOf, rawOpen, sliceOf } from "../sources/blobs.ts";
import { LIVE_CSP } from "../sources/live.ts";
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

const STYLE = `*{box-sizing:border-box}html,body{height:100%}body{margin:0;background:#fbf8f2;color:#403d38;font-family:Georgia,serif;display:flex;flex-direction:column}
header{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;padding:12px 20px;border-bottom:1px solid #e7e1d6;background:#fbf8f2}
h1{font-size:18px;font-weight:normal;margin:0;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
nav{display:flex;gap:4px}nav a{font:12px ui-monospace,monospace;color:#6c6861;text-decoration:none;padding:4px 10px;border:1px solid #e1dacd;border-radius:12px}
nav a[aria-current]{background:#403d38;color:#fbf8f2;border-color:#403d38}
.by{font:11px ui-monospace,monospace;color:#9a948a;letter-spacing:.04em}
iframe{flex:1;border:0;width:100%;background:#fff}
.prose{flex:1;overflow:auto;padding:28px 20px}.prose div{max-width:72ch;margin:0 auto;white-space:pre-wrap;line-height:1.6;font-size:16px}
.gone{margin:auto;text-align:center;font-style:italic;color:#6c6861;font-size:18px;padding:20px}`;

function page(res: ServerResponse, status: number, title: string, body: string): void {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`);
}

const gone = (res: ServerResponse): void =>
  page(res, 404, "Strata", `<p class="gone">This link was taken back, or never was.</p>`);

/** Lets the share page frame it, and nothing else. */
function framed(res: ServerResponse, csp: string): void {
  res.removeHeader("X-Frame-Options");
  res.setHeader("Content-Security-Policy", csp);
}

export const sharePublicRoutes: Route[] = [
  route("GET", new RegExp(`^/s/${TOKEN}$`), ({ res, url, ssn, params }) => {
    const o = opened(params[0]);
    if (!o) { gone(res); return; }
    const { src, primer } = o;
    const view = url.searchParams.get("view") === "paper" || !primer ? "paper" : "primer";
    const base = externalPath(`s/${params[0]}`);
    const tab = (v: string, label: string) => `<a href="${base}${v === "primer" ? "" : "?view=paper"}"${view === v ? ` aria-current="page"` : ""}>${label}</a>`;
    const kind = kindOf(src);
    const shown = view === "primer"
      ? `<iframe title="primer" src="${base}/primer"></iframe>`
      : kind === "pdf" || kind === "html" ? `<iframe title="${esc(titleOf(src))}" src="${base}/source"></iframe>`
      : `<main class="prose"><div>${esc(src.text ?? "")}</div></main>`;
    logEvent(db, APP, "share_view", { board: o.share.board_id, resource: src.id, view }, ssn);
    page(res, 200, titleOf(src), `<header><h1>${esc(titleOf(src))}</h1>${primer ? `<nav>${tab("primer", "primer")}${tab("paper", "paper")}</nav>` : ""}<span class="by">shared from Strata · read-only</span></header>${shown}`);
  }),

  // the primer runs on an opaque origin, as in the room, without the bridge: nothing here answers it
  route("GET", new RegExp(`^/s/${TOKEN}/primer$`), ({ res, params }) => {
    const o = opened(params[0]);
    if (!o?.primer?.bytes_len) { gone(res); return; }
    framed(res, LIVE_CSP);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
    res.end(bytesOf(o.primer.id)?.toString("utf-8") ?? "");
  }),

  route("GET", new RegExp(`^/s/${TOKEN}/source$`), ({ req, res, params }) => {
    const o = opened(params[0]);
    if (!o) { gone(res); return; }
    const r = o.src, kind = kindOf(r);
    if (kind === "html" && r.bytes_len) {
      framed(res, LIVE_CSP);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
      res.end(bytesOf(r.id)?.toString("utf-8") ?? "");
      return;
    }
    if (kind === "pdf" && r.bytes_len) {
      // the browser's own PDF viewer won't open under a sandbox, so this frame is limited by type and ancestry
      framed(res, "frame-ancestors 'self'");
      res.setHeader("X-Robots-Tag", "noindex");
      sendRanged(req, res, {
        len: r.bytes_len,
        tag: etagOf(r.id, r.bytes_len, r.created_at, r.generation ?? 0),
        type: "application/pdf",
        disposition: contentDisposition(r.filename ?? "source.pdf").replace(/^attachment/, "inline"),
        read: (start, len) => sliceOf(r.id, start, len),
        open: (start, end) => rawOpen(r.id, r.bytes_len as number, start, end),
      });
      return;
    }
    gone(res);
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
