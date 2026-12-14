// Grow webhook stub. Not deployed in milestone 1.
// Deploy later with verify_jwt = false: Grow does not send a Supabase JWT.
// GROW_WEBHOOK_SECRET and SUPABASE_SERVICE_ROLE_KEY stay in Edge Function secrets.
// Never put the service role key in the site or in git.
// ApproveTransaction is intentionally not called here. Add it before any live charge,
// after Noam confirms the Grow account and the exact callback shape.

import { createClient } from "npm:@supabase/supabase-js@2";
import { handleGrowRequest } from "./handle.mjs";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get(name: string): string | undefined };
};

Deno.serve(function (req) {
  return handleGrowRequest(req, {
    secret: Deno.env.get("GROW_WEBHOOK_SECRET") || "",
    expiresAt: Deno.env.get("ACCESS_UNTIL") || "2027-04-19T23:59:59+03:00",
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
