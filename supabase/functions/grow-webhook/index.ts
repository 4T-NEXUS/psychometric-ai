// Not deployed. verify_jwt must stay false: Grow does not send a Supabase JWT.
// Secrets stay in Edge Function env, never in the site:
// GROW_WEBHOOK_SECRET, GROW_USER_ID, GROW_PAGE_CODE, GROW_API_BASE, SUPABASE_SERVICE_ROLE_KEY.
// Lookup: https://developers.grow.business/reference/get-transaction-info
// Approve after a normal paid update: https://developers.grow.business/reference/server-response-1
// ApproveTransaction does not itself change the charge: https://developers.grow.business/reference/approve-transaction

import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { handleGrowRequest } from "./handle.mjs";
import { transactionIsPaid } from "./parse.mjs";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get(name: string): string | undefined };
};

function formBody(fields: Record<string, string>): URLSearchParams {
  const body = new URLSearchParams();
  Object.keys(fields).forEach(function (key) {
    if (fields[key] != null && fields[key] !== "") body.set(key, String(fields[key]));
  });
  return body;
}

async function growPost(base: string, path: string, fields: Record<string, string>) {
  const response = await fetch(base.replace(/\/$/, "") + path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: formBody(fields)
  });
  if (!response.ok) return { status: 0, err: { message: "http " + response.status } };
  return response.json();
}

Deno.serve(function (req) {
  const secret = Deno.env.get("GROW_WEBHOOK_SECRET") || "";
  const userId = Deno.env.get("GROW_USER_ID") || "";
  const pageCode = Deno.env.get("GROW_PAGE_CODE") || "";
  const base = Deno.env.get("GROW_API_BASE") || "";
  return handleGrowRequest(req, {
    secret: secret,
    configured: Boolean(secret && userId && pageCode && base),
    expiresAt: Deno.env.get("ACCESS_UNTIL") || "2027-04-19T23:59:59+03:00",
    verify: async function (paid) {
      const info = await growPost(base, "/api/light/server/1.0/getTransactionInfo", {
        userId: userId,
        pageCode: pageCode,
        transactionId: paid.paymentId,
        transactionToken: paid.transactionToken
      });
      return { ok: transactionIsPaid(info, paid) };
    },
    approve: async function (paid) {
      const info = await growPost(base, "/api/light/server/1.0/approveTransaction", Object.assign({
        userId: userId,
        pageCode: pageCode
      }, paid.approveFields));
      return { ok: !!(info && (info.status === 1 || info.status === "1") && !info.err) };
    },
    grant: async function (paid) {
      const url = Deno.env.get("SUPABASE_URL") || "";
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (!url || !key) return { ok: false };
      const supabase = createClient(url, key);
      const { error } = await supabase.from("entitlements").upsert({
        email: paid.email,
        expires_at: paid.expiresAt,
        source: "grow",
        payment_ref: paid.paymentId,
        revoked_at: null
      }, { onConflict: "email" });
      return { ok: !error };
    }
  });
});
