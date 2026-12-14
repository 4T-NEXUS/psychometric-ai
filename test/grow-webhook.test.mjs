import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { handleGrowRequest } from "../supabase/functions/grow-webhook/handle.mjs";

const secret = "test-secret";

function post(url, body, type) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": type },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

async function run(req, secretValue) {
  const grants = [];
  const response = await handleGrowRequest(req, {
    secret: secretValue,
    expiresAt: "2027-04-19T23:59:59+03:00",
    grant: async function (paid) { grants.push(paid); return { ok: true }; }
  });
  return { status: response.status, body: await response.json(), grants: grants };
}

test("json webhook grants access only when the shared secret matches", async function () {
  const paid = await run(post("https://example.test/grow", {
    webhookKey: secret, payerEmail: "Demo@Example.com", paymentSum: 199, transactionCode: "T1"
  }, "application/json"), secret);
  assert.equal(paid.status, 200);
  assert.equal(paid.body.granted, true);
  assert.equal(paid.grants[0].email, "demo@example.com");
  assert.equal(paid.grants[0].paymentId, "T1");

  const query = await run(post("https://example.test/grow?key=" + secret, {
    payerEmail: "demo@example.com", paymentSum: 199, transactionCode: "T2"
  }, "application/json"), secret);
  assert.equal(query.body.granted, true);

  const denied = await run(post("https://example.test/grow", {
    webhookKey: "nope", payerEmail: "demo@example.com", paymentSum: 199, transactionCode: "T3"
  }, "application/json"), secret);
  assert.equal(denied.status, 401);
  assert.equal(denied.grants.length, 0);
});

test("failed, free, and form-encoded events do not grant by accident", async function () {
  const failed = await run(post("https://example.test/grow?key=" + secret, {
    webhookKey: secret, payerEmail: "demo@example.com", paymentSum: 199, transactionCode: "T4", error_message: "failed"
  }, "application/json"), secret);
  assert.equal(failed.status, 200);
  assert.equal(failed.body.granted, false);

  const free = await run(post("https://example.test/grow?key=" + secret, {
    payerEmail: "demo@example.com", paymentSum: 0, transactionCode: "T5"
  }, "application/json"), secret);
  assert.equal(free.body.granted, false);

  const formPaid = await run(post("https://example.test/grow?key=" + secret,
    "status=1&data[statusCode]=2&data[payerEmail]=demo@example.com&data[sum]=199&data[transactionId]=T6",
    "application/x-www-form-urlencoded"), secret);
  assert.equal(formPaid.body.granted, true);
  assert.equal(formPaid.grants[0].paymentId, "T6");

  const refund = await run(post("https://example.test/grow?key=" + secret,
    "status=1&data[statusCode]=6&data[payerEmail]=demo@example.com&data[sum]=199&data[transactionId]=T7",
    "application/x-www-form-urlencoded"), secret);
  assert.equal(refund.body.granted, false);

  const bare = await run(post("https://example.test/grow", { payerEmail: "demo@example.com", paymentSum: 199, transactionCode: "T8" }, "application/json"), "");
  assert.equal(bare.status, 503);
});

test("schema locks every table and the client config has no secrets", function () {
  const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.equal((sql.match(/enable row level security/g) || []).length, 6);
  assert.equal((sql.match(/create policy/g) || []).length, 8);
  assert.equal(sql.includes("service_role"), false);
  const config = readFileSync(new URL("../app/config.js", import.meta.url), "utf8");
  assert.match(config, /SUPABASE_URL:\s*""/);
  assert.match(config, /SUPABASE_ANON_KEY:\s*""/);
  assert.match(config, /GOATCOUNTER_ENABLED:\s*false/);
  assert.equal(config.includes("@gmail.com"), false);
});
