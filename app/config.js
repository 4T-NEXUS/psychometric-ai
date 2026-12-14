/* All client settings live here. Leave the secrets empty until the accounts exist.
   Fill only the anon key. Never put the Supabase service role, Brevo SMTP key,
   or Grow webhook secret in this file. */
window.APP_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  GOATCOUNTER_ENABLED: false,
  GOATCOUNTER_SITE: "",
  ACCESS_UNTIL: "2027-04-19T23:59:59+03:00",
  LOCAL_ALLOWLIST: ["demo@example.com"]
};
