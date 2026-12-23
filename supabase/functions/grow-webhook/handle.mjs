import {
  needsApprove, paidEvent, parseBody, presentedSecretOk, queryHasSecret, sumAllowed, transactionIsPaid
} from "./parse.mjs";

const DEFAULT_UNTIL = "2027-04-19T23:59:59+03:00";
const SECRET_HEADER = "x-grow-webhook-secret";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

function logApproveFailure(deps, paid) {
  const line = "approve_failed payment " + paid.paymentId;
  if (deps && typeof deps.log === "function") deps.log(line);
  else console.error(line);
}

/* Order: secret, paid status, getTransactionInfo, grant, buyer login account, then approveTransaction.
   Approve failure does not revoke. A later callback can approve again because grant is idempotent.
   https://developers.grow.business/reference/server-response-1 */
export async function handleGrowRequest(req, deps) {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  if (deps && deps.configured === false) return json({ ok: false, error: "not_configured" }, 503);
  if (queryHasSecret(req.url)) return json({ ok: false, error: "query_secret" }, 401);
  const raw = await req.text();
  let parsed;
  try {
    parsed = parseBody(raw, req.headers.get("content-type"));
  } catch (err) {
    return json({ ok: false, error: "bad_payload" }, 400);
  }
  const secret = String((deps && deps.secret) || "");
  const bodyKey = String((parsed.fields && (parsed.fields.webhookKey || parsed.fields.webhook_key)) || "");
  const header = req.headers.get(SECRET_HEADER) || "";
  if ((header || bodyKey) && !secret) return json({ ok: false, error: "not_configured" }, 503);
  if (!(await presentedSecretOk(secret, header, bodyKey))) return json({ ok: false, error: "unauthorized" }, 401);
  const paid = paidEvent(parsed);
  if (!paid || !sumAllowed(paid.sum, deps && deps.allowedSums)) return json({ ok: true, granted: false }, 200);
  if (!paid.transactionToken) return json({ ok: false, granted: false, error: "unverified" }, 422);
  let verified;
  try {
    verified = await deps.verify(paid);
  } catch (err) {
    return json({ ok: false, granted: false, error: "unverified" }, 422);
  }
  const info = verified && verified.info;
  if (!verified || verified.ok === false || !transactionIsPaid(info, {
    paymentId: paid.paymentId,
    sum: paid.sum,
    email: paid.email,
    pageCode: deps && deps.pageCode,
    allowedSums: deps && deps.allowedSums
  })) return json({ ok: false, granted: false, error: "unverified" }, 422);
  const result = await deps.grant({
    email: paid.email,
    paymentId: paid.paymentId,
    sum: paid.sum,
    expiresAt: (deps && deps.expiresAt) || DEFAULT_UNTIL
  });
  if (!result || !result.ok) {
    if (result && result.revoked) return json({ ok: true, granted: false, revoked: true }, 200);
    return json({ ok: false, error: "grant_failed" }, 500);
  }
  /* Only a granted (paid, not revoked) buyer gets a login account.
     Failure returns 500 so Grow retries; grant and account creation are idempotent. */
  if (deps && typeof deps.ensureBuyer === "function") {
    let buyer;
    try {
      buyer = await deps.ensureBuyer(paid.email);
    } catch (err) {
      buyer = null;
    }
    if (!buyer || !buyer.ok) return json({ ok: false, granted: true, error: "buyer_user_failed" }, 500);
  }
  if (needsApprove(paid.fields)) {
    try {
      const approved = await deps.approve(paid);
      if (!approved || !approved.ok) {
        logApproveFailure(deps, paid);
        return json({ ok: true, granted: true, approve: "retry" }, 200);
      }
    } catch (err) {
      logApproveFailure(deps, paid);
      return json({ ok: true, granted: true, approve: "retry" }, 200);
    }
  }
  return json({ ok: true, granted: true }, 200);
}

export { DEFAULT_UNTIL, SECRET_HEADER };
