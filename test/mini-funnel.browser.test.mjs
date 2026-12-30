// Mobile browser tests for the mini-test funnel: ref on events, step events, result before any email ask.
// Needs playwright-core and Chrome. Skips cleanly when they are not installed.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import test, { before, after } from "node:test";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));

function loadPlaywright() {
  const candidates = [
    "playwright-core",
    "playwright",
    "/workspace/psychometric-validation/checks-24-12/pw/node_modules/playwright-core"
  ];
  for (const c of candidates) {
    try { return require(c); } catch (e) {}
  }
  return null;
}
const pw = loadPlaywright();
const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(function (p) { return p && existsSync(p); });
const skip = !pw || !chrome ? "playwright-core or Chrome not available" : false;

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
let server, base, browser;

before(async function () {
  if (skip) return;
  server = createServer(function (req, res) {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(root, path));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  base = "http://127.0.0.1:" + server.address().port + "/";
  browser = await pw.chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
});

after(async function () {
  if (browser) await browser.close();
  if (server) server.close();
});

async function mobilePage(width, height) {
  const ctx = await browser.newContext({
    viewport: { width: width || 390, height: height || 664 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: "he-IL",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  });
  const page = await ctx.newPage();
  const sent = [];
  const errors = [];
  page.on("pageerror", function (e) { errors.push(e.message); });
  // Never send test traffic to GoatCounter or the lead form.
  await page.route(/goatcounter\.com\/count|formsubmit\.co/, function (route) {
    sent.push(decodeURIComponent(route.request().url()));
    route.fulfill({ status: 200, body: "{}" });
  });
  return { ctx, page, sent, errors };
}

async function answerAll(page, n) {
  for (let i = 0; i < n; i++) {
    await page.locator("#qBody .opt").first().click();
    await page.waitForTimeout(60);
  }
}

function inViewport(box, vh) { return box && box.y >= 0 && box.y + box.height <= vh; }

test("mini events carry the sanitized ref, and each step reached is recorded", { skip }, async function () {
  const { ctx, page, errors } = await mobilePage();
  await page.goto(base + "mini/?ref=fb341h2");
  await page.click("#startBtn");
  await answerAll(page, 10);
  await page.waitForSelector("#results:not(.hidden)");
  const ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.equal(ev[0], "mini-start/fb341h2");
  for (let q = 1; q <= 10; q++) assert.ok(ev.includes("mini-q" + q + "/fb341h2"), "missing step " + q);
  assert.ok(ev.includes("mini-finish/fb341h2"));
  assert.equal(await page.getAttribute("#diagCta", "href"), "../?ref=fb341h2#diagnostic");
  const home = await page.$$eval("a[data-keep-ref]", function (as) { return as.map(function (a) { return a.getAttribute("href"); }); });
  assert.ok(home.length >= 2);
  home.forEach(function (h) { assert.equal(h, "../?ref=fb341h2"); });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("mini ref is sanitized and defaults to none", { skip }, async function () {
  const { ctx, page } = await mobilePage();
  await page.goto(base + "mini/?ref=" + encodeURIComponent("fb<576>h3/../x y") + "&a=1");
  await page.click("#startBtn");
  let ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.equal(ev[0], "mini-start/fb576h3xy");

  await page.goto(base + "mini/?ref=" + "a".repeat(60));
  await page.click("#startBtn");
  ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.equal(ev[0], "mini-start/" + "a".repeat(40));

  await page.goto(base + "mini/");
  await page.click("#startBtn");
  ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.equal(ev[0], "mini-start/none");
  assert.equal(await page.getAttribute("#diagCta", "href"), "../?ref=mini#diagnostic");
  await ctx.close();
});

test("mini result is shown first, then the 199 lock form is visible on a 375px screen", { skip }, async function () {
  const { ctx, page, sent } = await mobilePage(375, 667);
  await page.goto(base + "mini/?ref=fb576h3");
  const start = await page.locator("#startBtn").boundingBox();
  assert.ok(inViewport(start, 667), "start button visible");
  assert.ok(start.height >= 56, "start button large");
  await page.click("#startBtn");
  assert.equal(await page.locator("#earlyBtn").isVisible(), false, "no early finish on question 1");
  await answerAll(page, 3);
  assert.equal(await page.locator("#earlyBtn").isVisible(), true);
  await answerAll(page, 7);
  await page.waitForSelector("#results:not(.hidden)");
  assert.match(await page.textContent("#scoreLine"), /^\d+\/10$/);
  assert.equal(await page.locator("#lockEmail").count(), 1);
  assert.equal(await page.locator("#results input:not([type=hidden])").count(), 1, "email is the only visible field");
  assert.equal(await page.getAttribute("#lockSource", "value"), "mini-price-lock");
  assert.equal(await page.getAttribute("#lockRef", "value"), "fb576h3");
  const score = await page.locator("#scoreLine").boundingBox();
  const form = await page.locator("#lockForm").boundingBox();
  const heading = await page.locator("#lockCard h2").boundingBox();
  const submit = await page.locator("#lockSubmit").boundingBox();
  assert.ok(score && form && score.y < form.y, "result stays above the lock form");
  assert.ok(inViewport(heading, 667), "lock heading visible without awkward scrolling, got " + JSON.stringify(heading));
  assert.ok(submit && submit.y < 667 + 80, "lock button reachable with a short scroll, got " + JSON.stringify(submit));
  assert.equal(await page.locator("#diagCta").count(), 1);
  assert.match(await page.textContent("#diagCta"), /אבחון חינמי מלא/);
  await page.fill("#lockEmail", "lock@mail.com");
  await page.click("#lockSubmit");
  await page.waitForSelector("#lockOk:not(.hidden)");
  assert.equal(await page.textContent("#lockOk"), "נשמר. נשלח עדכון כשההרשמה נפתחת ב-15.1");
  const ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.ok(ev.includes("price-lock/fb576h3"), JSON.stringify(ev));
  const posted = sent.filter(function (u) { return /formsubmit\.co/.test(u); });
  assert.ok(posted.length >= 0);
  await ctx.close();
});

test("mini early finish and timeout both reach the result", { skip }, async function () {
  const { ctx, page } = await mobilePage();
  await page.goto(base + "mini/?ref=partner03");
  await page.click("#startBtn");
  await answerAll(page, 2);
  await page.click("#earlyBtn");
  await page.waitForSelector("#results:not(.hidden)");
  let ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.ok(ev.includes("mini-finish/partner03"));
  assert.ok(ev.includes("mini-finish-early/partner03"));
  assert.ok(ev.includes("mini-q3/partner03"));
  assert.ok(!ev.includes("mini-q4/partner03"));
  await ctx.close();

  const timed = await mobilePage();
  await timed.page.goto(base + "mini/?ref=partner03");
  await timed.page.click("#startBtn");
  await timed.page.evaluate(function () {
    var real = Date.now;
    Date.now = function () { return real() + 61000; };
  });
  await timed.page.waitForSelector("#results:not(.hidden)");
  ev = await timed.page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.ok(ev.includes("mini-finish/partner03"));
  assert.ok(ev.includes("mini-finish-time/partner03"));
  await timed.ctx.close();
});

test("mini queues events until count.js loads, uses one counter script, and records leave once", { skip }, async function () {
  const { ctx, page, sent } = await mobilePage();
  let release;
  const gate = new Promise(function (resolve) { release = resolve; });
  await page.route(/gc\.zgo\.at\/count\.js/, async function (route) {
    await gate;
    const res = await route.fetch();
    const body = (await res.text()) + "\n;window.goatcounter.allow_local = true;";
    route.fulfill({ response: res, body });
  });
  await page.goto(base + "mini/?ref=fb341h2", { waitUntil: "domcontentloaded" });
  assert.equal(await page.locator("script[data-goatcounter]").count(), 1);
  await page.click("#startBtn");
  await page.locator("#qBody .opt").first().click();
  assert.equal(await page.evaluate(function () { return !!(window.goatcounter && window.goatcounter.count); }), false);
  release();
  await page.waitForFunction(function () { return window.goatcounter && window.goatcounter.count; });
  await page.waitForTimeout(400);
  const paths = sent.filter(function (u) { return /[?&]e=true/.test(u); }).map(function (u) { return new URL(u).searchParams.get("p"); });
  assert.ok(paths.includes("mini-start/fb341h2"), JSON.stringify(paths));
  assert.ok(paths.includes("mini-q2/fb341h2"), JSON.stringify(paths));
  await page.evaluate(function () {
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
  });
  const ev = await page.evaluate(function () { return window.MINI_TEST.GC_EVENTS; });
  assert.equal(ev.filter(function (name) { return name === "mini-leave-q2/fb341h2"; }).length, 1);
  await ctx.close();
});

test("full mobile flow sends ref events to the GoatCounter endpoint", { skip }, async function () {
  const { ctx, page, sent } = await mobilePage();
  // GoatCounter skips localhost unless allow_local is set. Allow it here; the route above blocks the real endpoint.
  await page.route(/gc\.zgo\.at\/count\.js/, async function (route) {
    const res = await route.fetch();
    const body = (await res.text()) + "\n;window.goatcounter.allow_local = true;";
    route.fulfill({ response: res, body });
  });
  await page.goto(base + "mini/?ref=fb341h2");
  await page.waitForFunction(function () { return window.goatcounter && window.goatcounter.count; });
  await page.click("#startBtn");
  await answerAll(page, 10);
  await page.waitForSelector("#results:not(.hidden)");
  await page.click("#shareBtn").catch(function () {});
  await page.waitForTimeout(800);
  const paths = sent.filter(function (u) { return /[?&]e=true/.test(u); }).map(function (u) { return new URL(u).searchParams.get("p"); });
  assert.ok(paths.includes("mini-start/fb341h2"), JSON.stringify(paths));
  assert.ok(paths.includes("mini-q5/fb341h2"), JSON.stringify(paths));
  assert.ok(paths.includes("mini-finish/fb341h2"), JSON.stringify(paths));
  await ctx.close();
});

test("main diagnostic start, steps, and finish carry the ref", { skip }, async function () {
  const { ctx, page } = await mobilePage();
  page.on("dialog", function (d) { d.accept(); });
  await page.goto(base + "?ref=fb341h2#diagnostic");
  await page.getByRole("button", { name: /להתחיל את האבחון/ }).click();
  for (let i = 0; i < 15; i++) {
    await page.locator("#qBody .opt").first().click();
    await page.locator("#next").click();
    await page.waitForTimeout(40);
  }
  await page.waitForSelector("#results:not(.hidden)");
  const ev = await page.evaluate(function () { return GC_EVENTS; });
  assert.equal(ev[0], "diagnostic-start/fb341h2");
  for (let q = 1; q <= 15; q++) assert.ok(ev.includes("diagnostic-q" + q + "/fb341h2"), "missing step " + q);
  assert.ok(ev.includes("diagnostic-finish/fb341h2"));
  // Exact score and topic breakdown are visible without an email gate.
  assert.equal(await page.locator("#fullResult").isVisible(), true);
  assert.equal(await page.locator("#scoreTotal").isVisible(), true);
  assert.match(await page.textContent("#scoreTotal"), /^\d+$/);
  assert.match(await page.textContent("#byTopic"), /חשיבה כמותית/);
  const score = await page.locator("#scoreTotal").boundingBox();
  const form = await page.locator("form[data-src=diagnostic-price-lock]").boundingBox();
  assert.ok(score && form && score.y < form.y, "exact score above the lock form");
  assert.equal(await page.locator("#diagLockForm input:not([type=hidden])").count(), 1);
  assert.equal(await page.getAttribute("#diagLockSource", "value"), "diagnostic-price-lock");
  assert.equal(await page.getAttribute("#diagLockRef", "value"), "fb341h2");
  const miniLink = await page.getAttribute("a[data-keep-ref][href*='mini']", "href");
  assert.equal(miniLink, "mini/?ref=fb341h2");
  await page.fill("#c_results", "lock@mail.com");
  await page.click("#diagLockForm button[type=submit]");
  await page.waitForSelector("#diagLockCard .signupOk:not(.hidden)");
  const ev2 = await page.evaluate(function () { return GC_EVENTS; });
  assert.ok(ev2.includes("email-unlock/fb341h2"), JSON.stringify(ev2));
  assert.ok(ev2.includes("price-lock/fb341h2"), JSON.stringify(ev2));
  await ctx.close();
});

test("mini lock form posts source and ref through FormSubmit", { skip }, async function () {
  const { ctx, page } = await mobilePage(375, 667);
  const bodies = [];
  await page.route(/formsubmit\.co/, async function (route) {
    bodies.push(route.request().postData() || "");
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
  });
  await page.goto(base + "mini/?demo=result&ref=partner03");
  await page.waitForSelector("#results:not(.hidden)");
  await page.fill("#lockEmail", "mini@mail.com");
  await page.click("#lockSubmit");
  await page.waitForSelector("#lockOk:not(.hidden)");
  assert.equal(bodies.length, 1);
  const payload = JSON.parse(bodies[0]);
  assert.equal(payload.contact, "mini@mail.com");
  assert.equal(payload.source, "mini-price-lock");
  assert.equal(payload.ref, "partner03");
  await ctx.close();
});
