import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import test from "node:test";
import { handleGrowRequest } from "../supabase/functions/grow-webhook/handle.mjs";
import { entitlementWrite, transactionIsPaid } from "../supabase/functions/grow-webhook/parse.mjs";

const secret = "test-secret";
const pageCode = "PAGE";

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
  return new Request(url, {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, headers || {}),
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

function withHeader(url, body, extra) {
  return post(url, body, Object.assign({ "x-grow-webhook-secret": secret }, extra || {}));
}

async function run(req, hooks) {
  const grants = [];
  const logs = [];
  const calls = { verify: 0, approve: 0, order: [] };
  const response = await handleGrowRequest(req, {
    secret: hooks && hooks.secret != null ? hooks.secret : secret,
    pageCode: pageCode,
    allowedSums: [199, 449],
    configured: hooks && hooks.configured === false ? false : true,
    expiresAt: "2027-04-19T23:59:59+03:00",
    log: function (line) { logs.push(line); },
    verify: async function (paid) {
      calls.verify += 1;
      if (hooks && hooks.verifyOk === false) return { ok: false };
      const info = hooks && hooks.info ? hooks.info : {
        status: 1,
        err: "",
        data: {
          asmachta: "300000209",
          cardSuffix: "1234",
          cardType: "Local",
          cardBrand: "Visa",
          status: "שולם",
          statusCode: 2,
          transactionTypeId: "1",
          paymentType: "1",
          sum: String(paid.sum),
          paymentsNum: 0,
          allPaymentsNum: 1,
          paymentDate: "21/9/23",
          description: "practice",
          fullName: "Test User",
          payerPhone: "0500000000",
          payerEmail: paid.email,
          transactionId: paid.paymentId,
          transactionToken: "tok-1"
        }
      };
      return { ok: true, info: info };
    },
    approve: async function () {
      calls.order.push("approve");
      calls.approve += 1;
      return { ok: !(hooks && hooks.approveOk === false) };
    },
    grant: hooks && hooks.grant ? function (paid) {
      calls.order.push("grant");
      grants.push(paid);
      return hooks.grant(paid);
    } : async function (paid) {
      calls.order.push("grant");
      grants.push(paid);
      return { ok: true };
    }
  });
  return { status: response.status, body: await response.json(), grants: grants, calls: calls, logs: logs };
}

test("query secret is rejected and a bad header is rejected", async function () {
  const bad = await run(withHeader("https://example.test/grow", paidBody(), { "x-grow-webhook-secret": "nope" }));
  assert.equal(bad.status, 401);
  assert.equal(bad.grants.length, 0);
  assert.equal(bad.calls.verify, 0);

  const query = await run(post("https://example.test/grow?key=" + secret, Object.assign({ webhookKey: secret }, paidBody()), {
    "x-grow-webhook-secret": secret
  }));
  assert.equal(query.status, 401);
  assert.equal(query.body.error, "query_secret");
  assert.equal(query.grants.length, 0);
});

test("body webhookKey is accepted without a header", async function () {
  const ok = await run(post("https://example.test/grow", Object.assign({ webhookKey: secret }, paidBody())));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.granted, true);
  assert.deepEqual(ok.calls.order, ["grant", "approve"]);
  assert.equal(ok.grants[0].email, "demo@example.com");
});

test("grant happens before approve, and approve failure keeps access", async function () {
  const ok = await run(withHeader("https://example.test/grow", paidBody()));
  assert.equal(ok.body.granted, true);
  assert.deepEqual(ok.calls.order, ["grant", "approve"]);

  const failed = await run(withHeader("https://example.test/grow", paidBody()), { approveOk: false });
  assert.equal(failed.body.granted, true);
  assert.equal(failed.body.approve, "retry");
  assert.equal(failed.grants.length, 1);
  assert.equal(failed.logs.length, 1);
  assert.deepEqual(failed.calls.order, ["grant", "approve"]);
});

test("1 NIS is rejected", async function () {
  const cheap = await run(withHeader("https://example.test/grow", paidBody({ paymentSum: 1 })));
  assert.equal(cheap.body.granted, false);
  assert.equal(cheap.calls.verify, 0);
  assert.equal(cheap.grants.length, 0);
});

test("a callback with no secret is rejected", async function () {
  const missing = await run(post("https://example.test/grow", paidBody()));
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error, "unauthorized");
  assert.equal(missing.calls.verify, 0);
  assert.equal(missing.grants.length, 0);
});

test("a plain duplicate paid callback is idempotent", async function () {
  const store = new Map();
  function grant(paid) {
    const decision = entitlementWrite(store.get(paid.email) || null, paid);
    if (decision.action === "skip") return { ok: false, revoked: true };
    if (decision.action === "insert") store.set(paid.email, Object.assign({}, decision.row));
    if (decision.action === "update") store.set(paid.email, Object.assign({}, store.get(paid.email), decision.row));
    return { ok: true };
  }
  const first = await run(withHeader("https://example.test/grow", paidBody()), { grant: grant });
  const second = await run(withHeader("https://example.test/grow", paidBody()), { grant: grant });
  assert.equal(first.body.granted, true);
  assert.equal(second.status, 200);
  assert.equal(second.body.granted, true);
  assert.equal(second.body.error, undefined);
  assert.equal(store.size, 1);
});

test("a duplicate callback after revoke does not re-grant", async function () {
  const store = new Map();
  function grant(paid) {
    const decision = entitlementWrite(store.get(paid.email) || null, paid);
    if (decision.action === "skip") return { ok: false, revoked: true };
    if (decision.action === "insert") store.set(paid.email, Object.assign({ revoked_at: null }, decision.row));
    if (decision.action === "update") {
      assert.equal(Object.prototype.hasOwnProperty.call(decision.row, "revoked_at"), false);
      store.set(paid.email, Object.assign({}, store.get(paid.email), decision.row));
    }
    return { ok: true };
  }
  const first = await run(withHeader("https://example.test/grow", paidBody()), { grant: grant });
  assert.equal(first.body.granted, true);
  store.get("demo@example.com").revoked_at = "2026-12-14T00:00:00Z";
  const second = await run(withHeader("https://example.test/grow", paidBody()), { grant: grant });
  assert.equal(second.body.granted, false);
  assert.equal(second.body.revoked, true);
  assert.equal(store.get("demo@example.com").revoked_at, "2026-12-14T00:00:00Z");
  assert.equal(second.calls.approve, 0);
});

test("getTransactionInfo matches Grow's documented response and the allowed sums", function () {
  const expected = { paymentId: "33500000", sum: 199, email: "demo@example.com", allowedSums: [199, 449] };
  const documented = {
    status: 1,
    err: "",
    data: {
      asmachta: "300000209",
      cardSuffix: "1234",
      cardType: "Local",
      status: "שולם",
      statusCode: 2,
      transactionTypeId: "1",
      paymentType: "1",
      sum: "199",
      payerEmail: "demo@example.com",
      transactionId: "33500000",
      transactionToken: "ecfd7fe4c8a16a1a1a1a1a1a1a1"
    }
  };
  assert.equal(Object.prototype.hasOwnProperty.call(documented.data, "pageCode"), false);
  assert.equal(transactionIsPaid(documented, expected), true);
  assert.equal(transactionIsPaid(documented, Object.assign({}, expected, { sum: 1 })), false);
  assert.equal(transactionIsPaid({ status: 0, err: { id: 716 }, data: "" }, expected), false);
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
