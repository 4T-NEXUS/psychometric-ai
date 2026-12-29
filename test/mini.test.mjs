import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../mini/index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../mini/mini.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../mini/mini.css", import.meta.url), "utf8");
const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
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
  assert.match(html, /אבחון חינמי מלא/);
  assert.match(html, /רוצים לדעת איפה אתם עומדים באמת\?/);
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

test("mini copy avoids banned punctuation and phrases", function () {
  const blob = html + "\n" + js + "\n" + css;
  assert.equal(blob.includes("\u2014"), false);
  assert.equal(blob.includes("\u2013"), false);
  assert.equal(blob.includes("אשמח"), false);
  assert.equal(blob.includes("🙏"), false);
  assert.equal(blob.includes("אל תפספסו"), false);
});
