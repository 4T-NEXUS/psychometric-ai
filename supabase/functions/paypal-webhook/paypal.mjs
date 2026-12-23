/* PayPal REST helpers. OAuth client-credentials, webhook signature verify,
   capture lookup, order lookup, and order capture.
   webhook_event is spliced in as the raw body so verification sees the bytes PayPal signed. */

import { DEFAULT_API_BASE } from "./parse.mjs";

function apiRoot(base) {
  return String(base || DEFAULT_API_BASE).replace(/\/$/, "");
}

function basicAuth(clientId, clientSecret) {
  const raw = String(clientId || "") + ":" + String(clientSecret || "");
  if (typeof btoa === "function") return btoa(raw);
  return Buffer.from(raw, "utf8").toString("base64");
}

export function createPaypalClient(opts) {
  const fetchImpl = (opts && opts.fetch) || fetch;
  const apiBase = apiRoot(opts && opts.apiBase);
  const clientId = (opts && opts.clientId) || "";
  const clientSecret = (opts && opts.clientSecret) || "";
  const webhookId = (opts && opts.webhookId) || "";
  let cached = { token: "", expiresAt: 0 };

  async function accessToken() {
    const now = Date.now();
    if (cached.token && cached.expiresAt > now + 15000) return cached.token;
    const response = await fetchImpl(apiBase + "/v1/oauth2/token", {
      method: "POST",
      headers: {
        authorization: "Basic " + basicAuth(clientId, clientSecret),
        "content-type": "application/x-www-form-urlencoded"
      },
      body: "grant_type=client_credentials"
    });
    if (!response.ok) throw new Error("oauth_failed");
    const body = await response.json();
    if (!body || !body.access_token) throw new Error("oauth_failed");
    const ttl = Number(body.expires_in) > 0 ? Number(body.expires_in) * 1000 : 300000;
    cached = { token: String(body.access_token), expiresAt: now + ttl };
    return cached.token;
  }

  async function paypalFetch(path, init) {
    const token = await accessToken();
    const headers = Object.assign({
      authorization: "Bearer " + token,
      "content-type": "application/json"
    }, (init && init.headers) || {});
    return fetchImpl(apiBase + path, Object.assign({}, init, { headers: headers }));
  }

  async function verifyWebhook(input) {
    const extracted = input.headers || {};
    const rawEvent = String(input.rawEvent || "");
    const payload = "{" +
      "\"auth_algo\":" + JSON.stringify(extracted.authAlgo || "") + "," +
      "\"cert_url\":" + JSON.stringify(extracted.certUrl || "") + "," +
      "\"transmission_id\":" + JSON.stringify(extracted.transmissionId || "") + "," +
      "\"transmission_sig\":" + JSON.stringify(extracted.transmissionSig || "") + "," +
      "\"transmission_time\":" + JSON.stringify(extracted.transmissionTime || "") + "," +
      "\"webhook_id\":" + JSON.stringify(webhookId) + "," +
      "\"webhook_event\":" + rawEvent +
      "}";
    const response = await paypalFetch("/v1/notifications/verify-webhook-signature", {
      method: "POST",
      body: payload
    });
    if (!response.ok) return { ok: false, status: "FAILURE" };
    const body = await response.json();
    const status = body && body.verification_status ? String(body.verification_status) : "";
    return { ok: status === "SUCCESS", status: status };
  }

  async function getJson(path) {
    const response = await paypalFetch(path, { method: "GET" });
    if (!response.ok) return { ok: false, status: response.status, body: null };
    return { ok: true, status: response.status, body: await response.json() };
  }

  async function getCapture(captureId) {
    return getJson("/v2/payments/captures/" + encodeURIComponent(captureId));
  }

  async function getOrder(orderId) {
    return getJson("/v2/checkout/orders/" + encodeURIComponent(orderId));
  }

  async function captureOrder(orderId) {
    const response = await paypalFetch("/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
      method: "POST",
      headers: { prefer: "return=representation" },
      body: "{}"
    });
    let body = null;
    try { body = await response.json(); } catch (err) { body = null; }
    if (response.ok) return { ok: true, already: false, body: body };
    const issue = body && body.details && body.details[0] && body.details[0].issue;
    if (response.status === 422 && issue === "ORDER_ALREADY_CAPTURED") {
      return { ok: true, already: true, body: body };
    }
    return { ok: false, already: false, body: body, status: response.status };
  }

  return {
    accessToken: accessToken,
    verifyWebhook: verifyWebhook,
    getCapture: getCapture,
    getOrder: getOrder,
    captureOrder: captureOrder
  };
}
