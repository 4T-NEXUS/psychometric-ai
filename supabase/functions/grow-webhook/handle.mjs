import { paidEvent, parseBody, secretOk } from "./parse.mjs";

const DEFAULT_UNTIL = "2027-04-19T23:59:59+03:00";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

/* deps.secret, deps.expiresAt, deps.grant(paid) -> { ok: boolean } */
export async function handleGrowRequest(req, deps) {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const secret = String((deps && deps.secret) || "");
  if (!secret) return json({ ok: false, error: "not_configured" }, 503);
  const raw = await req.text();
  let parsed;
  try {
    parsed = parseBody(raw, req.headers.get("content-type"));
  } catch (err) {
    return json({ ok: false, error: "bad_payload" }, 400);
  }
  const queryKey = new URL(req.url).searchParams.get("key") || "";
  if (!(await secretOk(secret, queryKey, parsed.bodyKey))) return json({ ok: false, error: "unauthorized" }, 401);
  const paid = paidEvent(parsed);
  if (!paid) return json({ ok: true, granted: false }, 200);
  const result = await deps.grant({
    email: paid.email,
    paymentId: paid.paymentId,
    sum: paid.sum,
    expiresAt: deps.expiresAt || DEFAULT_UNTIL
  });
  if (!result || !result.ok) return json({ ok: false, error: "grant_failed" }, 500);
  return json({ ok: true, granted: true }, 200);
}

export { DEFAULT_UNTIL };
