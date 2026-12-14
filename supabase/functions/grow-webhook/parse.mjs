/* Grow does not sign webhooks.
   Account webhook shapes: https://developers.grow.business/docs/webhooks
   Server update and ApproveTransaction: https://developers.grow.business/reference/server-response-1
   Transaction lookup: https://developers.grow.business/reference/get-transaction-info
   The shared secret is accepted only from the x-grow-webhook-secret header.
   A secret in the query string is rejected so it does not land in access logs. */

const QUERY_SECRET_NAMES = ["key", "token", "secret", "webhookkey"];

export async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const digests = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b)))
  ]);
  const left = new Uint8Array(digests[0]);
  const right = new Uint8Array(digests[1]);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

export function queryHasSecret(url) {
  const params = new URL(url).searchParams;
  let found = false;
  params.forEach(function (_value, name) {
    if (QUERY_SECRET_NAMES.indexOf(String(name).toLowerCase()) !== -1) found = true;
  });
  return found;
}

export function parseBody(raw, contentType) {
  const text = String(raw || "");
  const type = String(contentType || "").toLowerCase();
  if (!text.trim()) return { source: "empty", fields: {} };
  if (type.indexOf("application/json") !== -1 || text.trim().charAt(0) === "{") {
    const fields = JSON.parse(text);
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new Error("json object required");
    return { source: "json", fields: flattenFields(fields) };
  }
  const fields = {};
  new URLSearchParams(text).forEach(function (value, key) { fields[key] = value; });
  return { source: "form", fields: fields };
}

export function flattenFields(fields) {
  const flat = Object.assign({}, fields);
  if (fields.data && typeof fields.data === "object" && !Array.isArray(fields.data)) {
    Object.keys(fields.data).forEach(function (key) {
      if (flat[key] == null || flat[key] === "") flat[key] = fields.data[key];
    });
    if (fields.data.status) flat.paymentStatus = fields.data.status;
    if (fields.data.statusCode != null) flat.statusCode = fields.data.statusCode;
  }
  return flat;
}

function field(fields, names) {
  for (let i = 0; i < names.length; i++) {
    if (fields[names[i]] != null && String(fields[names[i]]).trim() !== "") return String(fields[names[i]]).trim();
  }
  return "";
}

export function isPaidStatus(fields) {
  if (!fields || fields.error_message || fields.charges_attempts) return false;
  if (String(fields.status) === "0") return false;
  const code = field(fields, ["statusCode", "data[statusCode]"]);
  const hebrew = field(fields, ["paymentStatus", "data[status]"]);
  return code === "2" || hebrew === "שולם";
}

/* Null means the payload must not grant access. */
export function paidEvent(parsed) {
  const fields = parsed.fields || {};
  if (!isPaidStatus(fields)) return null;
  const email = field(fields, ["payerEmail", "data[payerEmail]", "email"]).toLowerCase();
  const paymentId = field(fields, ["transactionId", "transactionCode", "data[transactionId]"]);
  const transactionToken = field(fields, ["transactionToken", "data[transactionToken]"]);
  const sum = Number(field(fields, ["paymentSum", "sum", "data[sum]"]));
  if (!email || email.indexOf("@") === -1 || !paymentId || !(sum > 0)) return null;
  return {
    email: email,
    paymentId: paymentId,
    transactionToken: transactionToken,
    sum: sum,
    fields: fields,
    approveFields: scalarFields(fields)
  };
}

function scalarFields(fields) {
  const out = {};
  Object.keys(fields).forEach(function (key) {
    const value = fields[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[key] = String(value);
  });
  return out;
}

/* Docs require ApproveTransaction after a normal successful server update.
   Skip token-only and J4/J5 flows, which the same page says must not be approved this way.
   https://developers.grow.business/reference/approve-transaction */
export function needsApprove(fields) {
  const blob = JSON.stringify(fields || {});
  if (blob.indexOf("createTransactionWithToken") !== -1) return false;
  if (/"J4"|"J5"|J4J5/.test(blob)) return false;
  return true;
}

export function sameMoney(a, b) {
  return Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
}

/* getTransactionInfo success shape: https://developers.grow.business/reference/response-get-transaction-info */
export function transactionIsPaid(info, expected) {
  if (!info || !(info.status === 1 || info.status === "1") || !info.data || typeof info.data !== "object") return false;
  const data = info.data;
  const code = data.statusCode == null ? "" : String(data.statusCode);
  if (!(code === "2" || data.status === "שולם")) return false;
  if (expected.paymentId && String(data.transactionId) !== String(expected.paymentId)) return false;
  if (expected.sum != null && data.sum != null && data.sum !== "" && !sameMoney(data.sum, expected.sum)) return false;
  const email = String(data.payerEmail || "").trim().toLowerCase();
  if (email && email !== expected.email) return false;
  return true;
}
