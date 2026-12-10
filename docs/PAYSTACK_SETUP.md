# Hotel OS live payment and reservation deployment checklist

**Current state:** A guest-facing booking page and server-side Paystack checkout initializer are in the repository. Real checkout is intentionally unavailable until authoritative room inventory and a dedicated Supabase hotel property are configured. Paystack live keys alone do not make online bookings safe to accept.

## URLs for the existing Vercel domain

- Guest website: https://hotel-os-livid.vercel.app/
- Full-price booking page: https://hotel-os-livid.vercel.app/book.html
- Live webhook URL: https://hotel-os-livid.vercel.app/api/paystack-webhook
- Live browser callback URL: https://hotel-os-livid.vercel.app/payment-callback.html

## Prerequisites in order

1. Create a **dedicated Hotel OS Supabase project** (never reuse the Honor ERP database or another project's production data).
2. Apply the reviewed migrations, in filename order:
   - `20261111010000_schema.sql`
   - `20261111011000_operations.sql`
   - `20261111012000_paystack_webhook.sql`
   - `20261111013000_public_booking.sql`
3. Create a real `properties` record with currency `NGN`. Use its UUID as the Vercel `HOTEL_PROPERTY_ID`.
4. Create the actual `room_types` and physical `rooms` in Supabase; approve the rates in **kobo**, set only genuinely bookable rooms `active=true`, `condition=ready`. Do not copy browser-only example data to production.
5. In **Vercel → hotel-os → Settings → Environment Variables**, configure server-only:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `HOTEL_PROPERTY_ID`
   - `PAYSTACK_SECRET_KEY` = the key for your desired Paystack mode
   - `PAYSTACK_WEBHOOK_SECRET` = your Paystack signing secret (if using the new signature header)
   - `HOTEL_PAYMENTS_ENABLED` = `false` until the reviews and integration checks below pass
   Never expose keys beginning with `sk_` or the Supabase service-role key in the public HTML.
6. Confirm Paystack's webhook URL and callback URL above, then redeploy **after** setting the values.
7. Use signed webhook requests and authorised test transactions to verify: room hold prevents two simultaneous bookings; total charged equals server-approved rate; failed/abandoned payments aren't confirmed; successful Paystack verification atomically updates the reservation, folio and payment record; duplicate webhook delivery records only one payment; late payment after hold expiry goes to manual review.
8. Confirm response handling, logs, rate limiting/bot protection and a refund/reconciliation procedure. Once all checks pass, set `HOTEL_PAYMENTS_ENABLED=true` and redeploy.

## Full payment only

The new guest booking page doesn't offer deposits. It doesn't trust prices calculated in the browser; the server retrieves the room rate from the actual hotel database and submits the complete amount to Paystack.

## Distinction between payment and booking

`charge.success` webhooks are signed, verified against Paystack's transaction API, recorded once and matched to a hotel-UUID checkout session. The `hotel_complete_checkout` SQL procedure confirms the reservation only when the reference, amount and currency match. A browser return alone cannot confirm a stay.

If a payment succeeds after the original room hold expires, it is recorded for manual review rather than confirming an unavailable room. Operators must resolve or refund it promptly.

## Limits and things not yet done

- No connected hotel property or real room data has been verified through this conversation.
- The migration files have been committed to GitHub; pushing them does **not** apply them to Supabase.
- The Vercel team's settings were not accessible to this connection, so values and deployment behaviour were not independently confirmed.
- The public enquiry forms for tables, events and contact do not send messages yet; they explicitly report that the service is not connected.
- Restaurant delivery, table booking, housekeeping and guest service operations still require authoritative staff APIs and data.
- Do not accept real reservations until the above deployment checks succeed.

### Per-hotel callback origin

Set the **server-only** `HOTEL_PUBLIC_BASE_URL` to the approved HTTPS origin of this hotel's guest website (for example, `https://hotel.example`). Checkout sends Paystack to `<origin>/payment-callback.html`. The variable must contain an HTTPS origin only: no path, query, credentials or alternate port. An invalid value fails checkout closed **before** creating a booking hold or contacting Paystack. Never derive the callback destination from the incoming Host/Origin headers or guest-submitted data. When unset, the existing legacy `https://hotel-os-livid.vercel.app/payment-callback.html` fallback remains for compatibility; custom hotel installations must set their own origin. The callback only displays verification status and does not confirm a booking; that requires the verified webhook and database transaction.

## USD room bookings

For the Lagos Hotel OS catalog, the starting online room rates below use a one time conversion of the published NGN prices at ₦1,393.17 per US dollar (CBN central rate for December 9, 2026, as published by [Dataminal](https://dataminal.com/nigeria/exchange-rate)). Store the results as fixed room rates in USD cents. The pricing and payment code has no live foreign exchange dependency.

| Room | Published NGN rate | Initial USD rate |
| --- | ---: | ---: |
| Standard Room | ₦400,000 | $287.11 |
| Deluxe Room | ₦800,000 | $574.23 |
| Special Room | ₦1,200,000 | $861.34 |
| Presidential Room | ₦1,600,000 | $1,148.46 |

After applying the USD room checkout migration, populate the USD rate on the intended property's room types. Bind the property's verified UUID as `$1` when executing the SQL from an operator session. The base price check prevents applying stale conversion values to a room whose price changed during rollout.

```sql
update public.room_types as room set nightly_rate_usd_minor = price.usd_cents
from (values
 ('Standard Room', 40000000, 28711),
 ('Deluxe Room', 80000000, 57423),
 ('Special Room', 120000000, 86134),
 ('Presidential Room', 160000000, 114846)
) as price(name, ngn_kobo, usd_cents)
where room.property_id = $1 and room.active and room.name = price.name
 and room.nightly_rate_minor = price.ngn_kobo and room.nightly_rate_usd_minor is null
returning room.id, room.name, room.nightly_rate_usd_minor;
```

Set `HOTEL_ROOM_CURRENCY=USD` on the web deployment only after verifying the intended Paystack merchant can accept USD and all bookable categories have an intentional dollar rate. USD room checkout uses Paystack. For a Nigerian merchant, [Paystack documents](https://support.paystack.com/en/articles/2130690) its USD confirmation and Zenith Bank USD account requirements. Restaurant payments and staff-created naira reservations use their existing currency. A restaurant order in naira is paid separately from a USD room folio.

Verify the guest quote, hosted payment amount, receipt, cancellation approval, and finance records in the relevant environment before rollout. Selecting `HOTEL_ROOM_CURRENCY=NGN` switches new room quotes back to naira while existing attempts and receipts retain the stored currency.

## Country room rates

Apply the country pricing migration and enable `HOTEL_ROOM_MARKET_PRICING` on the web deployment to use country pricing. In the staff dashboard's room rates list, **Price per night (₦)** edits the Nigeria base price. Expand **Dollar and country rates** to set the International USD default or a specific country's price and currency. The USD values are entered independently in dollars. In a configured country, rooms without an override use the base rate in that country's currency. The International default is used for other visitors when it has published rates.

Vercel supplies a coarse country hint. Guests can select another available pricing market on the room and booking screens. Checkout stores the selected market with the room reservation and validates the accepted price and currency before making a payment. No IP address is stored by this pricing feature.

With market pricing enabled, leave `HOTEL_PAYSTACK_USD_ENABLED=false` until the property confirms that its Paystack merchant can accept USD. Nigeria checkout remains eligible for NGN with the existing provider settings. Enable the USD flag only after merchant confirmation and validate the payment with the property owner before release.
