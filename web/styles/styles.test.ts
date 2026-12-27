// An unimported sheet fails silently and a doubly imported one lands where esbuild decides; catch both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const walk = (dir: string, keep: (n: string) => boolean): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p, keep) : keep(n) ? [p] : [];
});
const ROOTS = ["web"];
const sheets = ROOTS.flatMap((r) => walk(r, (n) => n.endsWith(".css"))).map((p) => normalize(p));
const modules = ROOTS.flatMap((r) => walk(r, (n) => /\.(tsx?|jsx?|mjs)$/.test(n) && !/\.test\./.test(n)));

const imports = modules.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(/^\s*import\s+["'](\.{1,2}\/[^"']+\.css)["'];/gm)]
    .map((m) => ({ from: file, sheet: normalize(join(dirname(file), m[1])) })));

// The dashboard, the lake and a share link's reader are bundles of their own: each may take a sheet the room's bundle takes too, once,
// and the sheets under each one's own surface are its alone.
const DASH = normalize("web/dashboard.tsx");
const SHARE = normalize("web/share.tsx");
const LAKE = normalize("web/lake.tsx");
const LAKE_OWN = normalize("web/surfaces/lake");
const SHARE_OWN = normalize("web/surfaces/share");
const DASH_OWN = normalize("web/surfaces/dashboard");
test("every stylesheet under web/ is imported, and only once in each bundle", () => {
  for (const sheet of sheets) {
    const room = imports.filter((i) => i.sheet === sheet && normalize(i.from) !== DASH && normalize(i.from) !== SHARE && normalize(i.from) !== LAKE).map((i) => i.from);
    const dash = imports.filter((i) => i.sheet === sheet && normalize(i.from) === DASH).length;
    const share = imports.filter((i) => i.sheet === sheet && normalize(i.from) === SHARE).length;
    assert.ok(dash <= 1, `${sheet} is imported ${dash} times by the dashboard`);
    assert.ok(share <= 1, `${sheet} is imported ${share} times by the share page`);
    const lake = imports.filter((i) => i.sheet === sheet && normalize(i.from) === LAKE).length;
    if (sheet.startsWith(LAKE_OWN)) { assert.equal(lake, 1, `${sheet} is the lake's and imported by it once`); assert.equal(room.length + dash + share, 0, `${sheet} is the lake's alone`); continue; }
    assert.equal(lake, 0, `${sheet} is not the lake's`);
    if (sheet.startsWith(SHARE_OWN)) { assert.equal(share, 1, `${sheet} is the share page's and imported by it once`); assert.equal(room.length + dash, 0, `${sheet} is the share page's alone`); continue; }
    if (sheet.startsWith(DASH_OWN)) { assert.equal(dash, 1, `${sheet} is the dashboard's and imported by it once`); assert.equal(room.length, 0, `${sheet} is the dashboard's alone`); continue; }
    assert.equal(room.length, 1, `${sheet} is imported ${room.length} times${room.length ? ` (${room.join(", ")})` : ""}`);
  }
  for (const { from, sheet } of imports) {
    if (/^(web)[\\/]/.test(sheet)) assert.ok(sheets.includes(sheet), `${from} imports ${sheet}, which does not exist`);
  }
});

test("main.tsx opens with the tokens and the base, and ends its pinned list with glass", () => {
  const pinned = imports.filter((i) => normalize(i.from) === normalize("web/main.tsx")).map((i) => i.sheet);
  const at = (p: string) => pinned.indexOf(normalize(p));
  assert.ok(at("web/styles/tokens.css") >= 0 && at("web/styles/tokens.css") < at("web/styles/base.css"), "tokens before base");
  const own = pinned.filter((p) => !p.startsWith(normalize("web/vendor")) && p !== normalize("web/shell/layers.css") && p !== normalize("web/surfaces/library/library.css"));
  assert.equal(own[0], normalize("web/styles/tokens.css"));
  assert.equal(own[own.length - 1], normalize("web/styles/glass.css"), "glass overrides every screen, so it is last");
});
