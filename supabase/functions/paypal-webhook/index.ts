// Not deployed. verify_jwt must stay false: PayPal does not send a Supabase JWT.
// Secrets stay in Edge Function env, never in the site:
// PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID, PAYPAL_API_BASE,
// SUPABASE_SERVICE_ROLE_KEY.
// Verify: POST /v1/notifications/verify-webhook-signature
// https://developer.paypal.com/api/webhooks/v1/verify-webhook-signature-post

import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { handlePaypalRequest } from "./handle.mjs";
import { entitlementWrite, allowedSumsFromEnv, DEFAULT_API_BASE, DEFAULT_CURRENCY, DEFAULT_UNTIL } from "./parse.mjs";
import { createPaypalClient } from "./paypal.mjs";
import { ensureBuyerUser } from "../grow-webhook/buyer.mjs";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get(name: string): string | undefined };
};

Deno.serve(function (req) {
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("PAYPAL_CLIENT_SECRET") || "";
  const webhookId = Deno.env.get("PAYPAL_WEBHOOK_ID") || "";
  const apiBase = Deno.env.get("PAYPAL_API_BASE") || DEFAULT_API_BASE;
  const paypal = createPaypalClient({
    apiBase: apiBase,
    clientId: clientId,
    clientSecret: clientSecret,
    webhookId: webhookId
  });
  return handlePaypalRequest(req, {
    configured: Boolean(clientId && clientSecret && webhookId),
    allowedSums: allowedSumsFromEnv(Deno.env.get("ALLOWED_SUMS") || ""),
    currency: Deno.env.get("PAYPAL_CURRENCY") || DEFAULT_CURRENCY,
    expiresAt: Deno.env.get("ACCESS_UNTIL") || DEFAULT_UNTIL,
    verifyWebhook: function (input) { return paypal.verifyWebhook(input); },
    getCapture: function (id) { return paypal.getCapture(id); },
    getOrder: function (id) { return paypal.getOrder(id); },
    captureOrder: function (id) { return paypal.captureOrder(id); },
    findByCaptureId: async function (captureId) {
      const url = Deno.env.get("SUPABASE_URL") || "";
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (!url || !key) return null;
      const supabase = createClient(url, key);
      const existing = await supabase.from("entitlements").select("email,payment_ref,revoked_at").eq("payment_ref", captureId).maybeSingle();
      if (existing.error || !existing.data) return null;
      return existing.data;
    },
    ensureBuyer: async function (email) {
      const url = Deno.env.get("SUPABASE_URL") || "";
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (!url || !key) return { ok: false };
      const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
      return ensureBuyerUser(supabase.auth.admin, email);
    },
    grant: async function (paid) {
      const url = Deno.env.get("SUPABASE_URL") || "";
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (!url || !key) return { ok: false };
      const supabase = createClient(url, key);
      const byCapture = await supabase.from("entitlements").select("email,revoked_at,payment_ref").eq("payment_ref", paid.paymentId).maybeSingle();
      if (byCapture.error) return { ok: false };
      if (byCapture.data) {
        if (byCapture.data.revoked_at) return { ok: false, revoked: true };
        return { ok: true, duplicate: true };
      }
      const existing = await supabase.from("entitlements").select("email,revoked_at,payment_ref").eq("email", paid.email).maybeSingle();
      if (existing.error) return { ok: false };
      const decision = entitlementWrite(existing.data, paid);
      if (decision.action === "skip") return { ok: false, revoked: true };
      if (decision.action === "duplicate") return { ok: true, duplicate: true };
      if (decision.action === "update") {
        const updated = await supabase.from("entitlements").update(decision.row).eq("email", paid.email).is("revoked_at", null).select("email");
        return { ok: !updated.error && !!(updated.data && updated.data.length) };
      }
      const inserted = await supabase.from("entitlements").insert(decision.row);
      return { ok: !inserted.error };
    }
  });
});
