# psychometric-ai

Static site on GitHub Pages, plus Supabase Edge Functions for paid access.

## Tests

```
npm test
```

## PayPal webhook

The function lives in `supabase/functions/paypal-webhook`. It is not deployed from this repo. Grow webhook files are separate and unchanged.

Set these as Edge Function secrets. Never commit the values:

| Name | Purpose |
| --- | --- |
| `PAYPAL_CLIENT_ID` | PayPal REST app client id. Used for OAuth client-credentials. |
| `PAYPAL_CLIENT_SECRET` | PayPal REST app secret. |
| `PAYPAL_WEBHOOK_ID` | Webhook id from the PayPal dashboard, needed to verify signatures. |
| `PAYPAL_API_BASE` | PayPal API host. Default: `https://api-m.sandbox.paypal.com`. Live: `https://api-m.paypal.com`. |

The function also uses the existing Supabase secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Optional: `ALLOWED_SUMS` (default `199,449`), `ACCESS_UNTIL` (default `2027-04-19T23:59:59+03:00`), `PAYPAL_CURRENCY` (default `ILS`).

Webhook URL after deploy:

`https://<project-ref>.supabase.co/functions/v1/paypal-webhook`

Subscribe the webhook to `PAYMENT.CAPTURE.COMPLETED` and `CHECKOUT.ORDER.APPROVED`. `verify_jwt` must stay false.

Each event is verified with PayPal `POST /v1/notifications/verify-webhook-signature`. Unverified events are rejected. Access is granted only after a completed capture whose amount and currency match an allowed ILS price. Duplicate deliveries are ignored by capture id. On success the existing `buyer.mjs` helper creates the buyer login user, with access until 19.4.2027.

Apply `supabase/migrations/20261223190000_entitlements_paypal_source.sql` before the first PayPal grant, so `entitlements.source` can be `paypal`.

## Site checkout flag

`/buy/` holds a PayPal JS SDK Smart Buttons snippet (currency ILS). It stays hidden while `PAYPAL_CLIENT_ID` in `app/config.js` is empty, so the live site shows no PayPal checkout. The client id on the site is the public SDK id. The secret stays in Supabase only.

The buy page is `noindex` and is not linked from the homepage.
