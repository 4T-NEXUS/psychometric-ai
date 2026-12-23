import {
  CAPTURE_COMPLETED, DEFAULT_CURRENCY, DEFAULT_UNTIL, ORDER_APPROVED,
  captureAmount, captureCompleted, certUrlOk, emailFromCapture, emailFromOrder,
  headersComplete, moneyAllowed, orderAmount, orderIdFromCapture, parseEvent,
  webhookHeaders
} from "./parse.mjs";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

function expectedCurrency(deps) {
  return (deps && deps.currency) || DEFAULT_CURRENCY;
}

async function loadOrder(deps, orderId) {
  if (!orderId || !deps || typeof deps.getOrder !== "function") return null;
  try {
    const got = await deps.getOrder(orderId);
    return got && got.ok ? got.body : null;
  } catch (err) {
    return null;
  }
}

async function grantPaid(deps, paid) {
  const result = await deps.grant({
    email: paid.email,
    paymentId: paid.paymentId,
    sum: paid.sum,
    expiresAt: (deps && deps.expiresAt) || DEFAULT_UNTIL
  });
  if (!result || !result.ok) {
    if (result && result.revoked) return json({ ok: true, granted: false, revoked: true }, 200);
    if (result && result.duplicate) {
      if (deps && typeof deps.ensureBuyer === "function") {
        let buyer;
        try { buyer = await deps.ensureBuyer(paid.email); } catch (err) { buyer = null; }
        if (!buyer || !buyer.ok) return json({ ok: false, granted: true, duplicate: true, error: "buyer_user_failed" }, 500);
      }
      return json({ ok: true, granted: true, duplicate: true }, 200);
    }
    return json({ ok: false, error: "grant_failed" }, 500);
  }
  if (deps && typeof deps.ensureBuyer === "function") {
    let buyer;
    try {
      buyer = await deps.ensureBuyer(paid.email);
    } catch (err) {
      buyer = null;
    }
    if (!buyer || !buyer.ok) return json({ ok: false, granted: true, error: "buyer_user_failed" }, 500);
  }
  return json({ ok: true, granted: true }, 200);
}

async function handleCaptureCompleted(event, deps) {
  const resource = event.resource || {};
  const captureId = String(resource.id || "");
  if (!captureId) return json({ ok: false, error: "bad_payload" }, 400);

  if (deps && typeof deps.findByCaptureId === "function") {
    const seen = await deps.findByCaptureId(captureId);
    if (seen && seen.revoked_at) return json({ ok: true, granted: false, revoked: true, duplicate: true }, 200);
    if (seen && seen.email) {
      if (deps && typeof deps.ensureBuyer === "function") {
        let buyer;
        try { buyer = await deps.ensureBuyer(seen.email); } catch (err) { buyer = null; }
        if (!buyer || !buyer.ok) return json({ ok: false, granted: true, duplicate: true, error: "buyer_user_failed" }, 500);
      }
      return json({ ok: true, granted: true, duplicate: true }, 200);
    }
  }

  let confirmed = resource;
  if (deps && typeof deps.getCapture === "function") {
    let lookup;
    try {
      lookup = await deps.getCapture(captureId);
    } catch (err) {
      lookup = null;
    }
    if (!lookup || !lookup.ok || !lookup.body) return json({ ok: false, granted: false, error: "unverified" }, 422);
    confirmed = lookup.body;
    if (String(confirmed.id || "") !== captureId) return json({ ok: false, granted: false, error: "unverified" }, 422);
  }

  if (!captureCompleted(confirmed)) {
    return json({ ok: true, granted: false }, 200);
  }

  const amount = captureAmount(confirmed) || captureAmount(resource);
  if (!moneyAllowed(amount, null, deps && deps.allowedSums, expectedCurrency(deps))) {
    return json({ ok: true, granted: false }, 200);
  }

  const orderId = orderIdFromCapture(confirmed) || orderIdFromCapture(resource);
  const order = await loadOrder(deps, orderId);
  const email = emailFromCapture(confirmed, order) || emailFromCapture(resource, order);
  if (!email) return json({ ok: false, granted: false, error: "missing_email" }, 422);

  return grantPaid(deps, {
    email: email,
    paymentId: captureId,
    sum: Number(amount.value)
  });
}

async function handleOrderApproved(event, deps) {
  const resource = event.resource || {};
  const orderId = String(resource.id || "");
  if (!orderId) return json({ ok: false, error: "bad_payload" }, 400);

  let order = resource;
  const looked = await loadOrder(deps, orderId);
  if (looked) order = looked;

  const amount = orderAmount(order) || orderAmount(resource);
  if (!moneyAllowed(amount, null, deps && deps.allowedSums, expectedCurrency(deps))) {
    return json({ ok: true, granted: false, captured: false }, 200);
  }
  const email = emailFromOrder(order) || emailFromOrder(resource);
  if (!email) return json({ ok: false, granted: false, error: "missing_email" }, 422);

  if (!deps || typeof deps.captureOrder !== "function") {
    return json({ ok: true, granted: false, captured: false }, 200);
  }
  let captured;
  try {
    captured = await deps.captureOrder(orderId);
  } catch (err) {
    captured = null;
  }
  if (!captured || !captured.ok) return json({ ok: false, granted: false, error: "capture_failed" }, 500);
  return json({ ok: true, granted: false, captured: true, already: !!captured.already }, 200);
}

/* Verify every event with PayPal first. Unverified events never grant.
   Access is granted only on PAYMENT.CAPTURE.COMPLETED.
   CHECKOUT.ORDER.APPROVED captures the order so a closed tab still pays. */
export async function handlePaypalRequest(req, deps) {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  if (deps && deps.configured === false) return json({ ok: false, error: "not_configured" }, 503);

  const raw = await req.text();
  let event;
  try {
    event = parseEvent(raw);
  } catch (err) {
    return json({ ok: false, error: "bad_payload" }, 400);
  }

  const extracted = webhookHeaders(req.headers);
  if (!headersComplete(extracted) || !certUrlOk(extracted.certUrl)) {
    return json({ ok: false, error: "unverified" }, 401);
  }
  if (!deps || typeof deps.verifyWebhook !== "function") {
    return json({ ok: false, error: "not_configured" }, 503);
  }

  let verified;
  try {
    verified = await deps.verifyWebhook({ headers: extracted, rawEvent: raw, event: event });
  } catch (err) {
    verified = null;
  }
  if (!verified || verified.ok !== true) return json({ ok: false, error: "unverified" }, 401);

  const type = String(event.event_type || "");
  if (type === CAPTURE_COMPLETED) return handleCaptureCompleted(event, deps);
  if (type === ORDER_APPROVED) return handleOrderApproved(event, deps);
  return json({ ok: true, granted: false, ignored: true }, 200);
}
