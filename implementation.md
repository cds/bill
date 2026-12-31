# GST Invoice Implementation Plan

## Purpose and current gap

Add India GST support to invoices without changing the existing invoice workflow until the required product and compliance decisions are confirmed.

The current system has `items.hsn_code` and generic `invoice_items.tax_percent` / `tax_amount`, but it does not persist seller or buyer GSTINs, place of supply, or the CGST/SGST/IGST split. The existing tax fields are not sufficient to reliably render a GST tax invoice or reconstruct its tax calculation later.

This is an implementation handoff, not a compliance opinion. Confirm the scope with a qualified tax professional before representing generated invoices as legally compliant.

## Current architecture to preserve

- Online invoice creation submits through `src/app/api/invoices/route.ts` to the transactional `create_invoice` RPC in `supabase/migrations/009_atomic_invoice_creation.sql`. This database boundary is authoritative for persisted totals and stock changes.
- Offline invoice creation is persisted locally and later uploaded through `src/app/api/offline/invoices/route.ts` into the same server creation flow. GST inputs must survive the offline queue, retries, and upload without client/server calculation drift.
- PowerSync tables and tenant-scoped streams are defined in `src/lib/powersync/schema.ts` and `powersync/sync-streams.yaml`.
- The current invoice editor is `src/components/sales/invoice-form.tsx`; party details are maintained in `src/components/parties/party-form.tsx`.
- Invoice print/detail and offline detail surfaces must be identified and updated as part of implementation. Existing invoices must remain readable and must not be silently recalculated using new tax rules.
- Active app records are tenant-scoped. Do not design new GST data around the legacy business-centric schema.

## Proposed design principles

1. Treat the server/database transaction as the source of truth for GST computation and persisted invoice totals. UI calculations are previews only.
2. Save an immutable invoice-time snapshot of all tax identity and calculation inputs needed to reproduce the issued invoice. Later edits to tenant, party, item, or tax configuration must not rewrite prior invoices.
3. Keep the existing `tax_percent` and `tax_amount` behavior compatible for legacy invoices and any non-GST workflows until the product scope explicitly replaces it.
4. Model tax components explicitly rather than infer them during rendering. Store values at invoice-line level and invoice totals at header level, with documented rounding.
5. Make the same canonical tax calculation available to online and offline user experiences. Offline calculations can be provisional; the server must validate/recalculate at upload and return a clear outcome if required data is absent or invalid.
6. Preserve tenant isolation, idempotent offline retries, soft-delete behavior, and existing stock/payment accounting.

## Proposed data model (subject to answers below)

### Tenant GST profile

Add tenant-level seller profile fields, likely in a dedicated GST/business-profile table rather than embedding a growing set of compliance fields in `tenants`:

- Legal/trade name and registered business address, including state code.
- GST registration status/type and GSTIN where registered.
- Optional invoice-series/registration-specific settings only if the confirmed requirements need them.
- Any profile effective date/version necessary to make the seller identity snapshot auditable.

Do not assume every tenant is GST-registered. Define explicit behavior for unregistered sellers and incomplete profiles.

### Party/customer profile

Extend party data with structured address fields (at minimum state and country) and GST registration details (GSTIN and registration type/status as appropriate). Retain freeform address for display compatibility. Validate GSTIN format and checksum on the server if GSTIN capture is in scope, while distinguishing validation from authoritative registration lookup.

### Invoice header snapshot

Persist a GST document snapshot on each invoice, captured by the authoritative creation transaction. Depending on the confirmed scope, this includes:

- Document classification (GST tax invoice, bill of supply, or existing/non-GST invoice).
- Seller legal identity, GSTIN, registered address, and state code.
- Recipient identity/address, GSTIN and registration status where applicable.
- Place-of-supply state/code and the basis used to determine it.
- Reverse-charge indicator and other required invoice-level tax treatment indicators.
- Taxable value, CGST, SGST/UTGST, IGST, cess, and any rounding adjustment totals.
- Stable tax calculation version and, if used, tax-rate source/configuration identifier.

These are proposed snapshot concepts; confirm which fields are required before finalizing schema.

### Invoice line snapshot

Persist the invoiced HSN/SAC and description, taxable value, applied rate, and calculated component amounts (CGST/SGST/UTGST/IGST/cess as in scope). Retain the current line `tax_percent` / `tax_amount` during migration for backwards compatibility or explicitly define their GST meaning and safe migration only after checking existing records.

## Tax calculation and validation behavior

Before implementation, decide the product rules for:

- Whether rates are entered manually or selected from a centrally maintained, effective-dated HSN/SAC rate catalog.
- Whether price is tax-exclusive or tax-inclusive, and how line discounts affect taxable value.
- Whether intrastate/interstate classification is determined from seller state and place of supply, and how place of supply is captured/derived.
- How component amounts are rounded (per line or at invoice total), currency precision, and reconciliation of component sums to invoice total.
- Special cases required for launch, such as exempt/nil-rated/non-GST supplies, exports, SEZ, reverse charge, composition taxpayers, UTGST, and cess.

