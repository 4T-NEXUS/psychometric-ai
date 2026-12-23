/* All client settings live here.
   Fill only the anon key. Never put the Supabase service role, Brevo SMTP key,
   Grow webhook secret, or PayPal secret in this file.
   PAYPAL_CLIENT_ID is the public JS SDK id. Leave it empty to hide checkout. */
window.APP_CONFIG = {
  SUPABASE_URL: "https://xdcjclczwpnqxlxyqdwj.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhkY2pjbGN6d3BucXhseHlxZHdqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMzYzNzMsImV4cCI6MjExMjkxMjM3M30.SIK6xsdm0WLZxNnrVVy7kY76RGxQ82sTgGJ2LXHGLpU",
  GOATCOUNTER_ENABLED: true,
  GOATCOUNTER_SITE: "psychometric-ai",
  ACCESS_UNTIL: "2027-04-19T23:59:59+03:00",
  LOCAL_ALLOWLIST: ["demo@example.com"],
  PAYPAL_CLIENT_ID: "",
  PAYPAL_CURRENCY: "ILS",
  PAYPAL_PRICES: [199, 449],
  PAYPAL_PRICE: 199
};
