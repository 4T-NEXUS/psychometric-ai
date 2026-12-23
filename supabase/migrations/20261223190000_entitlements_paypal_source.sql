-- Allow PayPal as an entitlements source. Grow rows stay valid.
-- This file does not change RLS.

alter table public.entitlements
  drop constraint if exists entitlements_source_check;

alter table public.entitlements
  add constraint entitlements_source_check
  check (source in ('manual', 'grow', 'paypal'));
