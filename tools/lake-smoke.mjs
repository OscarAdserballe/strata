import assert from "node:assert/strict";
import { chromium } from "playwright";

// node tools/lake-smoke.mjs [base]: the lake says one thing by the hour while every goal stays in view; what is written for a day, its hours and its goals are saved and come back; a new tab opens from the saved copy, with the server away too.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const state = async () => (await fetch(`${base}/api/lake`)).json();
const until = async (what, ok) => { for (let i = 0; i < 80; i++) { if (ok(await state())) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`never saved: ${what}`); };
const run = Date.now().toString(36), errors = [];
const write = async (method, path, body, rev) => { const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "Idempotency-Key": `lake-${crypto.randomUUID()}`, ...(rev === undefined ? {} : { "If-Match": `"${rev}"` }) }, body: JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path}: ${r.status} ${await r.text()}`); };
const D = new Date(Date.now() - 86_400_000), date = (n) => new Date(Date.UTC(D.getUTCFullYear(), D.getUTCMonth(), D.getUTCDate() + n)).toISOString().slice(0, 10);
// an earlier run's days are cleared, so the page asks again
{
  const s = await state();
  for (const n of [0, 1, 2]) { const k = `day-${date(n)}`; if (s.texts[k]?.text) await write("PUT", `/api/lake/texts/${k}`, { text: "" }, s.texts[k].rev); }
  for (const e of s.entries) await write("DELETE", `/api/lake/entries/${e.id}`);
  for (const i of s.items) if (/^Row /.test(i.name)) await write("PUT", `/api/lake/items/${i.id}`, { gone: true });
  for (const n of [0, 1]) await write("PUT", `/api/lake/hours/${date(n)}`, { hours: 0 });
}
const context = await browser.newContext({ viewport: { width: 1440, height: 816 }, timezoneId: "UTC" });
const open = async (when, h = 816) => {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: h });
  await page.clock.install({ time: new Date(when) });
  await page.goto(`${base}/lake`);
  await page.locator(".lk-house").waitFor();
  return page;
};
const now = (page) => page.locator(".lk-now");
const win = (page, name) => page.locator(".lk-win", { has: page.locator("b", { hasText: new RegExp(`^${name}$`) }) });
const lightOf = (page, name) => win(page, name).locator("i").evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--b")));
try {
  const eve = await open(`${date(0)}T21:00:00Z`);
  const lines = `Oil the gate ${run}.\nStart with the hinge.\nThen the latch.`;
  await now(eve).locator("textarea").fill(lines);
  await eve.clock.runFor(700);
  await until("tomorrow's text", (s) => s.texts[`day-${date(1)}`]?.text === lines);
  await until("the fire", (s) => s.entries.some((e) => e.item === "tom" && e.day === date(0)));
  await now(eve).getByLabel("hours of deep work today").fill("2.5");
  await until("the hours", (s) => s.hours[date(0)] === 2.5);
  await now(eve).getByText("Leave it for the morning").click();
  await now(eve).getByText("the day is closed").waitFor();
  assert.equal(await lightOf(eve, "Deep work"), 1);
  await eve.close();
  console.log("✓ evening: a text of any length and the hours are saved as they are written");

  const am = await open(`${date(1)}T08:00:00Z`);
  await now(am).getByText("Last night you wrote").waitFor();
  assert.equal(await now(am).locator("h2").innerText(), `Oil the gate ${run}.`, "the first line stands large");
  assert.match(await now(am).locator(".lk-rest").innerText(), /Then the latch/);
  assert.equal(await lightOf(am, "Deep work"), 0, "a day's window goes out in the morning");
  await now(am).getByText("Begin").click();
  await am.clock.runFor(31 * 60_000);
  await now(am).getByText("Stop").click();
  await until("the time counted", (s) => s.hours[date(1)] === 0.5);
  await now(am).getByText("Back to the page").click();
  // yesterday is a click away, and its hours can still be put right
  await am.locator(".lk-days button").nth(6).click();
  await now(am).getByText("Yesterday").waitFor();
  await now(am).getByLabel("hours of deep work").fill("3");
  await until("yesterday's hours", (s) => s.hours[date(0)] === 3);
  await now(am).getByText("Back to today").click();
  console.log("✓ morning: last night's words, the focus clock, and a day looked back on");

  await win(am, "One kindness").locator("button").click();
  await am.locator(".lk-panel textarea").fill(`Bread for the neighbour ${run}`);
  await am.locator(".lk-panel").getByText("Light it").click();
  await until("the kindness", (s) => s.entries.some((e) => e.item === "kind" && e.text.includes(run)));
  assert.equal(await lightOf(am, "One kindness"), 1);
  await am.locator(".lk-panel").getByLabel("One line about it").fill(`A small thing ${run}`);
  await am.keyboard.press("Enter");
  await until("the line", (s) => s.items.find((i) => i.id === "kind").line === `A small thing ${run}`);
  await am.locator(".lk-floor.week h3 button").click();
  await am.locator(".lk-panel").getByLabel("Name").fill(`Row ${run}`);
  await am.keyboard.press("Enter");
  await until("the new goal", (s) => s.items.some((i) => i.name === `Row ${run}` && i.period === "week"));
  await win(am, `Row ${run}`).locator("button").click();
  await am.locator(".lk-panel").getByText("Take it off the lake").click();
  await until("the goal gone", (s) => !s.items.some((i) => i.name === `Row ${run}`));
  await am.getByText("Put it back").click();
  await until("the goal back", (s) => s.items.some((i) => i.name === `Row ${run}`));
  await am.getByText("Gift list").click();
  await am.locator(".lk-panel textarea").fill(`A blue bowl ${run}`);
  await am.clock.runFor(700);
  await until("the gift", (s) => s.texts.gifts.text === `A blue bowl ${run}`);
  await am.keyboard.press("Escape");
  console.log("✓ goals: lit, given a line, added, taken off and put back; lists are kept");

  for (const h of [816, 700]) {
    await am.setViewportSize({ width: 1440, height: h });
    // the house draws smaller once the browser says it was resized, a moment after the call returns
    await am.waitForFunction(() => document.querySelector(".lk-lists").getBoundingClientRect().bottom <= innerHeight + 1, null, { timeout: 5000, polling: 50 }).catch(() => {});
    const hidden = await am.evaluate(() => [...document.querySelectorAll(".lk-win, .lk-lists, .lk-go a, .lk-goal text")].filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.top < 0 || r.right > innerWidth + 1 || r.left < 0; }).map((el) => el.textContent));
    assert.deepEqual(hidden, [], `everything is in view at ${h} px`);
  }
  assert.match(await am.locator(".lk-go").getByText("Dispatch").getAttribute("href"), /\/dispatch$/);
  await am.close();

  const pm = await open(`${date(1)}T13:00:00Z`);
  await now(pm).getByText(/Read (today’s|the latest) digest/).waitFor();
  await now(pm).getByText("Open it").click();
  await pm.waitForURL((u) => !u.pathname.endsWith("/lake"));
  await pm.goto(`${base}/lake`);
  await until("the digest opened", (s) => s.entries.filter((e) => e.item === "digest" && e.day === date(1)).length === 1);
  await now(pm).getByRole("heading", { name: "What moved?" }).waitFor();
  await now(pm).getByText("Later").click();
  await now(pm).getByRole("heading", { name: "What moved?" }).waitFor({ state: "detached" });
  await pm.close();
  console.log("✓ afternoon: the digest lights as it opens, then the check-in, which can wait");

  // the tab closes on words not yet saved
  const last = await open(`${date(1)}T21:00:00Z`);
  await now(last).locator("textarea").fill(`Closed at once ${run}`);
  await last.close({ runBeforeUnload: false });
  // the next morning opens on a part of the day with nowhere to write it
  const again = await open(`${date(2)}T08:00:00Z`);
  await until("words the tab closed on", (s) => s.texts[`day-${date(2)}`]?.text.includes(`Closed at once ${run}`));
  await again.waitForFunction(() => navigator.serviceWorker.controller);
  await again.reload(); await again.locator(".lk-house").waitFor();
  await again.waitForFunction(async () => !!(await (await caches.open("strata-off-v2-snapshot")).match(new URL("api/lake", location.href))) && !!(await (await caches.open("strata-off-v2-shell")).match("/lake")));
  await again.close();
  await context.setOffline(true);
  const off = await open(`${date(1)}T21:02:00Z`);
  await now(off).waitFor();
  assert.ok(await win(off, `Row ${run}`).count(), "the saved copy opens with the server away");
  await off.close();
  await context.setOffline(false);
  const room = await context.newPage();
  await room.goto(`${base}/`);
  const to = (name) => room.locator(".topnav a.tn-tab", { hasText: name }).getAttribute("href");
  await room.locator('.topnav a.tn-tab[href$="/lake"]').waitFor();
  assert.match(await to("Dispatch"), /\/dispatch$/, "Dispatch keeps a link of its own beside Dashboard");
  await room.close();
  assert.deepEqual(errors, []);
  console.log("✓ a new tab opens from the saved copy, offline too, and a closed tab loses nothing");
} finally { await browser.close(); }