The server-side transaction should validate inputs, determine the applicable component type(s), calculate line and invoice totals, persist snapshots, and reject inconsistent or unsupported combinations. Keep error responses actionable and ensure a rejected offline upload remains recoverable rather than being marked successful.

## Implementation sequence for the next phase

1. **Confirm scope and acceptance criteria**
   - Resolve the questions at the end of this document.
   - Translate the confirmed scope into required field lists, validation rules, tax scenarios, and printed invoice content.
   - Get compliance review for the chosen document types and invoice fields.
2. **Finalize schema and migration**
   - Add tenant seller profile and party GST/address fields.
   - Add invoice and invoice-line tax snapshot fields (or appropriately normalized related tables).
   - Add constraints/indexes and tenant RLS policies.
   - Keep old rows valid; do not fabricate historical GST identity, place of supply, or split values.
   - Define an explicit legacy/null state and prevent old invoices from being rendered as fully GST-compliant.
3. **Implement one authoritative calculation path**
   - Update `create_invoice` (and any invoice edit RPC) to validate the confirmed tax contract, calculate components, and persist amounts atomically.
   - Update operation-id request snapshots so idempotency compares all GST-relevant inputs.
   - Ensure payment, balance, stock, and discount totals continue to use the final server-calculated invoice total.
4. **Update API contracts and types**
   - Extend online and offline request/response types and the handwritten types in `src/lib/supabase/types.ts`.
   - Validate inputs at API boundaries and return field-level/actionable errors for unsupported tax cases.
   - Preserve compatibility for older clients or queued payloads as required by the release strategy.
5. **Update offline and sync path**
   - Extend the local invoice queue schema and serialized invoice payload with the required tax inputs/snapshots.
   - Update PowerSync synchronized table definitions and tenant streams for persisted GST fields.
   - Define a migration/version strategy for already queued offline invoices and older app clients.
   - On upload, server calculation remains authoritative; surface server-adjusted totals and rejection reasons in sync status/detail.
6. **Update tenant and party setup plus invoice editor**
   - Add seller GST profile setup and structured party address/GST details.
   - Add invoice UI for only the tax inputs required by the agreed rules.
   - Show a clear tax preview and indicate provisional/offline estimates when applicable.
   - Prevent submission when required seller, buyer, or place-of-supply data is missing.
7. **Update invoice read, print, and export surfaces**
   - Render the appropriate document identity and seller/recipient details, HSN/SAC, taxable values, component rates/amounts, and totals.
   - Keep historic invoices stable and display a clear non-GST/legacy state where no GST snapshot exists.
   - Verify all print, PDF, detail, list, and offline detail routes that show invoice amounts.
8. **Test, rollout, and document**
   - Add migration/RLS and RPC tests; online and offline API tests; client calculation-preview tests; and print/detail rendering tests.
   - Cover intrastate/interstate, registered/unregistered buyer, rounding, discounts, retries/idempotency, invalid payloads, and legacy invoice behavior as applicable.
   - Roll out schema before clients that write the new fields; coordinate PowerSync schema/stream deployment and offline-client compatibility.
   - Document setup, tax rules supported, limitations, and operational handling of rejected offline invoices.

## Acceptance criteria

- GST-bearing invoices have enough immutable data to render their issued tax breakdown without consulting mutable party/item/profile records.
- Server-calculated component totals, invoice totals, payment amount, and balance are internally consistent under the agreed rounding rules.
- Online creation and offline upload produce the same result from the same canonical inputs; retrying an operation does not create duplicates or accept changed payload data under the same operation ID.
- A user cannot create a GST document with missing or contradictory required tax identity/place-of-supply data.
- Existing invoices and older offline queue entries remain readable and follow the explicitly selected legacy behavior.
- Tenant isolation/RLS applies to all new configuration and invoice data.
- The final document output meets the approved scope; no unimplemented e-invoice/e-way-bill functionality is implied.

## Product and compliance decisions

### Confirmed for the initial release

- **Scope:** GST tax breakup on invoices only. Exclude e-invoicing/IRN, QR code, and e-way bills.
- **Seller profile:** One GSTIN and registered address per tenant.
- **Tax rates:** User-selected/entered rates; no app-maintained HSN/SAC rate catalog.
- **Pricing:** Tax-exclusive rates; GST is added to the taxable amount.
- **Place of supply:** Selected on each invoice, defaulting from the customer's saved address.
- **Customer GSTIN:** Optional for unregistered consumers. Validate GSTIN format and checksum only; no external lookup service at launch.
- **Place-of-supply fallback:** Require an explicit state selection before saving if the customer has no saved state/address.
- **Tax treatments:** Support standard taxable supplies only. Defer exemptions, nil-rated/non-GST supplies, reverse charge, exports/SEZ, composition scheme, UTGST, and cess.
- **Rounding and discounts:** Round each GST component per line to two decimal places; apply line discounts before calculating GST.
- **Existing invoices:** Leave historic invoices unchanged and label them legacy/non-GST; do not infer missing GST details.
- **Offline profile changes:** Preserve the seller/customer/tax snapshot captured at offline creation and validate it on upload; do not silently substitute the latest profile.

All initial-release product decisions listed above have been confirmed. Obtain tax-professional review of the final document and calculations before representing them as legally compliant.
