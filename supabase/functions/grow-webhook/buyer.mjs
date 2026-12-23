/* Buyer login account.
   The app asks for a login code with shouldCreateUser: false, so Supabase sends
   a code only to an auth user that already exists. A first-time buyer has no
   auth user yet. After a verified payment is granted, the webhook makes sure
   the buyer's auth user exists (Supabase admin API, service role, server side).
   Creating the user gives no content access by itself: access still comes only
   from a valid, unrevoked entitlements row (has_access in schema.sql). */

export function normalizeBuyerEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function buyerEmailOk(email) {
  const clean = normalizeBuyerEmail(email);
  return clean.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/* Supabase answers "already registered" when the buyer already has an account
   (repeat purchase, manual account, earlier callback). That is success. */
export function userAlreadyExists(error) {
  if (!error) return false;
  const code = String(error.code || "").toLowerCase();
  if (code === "email_exists" || code === "user_already_exists") return true;
  const msg = String(error.message || error.msg || "").toLowerCase();
  return msg.indexOf("already been registered") !== -1 ||
    msg.indexOf("already registered") !== -1 ||
    msg.indexOf("already exists") !== -1;
}

/* admin is supabase.auth.admin (or a test double with createUser). */
export async function ensureBuyerUser(admin, email) {
  const clean = normalizeBuyerEmail(email);
  if (!buyerEmailOk(clean)) return { ok: false, error: "bad_email" };
  if (!admin || typeof admin.createUser !== "function") return { ok: false, error: "no_admin" };
  let res;
  try {
    res = await admin.createUser({ email: clean, email_confirm: true });
  } catch (err) {
    if (userAlreadyExists(err)) return { ok: true, created: false };
    return { ok: false, error: "create_failed" };
  }
  if (!res) return { ok: false, error: "create_failed" };
  if (res.error) {
    if (userAlreadyExists(res.error)) return { ok: true, created: false };
    return { ok: false, error: "create_failed" };
  }
  return { ok: true, created: true };
}
