# HOTEL OS — AGENT 04: INTERNATIONAL COMMERCIAL ENGINEERING

## 1. Assignment

You are responsible for extending Hotel OS into a commercially usable international hospitality product.

Repository: https://github.com/NIDHOGGR-shadow/hotel-os

Hotel OS must be capable of serving independent hotels operating in supported international markets, including hotels that price their services in USD, GBP and EUR.

Preserve NGN support.

This assignment operates within the shared three hour target for six engineering workstreams.

Prioritize implementation within the first 90 minutes and assist integration afterward.

Do not introduce unrelated products, unnecessary AI features or a new financial platform.

## 2. Initial investigation

Inspect:

- Property configuration.
- Room rates.
- Booking quotation logic.
- Availability calculation.
- Payment initialization.
- Reservation holds.
- Catalog prices.
- Dining orders.
- Folio accounting.
- Receipts.
- Refunds.
- Reconciliation.
- Owner and financial reporting.
- Property timezones.
- Existing currency-related migrations.

Review the previously documented NGN-only booking restrictions and identify every affected application layer.

Read all applicable Worthkind master protocols from `docs/worthkind-master-protocols-20261207`, under `docs/worthkind-protocols/`.

Verify the current provider documentation and merchant-country eligibility rather than assuming international cards imply international currency settlement.

## 3. Currency architecture

Implement a clearly defined property-level pricing currency.

Initial target currencies:

- NGN.
- USD.
- GBP.
- EUR.

A hotel must be able to configure its approved operating currency without changing the application source code for every property.

A property's currency must be validated server-side.

Reject unsupported and invalid currency codes.

Existing NGN properties and financial history must remain functional and unchanged.

A currency change must never reinterpret an existing payment or historical monetary amount as a different currency.

## 4. Monetary accuracy

Use the existing approved monetary data model where appropriate.

Ensure financial calculations use exact integer minor units or another approved exact decimal representation.

Do not use floating-point arithmetic for authoritative financial amounts.

Verify:

- Room rates.
- Nightly totals.
- Discounts.
- Taxes and fees where supported.
- Dining quantities.
- Service prices.
- Folio balances.
- Refund amounts.
- Outstanding balances.
- Financial totals.
- Provider charge amounts.

Use correct currency symbols, formatting and decimal behavior.

Do not assume that every possible future currency has two decimal places.

Avoid introducing currency-related data corruption during migration.

## 5. Authoritative pricing and booking

Ensure the entire reservation workflow consumes the property's authoritative currency.

Cover:

- Room listing prices.
- Availability responses.
- Server-generated quotes.
- Booking holds.
- Reservation confirmation.
- Checkout sessions.
- Payment transactions.
- Receipts.
- Refunds.
- Folio entries.

The browser must not be able to substitute the currency or amount.

Freeze the relevant quote and currency information for an accepted transaction so subsequent property configuration changes do not alter existing obligations.

Reject mismatches between booking, quotation, payment provider and settlement currencies.

## 6. Dining, services and catalog

Extend approved hotel catalog and purchasing functionality to the configured property currency.

Cover:

- Food and beverages.
- Room service.
- Laundry.
- Facilities.
- Hotel services.
- Applicable experience and event prices.

Coordinate frontend price display with Agent 1.

Ensure the backend remains authoritative for every payable item.

Do not display an international currency while sending an NGN charge to the payment provider.

## 7. Merchant configuration

Design and complete the approved mechanism for selecting an eligible payment provider and merchant arrangement per hotel.

Inspect the existing deployment architecture before deciding whether merchant configuration is isolated per deployment or handled through authorized multitenant routing.

Preserve property isolation.

Do not expose one hotel's payment credentials or financial information to another hotel.

The merchant model must account for:

- Merchant country.
- Provider eligibility.
- Supported transaction currency.
- Merchant account capabilities.
- Settlement and payout configuration.
- Payment method availability.
- Provider activation status.

For an unsupported provider or currency combination, fail safely before creating a financial obligation.

Do not automatically substitute another hotel's merchant account.

Do not create payment accounts using inaccurate country or business information.

Do not implement a new Stripe Connect marketplace or other payment platform without an approved architectural requirement.

Coordinate provider implementation with Agent 3.

## 8. Separation of revenue

