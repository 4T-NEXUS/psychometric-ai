import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { handlePaypalRequest } from "../supabase/functions/paypal-webhook/handle.mjs";
import { createPaypalClient } from "../supabase/functions/paypal-webhook/paypal.mjs";
import { entitlementWrite } from "../supabase/functions/paypal-webhook/parse.mjs";
import { ensureBuyerUser } from "../supabase/functions/grow-webhook/buyer.mjs";

const clientId = "test-client";
const clientSecret = "test-secret";
const webhookId = "WH-TEST";
const apiBase = "https://api-m.sandbox.paypal.com";

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "content-type": "application/json" }
  });
}

function captureEvent(extra) {
  const resource = Object.assign({
    id: "CAP-1",
    status: "COMPLETED",
    custom_id: "Demo@Example.com",
    amount: { currency_code: "ILS", value: "199.00" },
    supplementary_data: { related_ids: { order_id: "ORDER-1" } }
  }, extra && extra.resource);
  return Object.assign({
    id: "WH-EVT-1",
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    resource: resource
  }, extra && extra.event);
}

function orderEvent(extra) {
  return {
    id: "WH-EVT-ORDER",
    event_type: "CHECKOUT.ORDER.APPROVED",
    resource: Object.assign({
      id: "ORDER-1",
      status: "APPROVED",
      payer: { email_address: "demo@example.com" },
      purchase_units: [{
        custom_id: "demo@example.com",
        amount: { currency_code: "ILS", value: "199.00" }
      }]
    }, extra || {})
  };
}

function signedHeaders(extra) {
  return Object.assign({
    "content-type": "application/json",
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-1",
    "paypal-transmission-id": "tx-1",
    "paypal-transmission-sig": "sig-1",
    "paypal-transmission-time": "2026-12-23T12:00:00Z"
  }, extra || {});
}

