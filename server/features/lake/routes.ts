import { sendJson } from "../../platform/http/http.ts";
import { route, type Route } from "../../platform/router/router.ts";
import { addEntry, checkKey, dropEntry, lakeOf, putHours, putItem, putText, textOf } from "./lake.ts";

export const lakeRoutes: Route[] = [
  route("GET", "/api/lake", ({ res }) => { sendJson(res, 200, lakeOf()); }),

  route("PUT", /^\/api\/lake\/items\/([a-z0-9_]{2,40})$/, async ({ params, body, commit }) => {
    const b = await body<Record<string, unknown>>();
    commit(() => ({ status: 200, body: putItem(params[0], b) }));
  }, { receipt: "atomic" }),

  route("POST", "/api/lake/entries", async ({ body, commit }) => {
    const b = await body<Record<string, unknown>>();
    commit(() => ({ status: 201, body: addEntry(b) }));
  }, { receipt: "atomic" }),
  route("DELETE", /^\/api\/lake\/entries\/(l_[a-z0-9]{8,32})$/, ({ params, commit }) => {
    commit(() => { dropEntry(params[0]); return { status: 200, body: { ok: true } }; });
  }, { receipt: "atomic" }),

  route("PUT", /^\/api\/lake\/hours\/([0-9-]{10})$/, async ({ params, body, commit }) => {
    const b = await body<{ hours?: unknown }>();
    commit(() => ({ status: 200, body: putHours(params[0], b.hours) }));
  }, { receipt: "atomic" }),

  // Every new tab is another copy of the page, so a text written over an older rev is a 409 carrying the current one.
  route("PUT", /^\/api\/lake\/texts\/([a-z0-9-]{4,20})$/, async ({ params, body, commit, ifMatch }) => {
    const b = await body<{ text?: unknown }>(), key = checkKey(params[0]);
    commit(() => {
      ifMatch(textOf(key).rev, () => textOf(key));
      return { status: 200, body: putText(key, b.text) };
    });
  }, { receipt: "atomic" }),
];
