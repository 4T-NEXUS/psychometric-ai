import { needsApprove, paidEvent, parseBody, queryHasSecret, safeEqual } from "./parse.mjs";

const DEFAULT_UNTIL = "2027-04-19T23:59:59+03:00";
const SECRET_HEADER = "x-grow-webhook-secret";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

/* deps.secret, deps.configured, deps.verify(paid), deps.approve(paid), deps.grant(paid) */
export async function handleGrowRequest(req, deps) {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const secret = String((deps && deps.secret) || "");
  if (!secret || (deps && deps.configured === false)) return json({ ok: false, error: "not_configured" }, 503);
  if (queryHasSecret(req.url)) return json({ ok: false, error: "query_secret" }, 401);
  const header = req.headers.get(SECRET_HEADER) || "";
  if (!(await safeEqual(header, secret))) return json({ ok: false, error: "unauthorized" }, 401);
  const raw = await req.text();
  let parsed;
  try {
    parsed = parseBody(raw, req.headers.get("content-type"));
  } catch (err) {
    return json({ ok: false, error: "bad_payload" }, 400);
  }
  const paid = paidEvent(parsed);
  if (!paid) return json({ ok: true, granted: false }, 200);
  if (!paid.transactionToken) return json({ ok: false, granted: false, error: "unverified" }, 422);
  const verified = await deps.verify(paid);
  if (!verified || !verified.ok) return json({ ok: false, granted: false, error: "unverified" }, 422);
  if (needsApprove(paid.fields)) {
    const approved = await deps.approve(paid);
    if (!approved || !approved.ok) return json({ ok: false, granted: false, error: "approve_failed" }, 502);
  }
  const result = await deps.grant({
    email: paid.email,
    paymentId: paid.paymentId,
    sum: paid.sum,
    expiresAt: (deps && deps.expiresAt) || DEFAULT_UNTIL
  });
  if (!result || !result.ok) return json({ ok: false, error: "grant_failed" }, 500);
  return json({ ok: true, granted: true }, 200);
}

export { DEFAULT_UNTIL, SECRET_HEADER };