function post(body, headers) {
  return new Request("https://example.test/paypal", {
    method: "POST",
    headers: signedHeaders(headers),
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

function mockPaypalApi(state) {
  const calls = [];
  async function fetchImpl(url, init) {
    const href = String(url);
    const method = String((init && init.method) || "GET").toUpperCase();
    calls.push({ href: href, method: method, body: init && init.body, headers: init && init.headers });
    if (href === apiBase + "/v1/oauth2/token") {
      assert.equal(method, "POST");
      return jsonResponse({ access_token: "tok-1", expires_in: 300, token_type: "Bearer" });
    }
    if (href === apiBase + "/v1/notifications/verify-webhook-signature") {
      assert.equal(method, "POST");
      const raw = String(init.body || "");
      assert.match(raw, /"webhook_event":\{/);
      assert.match(raw, /"webhook_id":"WH-TEST"/);
      if (state.verify === "FAILURE") return jsonResponse({ verification_status: "FAILURE" });
      return jsonResponse({ verification_status: "SUCCESS" });
    }
    const captureMatch = href.match(/\/v2\/payments\/captures\/([^/?]+)$/);
    if (captureMatch && method === "GET") {
      const capture = state.capture || captureEvent().resource;
      return jsonResponse(Object.assign({}, capture, { id: decodeURIComponent(captureMatch[1]) }));
    }
    const orderMatch = href.match(/\/v2\/checkout\/orders\/([^/?]+)$/);
    if (orderMatch && method === "GET") {
      return jsonResponse(state.order || orderEvent().resource);
    }
    if (/\/v2\/checkout\/orders\/[^/?]+\/capture$/.test(href) && method === "POST") {
      if (state.alreadyCaptured) {
        return jsonResponse({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_ALREADY_CAPTURED" }] }, 422);
      }
      return jsonResponse({ id: "ORDER-1", status: "COMPLETED" }, 201);
    }
    return jsonResponse({ error: "unexpected " + href }, 500);
  }
  return { fetchImpl: fetchImpl, calls: calls };
}

function buyerAdmin(users) {
  return {
    calls: [],
    async createUser(attrs) {
      this.calls.push(attrs);
      const email = String(attrs.email).toLowerCase();
      if (users.has(email)) {
        return { data: null, error: { code: "email_exists", message: "A user with this email address has already been registered", status: 422 } };
      }
      users.add(email);
      return { data: { user: { email: email } }, error: null };
    }
  };
}

async function run(req, state) {
  const api = mockPaypalApi(state || {});
  const paypal = createPaypalClient({
    apiBase: apiBase,
    clientId: clientId,
    clientSecret: clientSecret,
    webhookId: webhookId,
    fetch: api.fetchImpl
  });
  const grants = [];
  const users = (state && state.users) || new Set();
  const admin = buyerAdmin(users);
  const store = (state && state.store) || new Map();
  const byCapture = (state && state.byCapture) || new Map();
  const response = await handlePaypalRequest(req, {
    configured: !(state && state.configured === false),
    allowedSums: [199, 449],
    currency: "ILS",
    expiresAt: "2027-04-19T23:59:59+03:00",
    verifyWebhook: function (input) { return paypal.verifyWebhook(input); },
    getCapture: function (id) { return paypal.getCapture(id); },
    getOrder: function (id) { return paypal.getOrder(id); },
    captureOrder: function (id) { return paypal.captureOrder(id); },
    findByCaptureId: async function (captureId) {
      return byCapture.get(captureId) || null;
    },
    grant: async function (paid) {
      grants.push(paid);
      const seen = byCapture.get(paid.paymentId);
      if (seen) return { ok: true, duplicate: true };
      const existing = store.get(paid.email) || null;
      const decision = entitlementWrite(existing, paid);
      if (decision.action === "skip") return { ok: false, revoked: true };
      if (decision.action === "duplicate") return { ok: true, duplicate: true };
      store.set(paid.email, Object.assign({}, decision.row, { revoked_at: existing && existing.revoked_at }));
      byCapture.set(paid.paymentId, { email: paid.email, payment_ref: paid.paymentId });
      return { ok: true };
    },
    ensureBuyer: async function (email) {
      return ensureBuyerUser(admin, email);
    }
  });
  return {
    status: response.status,
    body: await response.json(),
    grants: grants,
    users: users,
    admin: admin,
    store: store,
    byCapture: byCapture,
    calls: api.calls
  };
}

test("a valid PayPal capture grants access and creates the buyer user", async function () {
  const result = await run(post(captureEvent()));
  assert.equal(result.status, 200);
  assert.equal(result.body.granted, true);
  assert.equal(result.grants.length, 1);
  assert.equal(result.grants[0].email, "demo@example.com");
  assert.equal(result.grants[0].paymentId, "CAP-1");
  assert.equal(result.grants[0].expiresAt, "2027-04-19T23:59:59+03:00");
  assert.equal(result.users.has("demo@example.com"), true);
  assert.equal(result.admin.calls.length, 1);
  assert.deepEqual(result.admin.calls[0], { email: "demo@example.com", email_confirm: true });
  assert.equal(result.calls.some(function (call) { return call.href.indexOf("/v1/oauth2/token") !== -1; }), true);
  assert.equal(result.calls.some(function (call) { return call.href.indexOf("/v1/notifications/verify-webhook-signature") !== -1; }), true);
  const row = result.store.get("demo@example.com");
  assert.equal(row.source, "paypal");
  assert.equal(row.expires_at, "2027-04-19T23:59:59+03:00");
});

test("a bad PayPal signature is rejected and nothing is granted", async function () {
  const result = await run(post(captureEvent()), { verify: "FAILURE" });
  assert.equal(result.status, 401);
  assert.equal(result.body.error, "unverified");
  assert.equal(result.grants.length, 0);
  assert.equal(result.users.size, 0);
  assert.equal(result.calls.some(function (call) { return call.href.indexOf("/v2/payments/captures/") !== -1; }), false);
});

test("a wrong amount or currency is not granted", async function () {
  const cheap = await run(post(captureEvent({ resource: { amount: { currency_code: "ILS", value: "1.00" } } })), {
    capture: { id: "CAP-1", status: "COMPLETED", custom_id: "demo@example.com", amount: { currency_code: "ILS", value: "1.00" } }
  });
  assert.equal(cheap.status, 200);
  assert.equal(cheap.body.granted, false);
  assert.equal(cheap.grants.length, 0);
  assert.equal(cheap.users.size, 0);

  const usd = await run(post(captureEvent({ resource: { amount: { currency_code: "USD", value: "199.00" } } })), {
    capture: { id: "CAP-1", status: "COMPLETED", custom_id: "demo@example.com", amount: { currency_code: "USD", value: "199.00" } }
  });
  assert.equal(usd.body.granted, false);
  assert.equal(usd.grants.length, 0);
});

test("a duplicate capture event is idempotent", async function () {
  const store = new Map();
  const byCapture = new Map();
  const users = new Set();
  const first = await run(post(captureEvent()), { store: store, byCapture: byCapture, users: users });
  const second = await run(post(captureEvent()), { store: store, byCapture: byCapture, users: users });
  assert.equal(first.body.granted, true);
  assert.equal(second.status, 200);
  assert.equal(second.body.granted, true);
  assert.equal(second.body.duplicate, true);
  assert.equal(first.grants.length, 1);
  assert.equal(second.grants.length, 0);
  assert.equal(store.size, 1);
  assert.equal(users.size, 1);
});

test("CHECKOUT.ORDER.APPROVED captures an allowed ILS order", async function () {
  const result = await run(post(orderEvent()));
  assert.equal(result.status, 200);
  assert.equal(result.body.captured, true);
  assert.equal(result.body.granted, false);
  assert.equal(result.grants.length, 0);
  assert.equal(result.calls.some(function (call) { return /\/capture$/.test(call.href); }), true);
});

test("missing PayPal transmission headers are rejected", async function () {
  const result = await run(post(captureEvent(), { "paypal-transmission-sig": "" }));
  assert.equal(result.status, 401);
  assert.equal(result.grants.length, 0);
});

test("PayPal checkout stays off until the public client id is set", function () {
  const cfg = readFileSync(new URL("../app/config.js", import.meta.url), "utf8");
  assert.match(cfg, /PAYPAL_CLIENT_ID:\s*""/);
  assert.match(cfg, /PAYPAL_CURRENCY:\s*"ILS"/);
  const page = readFileSync(new URL("../buy/index.html", import.meta.url), "utf8");
  assert.match(page, /id="paypal-checkout"[^>]*hidden/);
  assert.match(page, /paypal-buttons/);
  const checkout = readFileSync(new URL("../buy/checkout.js", import.meta.url), "utf8");
  assert.match(checkout, /currency_code: currency/);
  assert.match(checkout, /custom_id: email/);
  assert.match(checkout, /www\.paypal\.com\/sdk\/js/);
  const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(home.indexOf("paypal-checkout"), -1);
  assert.equal(home.indexOf("buy/"), -1);
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /PAYPAL_CLIENT_ID/);
  assert.match(readme, /PAYPAL_CLIENT_SECRET/);
  assert.match(readme, /PAYPAL_WEBHOOK_ID/);
  assert.match(readme, /PAYPAL_API_BASE/);
  assert.match(readme, /https:\/\/api-m\.sandbox\.paypal\.com/);
  const grow = readFileSync(new URL("../supabase/functions/grow-webhook/handle.mjs", import.meta.url), "utf8");
  assert.match(grow, /handleGrowRequest/);
  const fn = readFileSync(new URL("../supabase/functions/paypal-webhook/index.ts", import.meta.url), "utf8");
  assert.match(fn, /ensureBuyerUser/);
  assert.match(fn, /grow-webhook\/buyer\.mjs/);
  const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.match(schema, /source in \('manual', 'grow', 'paypal'\)/);
});