Hotel OS must distinguish between:

1. Guest payments belonging to a hotel.
2. Revenue earned by Worthkind from selling or maintaining Hotel OS.

Do not combine guest booking revenue with Worthkind subscription, licensing or service revenue.

Do not present hotel gross booking revenue as Worthkind ARR or MRR.

Do not introduce an unapproved platform fee, payment commission or custody arrangement.

Identify any existing accounting models that incorrectly mix these categories and coordinate their correction.

## 9. International property configuration

Ensure properties can use their appropriate:

- Operating currency.
- Timezone.
- Local booking date.
- Display locale.
- Trusted public domain.
- Contact and reservation information.
- Available payment providers.

Verify date behavior around midnight, timezone differences and daylight-saving transitions where relevant.

Do not force a hotel in London or New York to operate using Lagos time.

Keep the existing property-local booking date safeguards.

Avoid adding translation systems or unrelated internationalization features unless already approved.

## 10. Financial reporting

Verify that reporting correctly represents each recorded currency.

Do not sum NGN, USD, GBP and EUR into one meaningless monetary total.

Group reports by currency where necessary.

Preserve historical transaction currencies.

Ensure receipts, ledger records, refunds, reconciliation records and owner reports consistently represent the authoritative currency.

Currency conversion is not required merely to support international hotels.

Do not purchase or integrate an exchange-rate API unless the approved product genuinely requires conversion.

## 11. International payment controls

Support the approved property-specific ability to enable or disable international payment availability.

A hotel without a verified compatible provider must not present a functioning international payment option.

Do not infer guest nationality from IP addresses, payment cards or other unreliable information.

Do not promise automatic settlement in a currency or country unsupported by the configured merchant.

Provide clear readiness states through approved API contracts.

## 12. Commercial onboarding

Ensure the existing Hotel OS architecture can be configured for a legitimate independent international hotel.

Identify all mandatory onboarding information:

- Property identity.
- Actual rooms and availability.
- Approved pricing currency.
- Property timezone.
- Public domain.
- Merchant eligibility.
- Payment provider readiness.
- Authorized hotel staff.
- Applicable hotel policies.

Do not invent hotel details or publish sample inventory as actual rooms.

Do not fabricate regulatory, tax or merchant approval.

Where country-specific requirements are not yet implemented or verified, identify them accurately rather than declaring worldwide compliance.

## 13. Testing

Execute the Worthkind Engineering Test Protocol at every 25% increment.

Verify each initial target currency through its supported lifecycle:

- Property configuration.
- Room price.
- Availability.
- Quotation.
- Reservation.
- Checkout initialization.
- Payment verification.
- Receipt.
- Folio.
- Refund.
- Reporting.

Test incorrect currency, invalid amounts, cross-property access, incompatible merchant, historical currency preservation and concurrent transactions.

Use authorized hosted infrastructure.

Actual provider acceptance must be verified separately with an eligible merchant and authorized transaction.

No mocked payment success may be presented as production acceptance.

## 14. Shared file ownership

Own currency policy, monetary validation, merchant eligibility logic and related domain modules.

Agent 1 owns presentation and frontend changes.

Agent 2 owns shared database migrations and core operational contracts.

Agent 3 owns payment provider adapters and settlement integration.

Coordinate shared changes through Agent 5.

If a shared file requires modification, submit the required change to its responsible owner or agree on exclusive ownership before editing.

Do not independently rewrite the same booking or payment functions another agent is modifying.

## 15. GitHub and handoff

Create an isolated branch named `release/international-completion`.

Commit and push verified implementation.

Supply:

- Starting and final commit SHA.
- Currency support matrix.
- Provider and merchant compatibility matrix.
- Changed files.
- Required schema changes.
- API contract changes.
- Configuration requirements.
- Test evidence.
- Integration instructions.
- Unsupported markets or currencies.
- Outstanding merchant approvals.

Do not merge into main.

## 16. Completion criteria

Hotel OS must accurately price, book, account for and reconcile services in supported property currencies.

Each approved payment method must be compatible with the hotel's actual merchant configuration.

Do not claim global commercial readiness from changing currency symbols alone.

Start immediately. Complete every actionable requirement and distinguish external merchant dependencies from engineering defects.
