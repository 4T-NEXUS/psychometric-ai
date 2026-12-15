import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DIFFICULTY_LEVELS, accessState, accuracyByTopic, closedIdsFromReports, goatCounterOn, gradeRun,
  isLocalMode, mistakeIds, pickQuestions
} from "../app/engine.mjs";

const bank = JSON.parse(readFileSync(new URL("../app/sample-questions.json", import.meta.url), "utf8"));
const byId = Object.fromEntries(bank.questions.map(function (q) { return [q.id, q]; }));

function q(id) { return byId[id]; }

test("difficulty runs from 1 to 5 and the migration leaves RLS alone", function () {
  assert.deepEqual(DIFFICULTY_LEVELS, [1, 2, 3, 4, 5]);
  const hard = { id: "hard", kind: "mcq", domain: "quant", topic: "algebra", difficulty: 5, status: "active", choices: ["a", "b", "c", "d"], answer: 0 };
  const picked = pickQuestions([hard], { difficulty: 5 }, 1, function () { return 0; });
  assert.equal(picked.length, 1);
  assert.equal(pickQuestions([hard], { difficulty: 3 }, 1, function () { return 0; }).length, 0);
  const migration = readFileSync(new URL("../supabase/migrations/20261215063000_questions_tier_difficulty.sql", import.meta.url), "utf8");
  assert.match(migration, /difficulty between 1 and 5/);
  assert.match(migration, /tier text not null default 'core'/);
  assert.match(migration, /tier in \('warmup', 'core'\)/);
  assert.equal(/create policy/i.test(migration), false);
  const original = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.match(original, /difficulty between 1 and 3/);
});

test("sample bank is original mcq plus two writing prompts", function () {
  const mcq = bank.questions.filter(function (item) { return item.kind === "mcq"; });
  const writing = bank.questions.filter(function (item) { return item.kind === "writing"; });
  assert.equal(mcq.length, 23);
  assert.equal(writing.length, 2);
  assert.ok(bank.notice.includes("Not from NITE"));
  mcq.forEach(function (item) {
    assert.equal(item.choices.length, 4);
    assert.equal(item.sample, true);
    assert.ok(item.explanation.includes("התשובה הנכונה: " + item.choices[item.answer]));
  });
  const passage = bank.questions.filter(function (item) { return item.passageId === "p-lib"; }).map(function (item) { return item.id; });
  assert.deepEqual(passage, ["q-rd-01", "q-rd-02", "q-rd-03", "q-rd-04"]);
});

test("numeric keys match an independent calculation", function () {
  assert.equal(q("q-alg-01").choices[q("q-alg-01").answer], String((20 - 6) / 2));
  assert.equal(q("q-alg-02").choices[q("q-alg-02").answer], String(50 / 1.25));
  assert.equal(q("q-alg-03").choices[q("q-alg-03").answer], String(2 + 3));
  assert.equal(q("q-geo-01").choices[q("q-geo-01").answer], String(8 * 3));
  assert.equal(q("q-geo-02").choices[q("q-geo-02").answer], String(Math.hypot(6, 8)));
  assert.equal(q("q-geo-03").choices[q("q-geo-03").answer], String(180 - 50 - 60));
  assert.equal(q("q-word-01").choices[q("q-word-01").answer], String(4 * 7));
  assert.equal(q("q-word-02").choices[q("q-word-02").answer], String(30 - 8 + 5));
  assert.equal(q("q-word-03").choices[q("q-word-03").answer], String(80 / 0.8));
  assert.equal(q("q-graph-02").choices[q("q-graph-02").answer], String((6 - 2) / (2 - 0)));
  const quantAvg = (80 + 90 + 70) / 3;
  const verbalAvg = (100 + 60 + 80) / 3;
  assert.equal(quantAvg, verbalAvg);
  assert.equal(q("q-graph-03").answer, 2);
});

test("a passage stays together and closed items stay out", function () {
  const reading = pickQuestions(bank.questions, { topic: "reading" }, 10, Math.random);
  assert.deepEqual(reading.map(function (item) { return item.id; }), ["q-rd-01", "q-rd-02", "q-rd-03", "q-rd-04"]);
  const quant = pickQuestions(bank.questions, { domain: "quant" }, 10, function () { return 0; });
  assert.equal(quant.length, 10);
  assert.ok(quant.every(function (item) { return item.domain === "quant"; }));
  const hidden = pickQuestions(bank.questions, { domain: "quant", closedIds: new Set(["q-alg-01"]) }, 100, Math.random);
  assert.ok(hidden.every(function (item) { return item.id !== "q-alg-01"; }));
  assert.equal(hidden.length, 11);
});

test("access, mistakes, and goatcounter flag", function () {
  const until = "2027-04-19T23:59:59+03:00";
  const before = Date.parse("2026-12-14T12:00:00+02:00");
  const after = Date.parse("2027-04-20T00:00:00+03:00");
  assert.equal(accessState(" Demo@Example.com ", ["demo@example.com"], before, until), "ok");
  assert.equal(accessState("other@example.com", ["demo@example.com"], before, until), "denied");
  assert.equal(accessState("demo@example.com", ["demo@example.com"], after, until), "expired");
  assert.equal(accessState("not-an-email", ["demo@example.com"], before, until), "invalid");
  assert.equal(isLocalMode({ SUPABASE_URL: "", SUPABASE_ANON_KEY: "" }), true);
  assert.equal(isLocalMode({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "" }), true);
  assert.equal(isLocalMode({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon" }), false);
  assert.equal(goatCounterOn({ GOATCOUNTER_ENABLED: false, GOATCOUNTER_SITE: "pai" }), false);
  assert.equal(goatCounterOn({ GOATCOUNTER_ENABLED: true, GOATCOUNTER_SITE: "" }), false);
  assert.equal(goatCounterOn({ GOATCOUNTER_ENABLED: true, GOATCOUNTER_SITE: "pai" }), true);
  const sessions = [{
    answers: [{ id: "q-alg-01", correct: false, ms: 1000 }, { id: "q-geo-01", correct: true, ms: 2000 }]
  }, {
    answers: [{ id: "q-alg-01", correct: true, ms: 500 }]
  }];
  assert.deepEqual(mistakeIds(sessions), []);
  assert.deepEqual(mistakeIds([{ answers: [{ id: "q-geo-01", correct: false, ms: 10 }] }]), ["q-geo-01"]);
  const rows = accuracyByTopic(sessions, byId);
  const algebra = rows.find(function (row) { return row.topic === "algebra"; });
  assert.equal(algebra.correct, 1);
  assert.equal(algebra.answered, 2);
  const graded = gradeRun({
    questions: [q("q-alg-01"), q("q-geo-01")],
    marks: { "q-alg-01": { choice: 2, ms: 1000 }, "q-geo-01": { choice: 0, ms: 1000 } }
  });
  assert.equal(graded.correct, 1);
  assert.equal(graded.total, 2);
  assert.equal(closedIdsFromReports([{ questionId: "q-alg-01" }, { questionId: "q-alg-01" }]).has("q-alg-01"), true);
});
