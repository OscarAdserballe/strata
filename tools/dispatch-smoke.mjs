import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

// node tools/dispatch-smoke.mjs [base]: Dispatch is one board of cards that open full-page; it draws a page posted while the board is open, on a phone too, keeps picked words a selection in Read and opens a note on them in Note, keeps a page open when another thread arrives, drops threads from a page, with x and d on the board, and from Thinking, greys a sent card where it sits, To-do opens from the header, starred threads sit on top and groups reorder, and Reopen in the archive sends a thread back.
const base = (process.argv[2] || "http://127.0.0.1:8804").replace(/\/+$/, "");
let n = 0;
const key = () => `smoke-${Date.now().toString(36)}-${++n}`;
const api = async (path, method = "GET", body) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : { "Idempotency-Key": key() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`); return res.json();
};
const token = (await api("/api/agent/tokens", "POST", { name: "dispatch smoke", write: true })).token;
const tool = async (name, args) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; assert.ok(!res.isError, res.content?.[0]?.text); return res.content[0].text;
};
const run = Date.now().toString(36);
const tid = () => "t_" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
async function thread(title, stage = "backlog") { const id = tid(); await api("/api/dashboard/tasks", "POST", { id, title, body: "", area: "work", stage }); return id; }
const stageOf = async (id) => (await api("/api/dashboard")).tasks.find((t) => t.id === id)?.stage ?? null;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const FRESH = `Smoke ${run}: a page posted while the board is open`;
  const card = (p, title) => p.locator(".db-card").filter({ hasText: title });
  // a page posted after the board was read draws without a reload
  const fresh = await thread(FRESH);
  await api(`/api/dashboard/tasks/${fresh}/send`, "POST", {});
  await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
  assert.match(page.url(), /\/dispatch\?view=board/, "a bare /dashboard opens Dispatch");
  await card(page, FRESH).waitFor({ timeout: 10000 });
  assert.ok(await card(page, FRESH).evaluate((e) => e.classList.contains("implementing")), "a thread with Claude is a grey card");
  await tool("dashboard_post", { key: key(), id: fresh, page: "<!doctype html><html><body><h1>Posted while you looked</h1></body></html>",
    ask: "See what I sent once a thread is in Dispatch.", heard: "Two fields above every page: the ask, and how Claude read it." });
  await card(page, FRESH).and(page.locator(".decide")).waitFor({ timeout: 40000 });
  await card(page, FRESH).locator(".db-open").click();
  await page.locator(".db-page").waitFor({ timeout: 5000 });
  const frame = await (await page.waitForSelector(".ws-sheet iframe.html-frame", { timeout: 15000 })).contentFrame();
  await frame.waitForSelector("text=Posted while you looked", { timeout: 15000 });
  console.log("✓ a page posted while the board is open turns its grey card plain and opens full-page");
  assert.equal(await page.locator(".ws-ask p").first().textContent(), "See what I sent once a thread is in Dispatch.");
  assert.equal(await page.locator(".ws-ask .heard p").textContent(), "Two fields above every page: the ask, and how Claude read it.");
  if (process.env.DISPATCH_SHOT) await page.screenshot({ path: process.env.DISPATCH_SHOT });
  assert.ok(await page.locator(".db-panel.ws-ask").isHidden(), "the ask folds into one bar");
  await page.keyboard.press("h");
  await page.locator(".db-panel.ws-ask").waitFor({ timeout: 2000 });
  await page.keyboard.press("Escape");
  assert.ok(await page.locator(".db-panel.ws-ask").isHidden(), "Esc folds the ask before it closes the page");
  assert.ok(await page.locator(".db-page").isVisible());
  console.log("✓ the ask and how Claude read it fold behind Heard, h opens them");

  // the reader's Read / Highlight / Note switch is on the card too, one setting: in Read picked words stay a selection, to copy
  await page.locator(".db-top").getByRole("button", { name: "More" }).click();
  const modes = page.locator(".db-page .pick-modes");
  assert.deepEqual(await modes.locator(".pick-mode").allTextContents(), ["Read", "Highlight", "Note"]);
  await modes.getByRole("radio", { name: "Read", exact: true }).click();
  await frame.locator("h1").selectText();
  await frame.locator("h1").dispatchEvent("mouseup");
  await page.waitForTimeout(400);
  assert.equal(await frame.locator(".fi-edit").count(), 0, "Read opens no note");
  assert.equal(await frame.evaluate(() => getSelection().toString().trim()), "Posted while you looked", "Read keeps the selection to copy");
  console.log("✓ in Read, picked words on a Dispatch page stay a selection");

  // in Note, picked words open a note at once, as in the reader: no Mark button, no chips
  await modes.getByRole("radio", { name: "Note", exact: true }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("strata.pickMode")), "note", "Dispatch sets the reader's own mode");
  await frame.locator("h1").selectText();
  await frame.locator("h1").dispatchEvent("mouseup");
  await frame.locator(".fi-edit").waitFor({ timeout: 3000 });
  assert.equal(await page.locator(".selmenu, .markchips").count(), 0, "Dispatch offers no old Mark button or chips");
  await frame.locator(".fi-edit").fill("Say it plainer");
  await frame.locator(".fi-edit").press("Escape");
  console.log("✓ picked words on a Dispatch page open a note at once");

  // a phone draws the same page in its frame, on a sheet tall enough to read
  const phone = await browser.newContext(devices["iPhone 13"]);
  try {
    const pp = await phone.newPage();
    await pp.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
    await card(pp, FRESH).locator(".db-open").click({ timeout: 15000 });
    const pf = await (await pp.waitForSelector(".ws-sheet iframe.html-frame", { timeout: 15000 })).contentFrame();
    await pf.waitForSelector("text=Posted while you looked", { timeout: 15000 });
    const h = await pp.locator(".ws-sheet").evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(h > 400, `the sheet on a phone is ${h}px tall`);
  } finally { await phone.close(); }
  console.log("✓ a phone draws the page in its frame");

  // a thread arriving while a page is open doesn't take the sheet
  const shown = frame;
  const later = await thread(`Smoke ${run}: a thread that arrives later`);
  await api(`/api/dashboard/tasks/${later}/send`, "POST", {});
  await tool("dashboard_post", { key: key(), id: later, page: "<!doctype html><html><body><h1>Arrived later</h1></body></html>" });
  await page.locator(".db-strip").getByText(`Smoke ${run}: a thread that arrives later`).waitFor({ timeout: 40000 });
  await page.waitForTimeout(500);
  await shown.waitForSelector("text=Posted while you looked", { timeout: 2000 });
  assert.equal(await page.locator(".db-title").textContent(), FRESH);
  console.log("✓ a new thread doesn't replace the page being read");
  await api(`/api/dashboard/tasks/${later}`, "PATCH", { stage: "dropped", cleared: true });

  // Drop on the open page takes the thread off the board
  await page.locator(".db-acts").getByRole("button", { name: /^Drop/ }).click();
  for (let i = 0; i < 20 && (await stageOf(fresh)) !== null; i++) await page.waitForTimeout(250);
  assert.equal(await stageOf(fresh), null, "a dropped thread leaves the board");
  if (await page.locator(".db-page").count()) await page.keyboard.press("Escape");
  await card(page, FRESH).waitFor({ state: "detached", timeout: 5000 });
  console.log("✓ Drop on an open page");

  // on the board, x marks cards and d drops every marked one; s on a card greys it where it sits
  const pair = [], SENT = `Smoke ${run}: sent from the board`;
  for (const title of [`Smoke ${run}: marked one`, `Smoke ${run}: marked two`, SENT]) {
    const id = await thread(title);
    await api(`/api/dashboard/tasks/${id}/send`, "POST", {});
    await tool("dashboard_post", { key: key(), id, page: `<!doctype html><html><body><h1>${title}</h1></body></html>` });
    pair.push(id);
  }
  await page.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
  for (const i of [0, 1]) { await card(page, `Smoke ${run}: marked ${i ? "two" : "one"}`).locator(".db-open").focus(); await page.keyboard.press("x"); }
  await page.locator(".db-sel").getByText("2 marked").waitFor({ timeout: 3000 });
  await page.keyboard.press("d");
  for (let i = 0; i < 20 && ((await stageOf(pair[0])) !== null || (await stageOf(pair[1])) !== null); i++) await page.waitForTimeout(250);
  assert.deepEqual([await stageOf(pair[0]), await stageOf(pair[1])], [null, null], "x then d drops both marked threads");
  const before = await page.locator(".db-card").evaluateAll((els) => els.map((e) => e.dataset.card));
  await card(page, SENT).locator(".db-open").focus();
  await page.keyboard.press("s");
  await card(page, SENT).and(page.locator(".implementing")).waitFor({ timeout: 5000 });
  const after = await page.locator(".db-card").evaluateAll((els) => els.map((e) => e.dataset.card));
  assert.deepEqual(after, before, "a sent card stays where it was");
  if (process.env.DISPATCH_BOARD_SHOT) await page.screenshot({ path: process.env.DISPATCH_BOARD_SHOT });
  console.log("✓ x and d drop marked cards; s greys a card where it sits");

  // Drop in a Thinking doc
  const think = await thread(`Smoke ${run}: a thought not worth keeping`, "thinking");
  await page.goto(`${base}/dashboard?view=thinking`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: `Smoke ${run}: a thought not worth keeping` }).click();
  await page.locator(".doc-foot").getByRole("button", { name: "Drop" }).click();
  for (let i = 0; i < 20 && (await stageOf(think)) !== null; i++) await page.waitForTimeout(250);
  assert.equal(await stageOf(think), null, "a dropped Thinking thread leaves the board");
  console.log("✓ Drop in a Thinking doc");

  // To-do sits in the header and opens the list from any view
  const kept = await thread(`Smoke ${run}: a thread kept in to-do`, "todo");
  await page.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
  await page.locator(".dh-todo").click();
  await page.waitForSelector(`text=Smoke ${run}: a thread kept in to-do`, { timeout: 5000 });
  assert.equal(await page.locator(".dh-todo").getAttribute("aria-pressed"), "true");
  assert.match(page.url(), /view=triage&sub=todo/);
  assert.ok(await stageOf(kept));
  console.log("✓ To-do in the header opens the list");
  // a starred thread sits in its own group on top; a group moves with Alt+arrow and keeps its place after a reload
  const [sa, sb, sc] = [await thread(`Smoke ${run}: starred`), await thread(`Smoke ${run}: plain`), await thread(`Smoke ${run}: other`)];
  for (const [id, topic] of [[sa, `Alpha ${run}`], [sb, `Beta ${run}`], [sc, `Gamma ${run}`]]) { await api(`/api/dashboard/tasks/${id}`, "PATCH", { topic }); await api(`/api/dashboard/tasks/${id}/send`, "POST", {}); }
  await api(`/api/dashboard/tasks/${sa}`, "PATCH", { starred: true });
  await page.goto(`${base}/dispatch`, { waitUntil: "networkidle" });
  const tops = async () => (await page.locator(".db-group h2").allTextContents()).filter((x) => x === "★ Starred" || x.endsWith(run));
  assert.equal((await page.locator(".db-group h2").allTextContents())[0], "★ Starred");
  assert.equal(await page.locator(".db-group").first().locator(".db-card").filter({ hasText: `Smoke ${run}: starred` }).count(), 1, "the starred card is in Starred");
  assert.ok(!(await tops()).includes(`Alpha ${run}`), "its topic has nothing else, so no group");
  const [, first, second] = await tops();
  const rev = (await api("/api/dashboard/dispatch")).order.rev;
  await page.getByRole("button", { name: `Move ${first}` }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  for (let i = 0; i < 20 && (await api("/api/dashboard/dispatch")).order.rev === rev; i++) await page.waitForTimeout(250);
  assert.deepEqual(await tops(), ["★ Starred", second, first]);
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual(await tops(), ["★ Starred", second, first], "the order holds after a reload");
  await api(`/api/dashboard/tasks/${sa}`, "PATCH", { starred: false });
  console.log("✓ Starred on top, groups reorder");
  // Reopen in the archive: the notes tools sit on the sheet, and Send hands the thread back to Claude
  const old = await thread(`Smoke ${run}: a thread archived from Finish`, "todo");
  await api(`/api/dashboard/tasks/${old}/send`, "POST", {});
  await tool("dashboard_post", { key: key(), id: old, page: "<!doctype html><html><body><h1>Shipped last week</h1></body></html>", lands: "finish" });
  await api(`/api/dashboard/tasks/${old}`, "PATCH", { stage: "done", cleared: true });
  await page.goto(`${base}/dispatch?view=archive`, { waitUntil: "networkidle" });
  await page.locator(".arc-card").filter({ hasText: `Smoke ${run}: a thread archived from Finish` }).click();
  const sheet = page.locator(".arc-sheet");
  await sheet.locator(".pick-modes").waitFor({ timeout: 5000 });
  await (await (await page.waitForSelector(".arc-sheet iframe.html-frame", { timeout: 15000 })).contentFrame()).waitForSelector("text=Shipped last week", { timeout: 15000 });
  await sheet.getByRole("button", { name: "Reopen", exact: true }).click();
  await sheet.getByText("Write what's wrong as a note on the page, then Send.").waitFor({ timeout: 3000 });
  if (process.env.ARCHIVE_SHOT) await page.screenshot({ path: process.env.ARCHIVE_SHOT });
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  for (let i = 0; i < 20 && (await stageOf(old)) !== "implementing"; i++) await page.waitForTimeout(250);
  assert.equal(await stageOf(old), "implementing", "a reopened archive thread goes back to Claude");
  assert.equal(await page.locator(".arc-card").filter({ hasText: `Smoke ${run}: a thread archived from Finish` }).count(), 0, "and leaves the archive at once");
  console.log("✓ Reopen in the archive");
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
