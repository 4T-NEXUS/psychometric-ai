/* PayPal webhook parsing and entitlement writes.
   Signature verification is a separate PayPal API call.
   Buyer email is taken from the order custom_id set by the buy page,
   then from payer.email_address if custom_id is missing. */

import { buyerEmailOk, normalizeBuyerEmail } from "../grow-webhook/buyer.mjs";

export const DEFAULT_UNTIL = "2027-04-19T23:59:59+03:00";
export const DEFAULT_ALLOWED_SUMS = [199, 449];
export const DEFAULT_CURRENCY = "ILS";
export const DEFAULT_API_BASE = "https://api-m.sandbox.paypal.com";

export const CAPTURE_COMPLETED = "PAYMENT.CAPTURE.COMPLETED";
export const ORDER_APPROVED = "CHECKOUT.ORDER.APPROVED";

export function headerValue(headers, name) {
  if (!headers || typeof headers.get !== "function") return "";
  return String(headers.get(name) || headers.get(String(name).toLowerCase()) || "").trim();
}

export function webhookHeaders(headers) {
  return {
    authAlgo: headerValue(headers, "paypal-auth-algo"),
    certUrl: headerValue(headers, "paypal-cert-url"),
    transmissionId: headerValue(headers, "paypal-transmission-id"),
    transmissionSig: headerValue(headers, "paypal-transmission-sig"),
    transmissionTime: headerValue(headers, "paypal-transmission-time")
  };
}

export function headersComplete(extracted) {
  return !!(extracted && extracted.authAlgo && extracted.certUrl &&
    extracted.transmissionId && extracted.transmissionSig && extracted.transmissionTime);
}

/* PayPal signs with a cert hosted on paypal.com. Reject anything else. */
export function certUrlOk(certUrl) {
  try {
    const url = new URL(String(certUrl || ""));
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "paypal.com" || host.endsWith(".paypal.com");
  } catch (err) {
    return false;
  }
}

export function parseEvent(raw) {
  const text = String(raw || "");
  if (!text.trim()) throw new Error("empty");
  const event = JSON.parse(text);
  if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("json object required");
  return event;
}

export function sameMoney(a, b) {
  return Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
}

export function sumAllowed(sum, allowedSums) {
  const list = Array.isArray(allowedSums) && allowedSums.length ? allowedSums : DEFAULT_ALLOWED_SUMS;
  return list.some(function (item) { return sameMoney(item, sum); });
}

export function currencyOk(code, expected) {
  return String(code || "").trim().toUpperCase() === String(expected || DEFAULT_CURRENCY).toUpperCase();
}

export function moneyAllowed(amount, currency, allowedSums, expectedCurrency) {
  if (!amount) return false;
  const value = amount.value != null ? amount.value : amount;
  const code = amount.currency_code != null ? amount.currency_code : currency;
  return currencyOk(code, expectedCurrency) && sumAllowed(value, allowedSums);
}

function firstUnit(resource) {
  const units = resource && resource.purchase_units;
  if (!Array.isArray(units) || !units.length) return null;
  return units[0] && typeof units[0] === "object" ? units[0] : null;
}

export function emailFromCustomId(value) {
  const email = normalizeBuyerEmail(value);
  return buyerEmailOk(email) ? email : "";
}

export function emailFromOrder(resource) {
  const unit = firstUnit(resource);
  const fromCustom = emailFromCustomId(unit && (unit.custom_id || unit.customId));
  if (fromCustom) return fromCustom;
  const payer = resource && resource.payer;
  return emailFromCustomId(payer && (payer.email_address || payer.email));
}

export function emailFromCapture(resource, order) {
  const fromCustom = emailFromCustomId(resource && (resource.custom_id || resource.customId));
  if (fromCustom) return fromCustom;
  if (order) {
    const fromOrder = emailFromOrder(order);
    if (fromOrder) return fromOrder;
  }
  const payer = resource && resource.payer;
  return emailFromCustomId(payer && (payer.email_address || payer.email));
}

export function orderIdFromCapture(resource) {
  const related = resource && resource.supplementary_data && resource.supplementary_data.related_ids;
  if (related && related.order_id) return String(related.order_id);
  const links = resource && resource.links;
  if (Array.isArray(links)) {
    for (let i = 0; i < links.length; i++) {
      const href = String((links[i] && links[i].href) || "");
      const match = href.match(/\/v2\/checkout\/orders\/([^/?#]+)/);
      if (match) return match[1];
    }
  }
  return "";
}

export function captureAmount(resource) {
  return resource && resource.amount ? resource.amount : null;
}

export function orderAmount(resource) {
  const unit = firstUnit(resource);
  return unit && unit.amount ? unit.amount : null;
}

export function captureCompleted(resource) {
  return !!(resource && String(resource.status || "").toUpperCase() === "COMPLETED" && resource.id);
}

/* Skip a revoked row. Never write revoked_at, so a late duplicate cannot re-grant. */
export function entitlementWrite(existing, paid) {
  if (existing && existing.revoked_at) return { action: "skip", ok: false, revoked: true };
  if (existing && existing.payment_ref && paid.paymentId &&
      String(existing.payment_ref) === String(paid.paymentId)) {
    return { action: "duplicate", ok: true };
  }
  if (existing) {
    return {
      action: "update",
      ok: true,
      row: { expires_at: paid.expiresAt, source: "paypal", payment_ref: paid.paymentId }
    };
  }
  return {
    action: "insert",
    ok: true,
    row: {
      email: paid.email,
      expires_at: paid.expiresAt,
      source: "paypal",
      payment_ref: paid.paymentId
    }
  };
}

export function allowedSumsFromEnv(raw) {
  if (!raw) return DEFAULT_ALLOWED_SUMS.slice();
  const list = String(raw).split(",").map(function (item) { return Number(item.trim()); }).filter(function (item) { return item > 0; });
  return list.length ? list : DEFAULT_ALLOWED_SUMS.slice();
}
