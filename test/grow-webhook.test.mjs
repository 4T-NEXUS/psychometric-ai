import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import test from "node:test";
import { handleGrowRequest } from "../supabase/functions/grow-webhook/handle.mjs";
import { transactionIsPaid } from "../supabase/functions/grow-webhook/parse.mjs";

const secret = "test-secret";

function paidBody(extra) {
  return Object.assign({
    payerEmail: "Demo@Example.com",
    paymentSum: 199,
    transactionId: "T1",
    transactionToken: "tok-1",
    statusCode: "2",
    status: "1"
  }, extra || {});
}

function post(url, body, headers) {
  const all = Object.assign({ "content-type": "application/json", "x-grow-webhook-secret": secret }, headers || {});
  return new Request(url, {
    method: "POST",
    headers: all,
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

async function run(req, hooks) {
  const grants = [];
  const calls = { verify: 0, approve: 0 };
  const response = await handleGrowRequest(req, {
    secret: hooks && hooks.secret != null ? hooks.secret : secret,
    configured: hooks && hooks.configured === false ? false : true,
    expiresAt: "2027-04-19T23:59:59+03:00",
    verify: async function () {
      calls.verify += 1;
      if (hooks && hooks.verifyOk === false) return { ok: false };
      return { ok: true };
    },
    approve: async function () {
      calls.approve += 1;
      return { ok: hooks && hooks.approveOk === false ? false : true };
    },
    grant: async function (paid) { grants.push(paid); return { ok: true }; }
  });
  return { status: response.status, body: await response.json(), grants: grants, calls: calls };
}

test("bad secret and query secrets do not grant", async function () {
  const bad = await run(post("https://example.test/grow", paidBody(), { "x-grow-webhook-secret": "nope" }));
  assert.equal(bad.status, 401);
  assert.equal(bad.grants.length, 0);
  assert.equal(bad.calls.verify, 0);

  const query = await run(post("https://example.test/grow?key=" + secret, paidBody()));
  assert.equal(query.status, 401);
  assert.equal(query.body.error, "query_secret");
  assert.equal(query.grants.length, 0);
});

test("unpaid status does not grant", async function () {
  const unpaid = await run(post("https://example.test/grow", paidBody({ statusCode: "0" })));
  assert.equal(unpaid.status, 200);
  assert.equal(unpaid.body.granted, false);
  assert.equal(unpaid.calls.verify, 0);
  assert.equal(unpaid.grants.length, 0);

  const failed = await run(post("https://example.test/grow", paidBody({ error_message: "failed" })));
  assert.equal(failed.body.granted, false);
  assert.equal(failed.calls.verify, 0);
});

test("verification failure does not grant", async function () {
  const missed = await run(post("https://example.test/grow", paidBody()), { verifyOk: false });
  assert.equal(missed.status, 422);
  assert.equal(missed.body.error, "unverified");
  assert.equal(missed.calls.verify, 1);
  assert.equal(missed.calls.approve, 0);
  assert.equal(missed.grants.length, 0);
});

test("success verifies, approves, then grants", async function () {
  const ok = await run(post("https://example.test/grow", paidBody()));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.granted, true);
  assert.equal(ok.calls.verify, 1);
  assert.equal(ok.calls.approve, 1);
  assert.equal(ok.grants.length, 1);
  assert.equal(ok.grants[0].email, "demo@example.com");
  assert.equal(ok.grants[0].paymentId, "T1");
});

test("getTransactionInfo is accepted only when Grow says the same payment is paid", function () {
  assert.equal(transactionIsPaid({
    status: 1,
    data: { statusCode: 2, status: "שולם", transactionId: "T1", sum: "199", payerEmail: "demo@example.com" }
  }, { paymentId: "T1", sum: 199, email: "demo@example.com" }), true);
  assert.equal(transactionIsPaid({
    status: 1,
    data: { statusCode: 0, transactionId: "T1", sum: "199" }
  }, { paymentId: "T1", sum: 199, email: "demo@example.com" }), false);
  assert.equal(transactionIsPaid({ status: 0, err: { id: 716 }, data: "" }, { paymentId: "T1", sum: 199, email: "a@b.co" }), false);
});

test("schema locks the paid bank and the public file is samples only", function () {
  const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.equal((sql.match(/enable row level security/g) || []).length, 6);
  assert.match(sql, /questions_read[\s\S]*sample = false/);
  assert.equal(sql.includes("service_role"), false);
  assert.equal(existsSync(new URL("../app/questions.json", import.meta.url)), false);
  const samples = JSON.parse(readFileSync(new URL("../app/sample-questions.json", import.meta.url), "utf8"));
  assert.ok(samples.questions.every(function (q) { return q.sample === true; }));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.scripts.test.includes("test/engine.test.mjs"), true);
  assert.equal(pkg.scripts.test.includes("test/grow-webhook.test.mjs"), true);
  assert.equal(pkg.dependencies, undefined);
});
