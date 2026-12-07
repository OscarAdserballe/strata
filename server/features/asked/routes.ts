import { q } from "../repo.ts";
import { sendJson } from "../../platform/http/http.ts";
import { route, type Route } from "../../platform/router/router.ts";
import { askedThreads } from "./asked.ts";

export const askedRoutes: Route[] = [
  route("GET", /^\/api\/boards\/([a-zA-Z0-9_-]+)\/asked$/, ({ res, params }) => {
    const board = params[0];
    if (!q.board.get(board)) { sendJson(res, 404, { error: "no such board" }); return; }
    sendJson(res, 200, { board, threads: askedThreads(board) });
  }),
];
