#!/usr/bin/env node
// See a room as its reader does: sign a browser in with the room's agent token and screenshot pages.
//
//   node tools/see.mjs <room url> [path-or-query …] [--out dir] [--width 1400] [--height 900] [--wait ms]
//   node tools/see.mjs https://strata.example.com/u/me/ "?board=b-123" "?board=b-123&resource=res-456"
//
// The token is STRATA_AGENT_TOKEN, sent as a bearer to <room>api/agent/v1/signin; where a proxy already adds
// the room's token to every request (a cloud session's), leave it unset. The sign-in lasts an hour, can't mint
// tokens or reach admin, and its timings stay out of the room's numbers. A read token's sign-in only looks.
// Each page's console errors and failed requests are printed beside its screenshot: the friction a person meets.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(`--${name}`); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = flag("out", "see"), width = Number(flag("width", 1400)), height = Number(flag("height", 900)), wait = Number(flag("wait", 2500));
const [room, ...paths] = args;
if (!room || !/^https?:\/\//.test(room)) { console.error("usage: node tools/see.mjs <room url, e.g. https://host/u/name/> [path-or-query …] [--out dir]"); process.exit(2); }
const base = room.endsWith("/") ? room : `${room}/`;
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const token = process.env.STRATA_AGENT_TOKEN;

const { chromium } = await import("playwright");
const browser = await chromium.launch({
  ...(process.env.STRATA_CHROMIUM ? { executablePath: process.env.STRATA_CHROMIUM } : {}),
  ...(proxy && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(base) ? { proxy: { server: proxy } } : {}),
});
try {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const signin = await ctx.request.get(`${base}api/agent/v1/signin`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, maxRedirects: 0 });
  if (signin.status() !== 302) { console.error(`✗ sign-in refused (${signin.status()}): ${await signin.text()}`); process.exit(1); }
  console.log("✓ signed in as the room's agent for an hour");
  mkdirSync(out, { recursive: true });
  const page = await ctx.newPage();
  const trouble = [];
  page.on("pageerror", (e) => trouble.push(`page error: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") trouble.push(`console: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 400) trouble.push(`${r.status()} ${r.request().method()} ${r.url().replace(base, "")}`); });
  for (const [i, p] of (paths.length ? paths : [""]).entries()) {
    trouble.length = 0;
    const url = /^https?:/.test(p) ? p : new URL(p.replace(/^\//, ""), base).href;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(wait);
    const file = join(out, `${String(i + 1).padStart(2, "0")}.png`);
    await page.screenshot({ path: file });
    console.log(`\n${file} ← ${url}`);
    for (const t of trouble) console.log(`  ! ${t}`);
  }
} finally {
  await browser.close();
}
