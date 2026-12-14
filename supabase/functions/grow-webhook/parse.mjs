/* Grow does not sign webhooks. Official account webhooks are JSON and carry webhookKey.
   The createPaymentProcess callback is form-encoded and is not signed; the secret lives in the URL.
   Confirm the live shape with Grow before any real charge. This milestone is not deployed. */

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

export async function secretOk(secret, queryKey, bodyKey) {
  if (!secret) return false;
  const query = queryKey || "";
  const body = bodyKey || "";
  if (!query && !body) return false;
  if (query && !(await safeEqual(query, secret))) return false;
  if (body && !(await safeEqual(body, secret))) return false;
  return true;
}

export function parseBody(raw, contentType) {
  const text = String(raw || "");
  const type = String(contentType || "").toLowerCase();
  if (!text.trim()) return { source: "empty", fields: {}, bodyKey: "" };
  if (type.indexOf("application/json") !== -1 || text.trim().charAt(0) === "{") {
    const fields = JSON.parse(text);
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw new Error("json object required");
    }
    return { source: "json", fields: fields, bodyKey: String(fields.webhookKey || "") };
  }
  const fields = {};
  new URLSearchParams(text).forEach(function (value, key) { fields[key] = value; });
  return { source: "form", fields: fields, bodyKey: String(fields.webhookKey || "") };
}

function field(fields, names) {
  for (let i = 0; i < names.length; i++) {
    if (fields[names[i]] != null && String(fields[names[i]]).trim() !== "") return String(fields[names[i]]).trim();
  }
  return "";
}

/* Returns a paid event, or null when the payload is understood but must not grant access. */
export function paidEvent(parsed) {
  const fields = parsed.fields || {};
  if (fields.error_message || fields.charges_attempts) return null;
  const email = field(fields, ["payerEmail", "data[payerEmail]", "email"]).toLowerCase();
  const paymentId = field(fields, ["transactionCode", "transactionId", "data[transactionId]"]);
  const sum = Number(field(fields, ["paymentSum", "sum", "data[sum]"]));
  if (!email || email.indexOf("@") === -1 || !paymentId || !(sum > 0)) return null;
  if (parsed.source === "form") {
    const status = field(fields, ["status"]);
    const statusCode = field(fields, ["statusCode", "data[statusCode]"]);
    if (status && status !== "1") return null;
    if (statusCode !== "2") return null;
  }
  return { email: email, paymentId: paymentId, sum: sum };
}
