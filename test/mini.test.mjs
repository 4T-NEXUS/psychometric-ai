import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../mini/index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../mini/mini.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../mini/mini.css", import.meta.url), "utf8");
const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
const practiceHtml = readFileSync(new URL("../practice/index.html", import.meta.url), "utf8");
const practiceJs = readFileSync(new URL("../practice/practice.js", import.meta.url), "utf8");
const bank = JSON.parse(readFileSync(new URL("../app/sample-questions.json", import.meta.url), "utf8"));
const byId = Object.fromEntries(bank.questions.map(function (q) { return [q.id, q]; }));

const idsMatch = js.match(/var QUESTION_IDS = \[([\s\S]*?)\];/);
const ids = idsMatch ? [...idsMatch[1].matchAll(/"([^"]+)"/g)].map(function (m) { return m[1]; }) : [];

test("mini page is Hebrew RTL with share preview tags", function () {
  assert.match(html, /<html lang="he" dir="rtl">/);
  assert.match(html, /יש לכם 60 שניות\? 10 שאלות\. בלי מחשבון\./);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /property="og:image" content="https:\/\/4t-nexus\.github\.io\/psychometric-ai\/og-image\.png"/);
  assert.match(html, /https:\/\/4t-nexus\.github\.io\/psychometric-ai\/mini\//);
  assert.match(sitemap, /https:\/\/4t-nexus\.github\.io\/psychometric-ai\/mini\//);
});

test("mini quiz uses 10 easy to medium public sample questions", function () {
  assert.equal(ids.length, 10);
  assert.equal(new Set(ids).size, 10);
  const picked = ids.map(function (id) {
    assert.ok(byId[id], "missing sample question " + id);
    return byId[id];
  });
  picked.forEach(function (q) {
    assert.equal(q.kind, "mcq");
    assert.equal(q.sample, true);
    assert.equal(q.choices.length, 4);
    assert.ok(q.difficulty >= 1 && q.difficulty <= 2);
    assert.ok(q.explanation);
    assert.equal(q.passageId, undefined);
  });
  assert.equal(picked.filter(function (q) { return q.domain === "quant"; }).length, 5);
  assert.equal(picked.filter(function (q) { return q.domain === "verbal"; }).length, 5);
});

test("mini flow, share links, diagnostic CTA, and GoatCounter events", function () {
  assert.match(js, /LIMIT_MS = 60000/);
  assert.match(js, /gcEvent\("mini-start"\)/);
  assert.match(js, /gcEvent\("mini-finish"\)/);
  assert.match(js, /gcEvent\("mini-share"\)/);
  assert.match(js, /GOATCOUNTER_CODE = "psychometric-ai"/);
  assert.match(html, /data-goatcounter="https:\/\/psychometric-ai\.goatcounter\.com\/count"/);
  assert.match(html, /https:\/\/gc\.zgo\.at\/count\.js/);
  assert.match(js, /https:\/\/4t-nexus\.github\.io\/psychometric-ai\/mini\/\?ref=share/);
  assert.match(js, /עשיתי " \+ score \+ "\/10 ב-60 שניות במיני מבחן הפסיכומטרי החדש\. תנסו לנצח אותי/);
  assert.match(js, /https:\/\/wa\.me\/\?text=/);
  assert.match(js, /facebook\.com\/sharer\/sharer\.php/);
  assert.match(js, /navigator\.share/);
  assert.match(js, /bdi dir="ltr"/);
  assert.match(html, /להתחיל את האבחון המלא/);
  assert.match(html, /לסט התרגול החינמי/);
  assert.match(js, /return cleaned \|\| "mini"/);
  assert.match(js, /return cleaned \|\| "none"/);
  assert.match(js, /name \+ "\/" \+ eventRef\(\)/);
  assert.match(js, /gcStep\(state\.cur \+ 1\)/);
  assert.match(js, /gcEvent\("mini-q" \+ n\)/);
  assert.match(html, /id="earlyBtn"/);
  assert.match(html, /data-keep-ref/);
  assert.match(js, /DOMContentLoaded/);
  assert.match(home, /queuedBefore=GC_EVENTS\.length/);
  assert.match(js, /#diagnostic/);
  assert.match(home, /href="mini\/"/);
});

test("mini result offers a free diagnostic and practice set for an email", function () {
  assert.match(html, /קבלו את האבחון המלא ותרגול חינמי/);
  assert.match(html, /שלחו לי/);
  assert.match(html, /אבחון מלא: 15 שאלות, ציון משוער ופירוק לפי נושא/);
  assert.match(html, /סט תרגול חינמי מהפורמט החדש/);
  assert.match(html, /עדכון כשהקורס נפתח ב-15.1/);
  assert.match(html, /id="offerEmail"/);
  assert.match(html, /id="offerSource" value="mini-free-offer"/);
  assert.match(html, /id="offerRef"/);
  assert.match(html, /רוצים לשמור מחיר השקה 199 ₪ עד 10.2\? סמנו כאן/);
  assert.match(html, /id="priceLockCheck"/);
  assert.match(html, /id="priceLockField"/);
  assert.match(html, /id="fullDiagBtn"/);
  assert.match(html, /id="practiceBtn"/);
  assert.match(html, /href="\.\.\/practice\/"/);
  assert.equal(html.includes("שמרו לי את המחיר"), false);
  assert.equal(html.includes("שבועי"), false);
  assert.match(js, /FORM_ALIAS = "106ae2265f5bef623b679fa186ea50b3"/);
  assert.match(js, /formsubmit\.co\/ajax\//);
  assert.match(js, /source: "mini-free-offer"/);
  assert.match(js, /gcEvent\("email-unlock"\)/);
  assert.match(js, /gcEvent\("price-lock"\)/);
  assert.match(js, /price_lock/);
  const resultBlock = html.slice(html.indexOf('id="results"'), html.indexOf('id="selftest"'));
  assert.ok(resultBlock.indexOf('id="scoreLine"') < resultBlock.indexOf('id="offerForm"'));
  assert.ok(resultBlock.indexOf('id="offerForm"') < resultBlock.indexOf('id="priceLockCheck"'));
  assert.ok(resultBlock.indexOf('id="offerOk"') < resultBlock.indexOf('id="shareBtn"'));
  assert.equal((html.match(/id="offerEmail"/g) || []).length, 1);
  assert.equal((html.match(/<input type="email"/g) || []).length, 1);
});

test("practice set uses 10 public sample questions and records start and finish", function () {
  const idsMatch = practiceJs.match(/var QUESTION_IDS = \[([\s\S]*?)\];/);
  const practiceIds = idsMatch ? [...idsMatch[1].matchAll(/"([^"]+)"/g)].map(function (m) { return m[1]; }) : [];
  assert.equal(practiceIds.length, 10);
  assert.equal(new Set(practiceIds).size, 10);
  practiceIds.forEach(function (id) {
    assert.ok(byId[id], "missing sample question " + id);
    assert.equal(byId[id].kind, "mcq");
    assert.equal(byId[id].sample, true);
    assert.ok(byId[id].explanation);
  });
  assert.match(practiceHtml, /<html lang="he" dir="rtl">/);
  assert.match(practiceHtml, /סט תרגול חינמי מהפורמט החדש/);
  assert.match(practiceJs, /gcEvent\("practice-start"\)/);
  assert.match(practiceJs, /gcEvent\("practice-finish"\)/);
  assert.match(practiceJs, /name \+ "\/" \+ eventRef\(\)/);
  assert.match(practiceJs, /sample-questions\.json/);
  assert.match(sitemap, /https:\/\/4t-nexus\.github\.io\/psychometric-ai\/practice\//);
  assert.equal(practiceHtml.includes("אימייל"), false);
});

test("main diagnostic shows the score without an email gate and uses the 199 lock form", function () {
  assert.match(home, /id="scoreTotal"/);
  assert.match(home, /data-src="diagnostic-price-lock"/);
  assert.match(home, /שמרו לי 199 ₪ עד 10.2/);
  assert.match(home, /שמרו לי את המחיר/);
  assert.match(home, /diagnostic-price-lock/);
  assert.match(home, /gcEvent\('email-unlock'\)/);
  assert.match(home, /gcEvent\('price-lock'\)/);
  assert.equal(home.includes('לפתיחת הציון המלא והתכנית'), false);
  assert.equal(home.includes('data-src="results"'), false);
  assert.match(home, /data-keep-ref/);
  assert.match(home, /function withRef/);
});

test("mini copy avoids banned punctuation and phrases", function () {
  const blob = html + "\n" + js + "\n" + css + "\n" + practiceHtml + "\n" + practiceJs;
  assert.equal(blob.includes("\u2014"), false);
  assert.equal(blob.includes("\u2013"), false);
  assert.equal(blob.includes("אשמח"), false);
  assert.equal(blob.includes("🙏"), false);
  assert.equal(blob.includes("אל תפספסו"), false);
});

test("homepage lock copy avoids banned punctuation and phrases", function () {
  assert.equal(home.includes("\u2014"), false);
  assert.equal(home.includes("אשמח"), false);
  assert.equal(home.includes("🙏"), false);
  assert.equal(home.includes("אל תפספסו"), false);
  assert.equal(/line-through/.test(home), false);
});
