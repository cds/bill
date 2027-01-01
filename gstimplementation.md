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

---

## Completed Implementation Reference

> **Status:** Implemented, deployed to Supabase (`husnjkbrqfsfojqhduvr`), pushed to `origin/main`, and live on Vercel (`https://eatera.vercel.app`).
> **Commits:** `4a26d46` (GST implementation & migration 012), `c254d7e` (menu & navigation surfacing).
> **Note on remaining manual step:** Deploy the updated `powersync/sync-streams.yaml` in **PowerSync Dashboard → Sync Streams** so clients receive `tenant_gst_profiles` and the new columns via sync.

### 1. Canonical GST Calculation & Validation

- **[src/lib/gst.ts](src/lib/gst.ts)** — single TypeScript source of truth shared across UI, API routes, and tests:
  - Official Indian GST state/UT codes (`INDIAN_STATES`, `01`–`38` excluding deprecated `25`).
  - `normalizeGstin`, `normalizeStateCode`, `getStateName`, `isValidStateCode`, `getStateCodeFromGstin`.
  - `computeGstinCheckDigit`, `validateGstin`, `isValidGstin` — regex format + official mod-36 checksum validation + optional state-code prefix match check.
  - `formatStructuredAddress` — consistent display formatting with fallback to freeform `address`.
  - Exact BigInt decimal arithmetic (`round2`, `calculateGstLine`, `calculateGstInvoice`) using **round half away from zero** to match Postgres `NUMERIC(12,2)` (eliminates IEEE-754 drift such as `1.005 → 1.00`).
  - Line formula (tax-exclusive, discount before tax, per-line 2dp rounding):
    - `base_amount = ROUND(quantity * rate, 2)`
    - `discount_amount = ROUND(base_amount * discount_percent / 100, 2)`
    - `taxable_value = base_amount - discount_amount`
    - **Intrastate** (`seller_state_code = place_of_supply_state_code`): `cgst_rate = sgst_rate = ROUND(tax_percent / 2, 2)`, `cgst_amount = ROUND(taxable_value * cgst_rate / 100, 2)`, `sgst_amount = ROUND(taxable_value * sgst_rate / 100, 2)`, `igst_amount = 0`, `tax_amount = cgst_amount + sgst_amount`.
    - **Interstate** (`seller_state_code ≠ place_of_supply_state_code`): `cgst_amount = sgst_amount = 0`, `igst_rate = tax_percent`, `igst_amount = ROUND(taxable_value * igst_rate / 100, 2)`, `tax_amount = igst_amount`.
    - `line_total = taxable_value + tax_amount`; header totals are sums of line values so component sums always reconcile with invoice totals.
  - `summarizeByHsn` — aggregates lines by `(hsn_code, tax_percent)` for the invoice HSN/SAC summary table.
  - `validateGstDetailsPayload` and `validatePartyGstInput` — API boundary validators returning actionable error messages.
  - Calculation version constant: `GST_CALCULATION_VERSION = 'gst_v1'`.
- **[src/lib/supabase/types.ts](src/lib/supabase/types.ts)** — added `TenantGstProfile` and GST fields on `Party`, `Invoice`, and `InvoiceItem`.

### 2. Database Schema, RPCs & Security (Supabase)

- **Local migration file:** [supabase/migrations/012_gst_invoicing.sql](supabase/migrations/012_gst_invoicing.sql)
- **pgTAP test suite:** [supabase/tests/012_gst_invoicing.test.sql](supabase/tests/012_gst_invoicing.test.sql)
- **Applied live on project `bill` (`husnjkbrqfsfojqhduvr`, Postgres 17.12):**
  - `20261231131647` — `gst_schema_and_profiles`
  - `20261231131756` — `gst_invoice_rpcs`
- **Objects added/updated:**
  - SQL helpers: `public.gst_state_name(TEXT)`, `public.is_valid_gstin(TEXT)`, `public.format_gst_address(...)`.
  - Table `public.tenant_gst_profiles` — one row per tenant (`tenant_id UNIQUE`, `id UUID PRIMARY KEY` for PowerSync/audit compatibility), `profile_version` auto-incremented on substantive updates via `public.prepare_tenant_gst_profile()`, audited by `public.log_audit_event()`. RLS: `super_admin` ALL; tenant members `SELECT`; `tenant_admin` `INSERT`/`UPDATE`; no `DELETE`.
  - `public.parties` extended with `gstin`, `gst_registration_type` (`'registered' | 'unregistered'`), `address_line1`, `address_line2`, `city`, `state_code`, `state_name`, `pincode`, `country`, plus constraints and `tr_validate_party_gst_fields` trigger.
  - `public.invoices` extended with `document_type` (`'legacy' | 'non_gst' | 'gst_tax_invoice'`, defaulting existing rows to `'legacy'`), `tax_calculation_version`, immutable `seller_*`, `buyer_*`, `place_of_supply_*`, `supply_type`, `taxable_amount`, `cgst_amount`, `sgst_amount`, `igst_amount`, snapshot consistency `CHECK`, and `idx_invoices_tenant_doc_date` index.
  - `public.invoice_items` extended with `hsn_code`, `taxable_value`, `cgst_rate`, `cgst_amount`, `sgst_rate`, `sgst_amount`, `igst_rate`, `igst_amount` (retaining `tax_percent` and `tax_amount`).
  - Replaced `public.create_invoice` and `public.edit_invoice` (old signatures dropped to avoid overloads; trailing `p_gst_details JSONB DEFAULT NULL` keeps legacy callers working):
    - Legacy/null `p_gst_details` preserves original behavior without fabricating GST fields.
    - `gst_tax_invoice` requires valid place of supply, registered seller profile (or validated caller-captured `seller_snapshot` for offline invoices), and valid optional buyer GSTIN.
    - `invoice_creation_operations.request_payload` includes all GST inputs and line `hsn_code` so idempotency rejects altered GST payloads with `55000` (409).
    - `edit_invoice` rejects converting legacy/non-GST invoices into GST invoices and preserves the original seller snapshot when recalculating an existing GST invoice.
  - **Security hardening:** Revoked `EXECUTE` from `PUBLIC, anon` on `create_invoice` and `edit_invoice`, and from `PUBLIC, anon, authenticated` on trigger function `prepare_tenant_gst_profile()`.
  - **PowerSync logical replication:** Added `public.tenant_gst_profiles` to the explicit `powersync` publication (`ALTER PUBLICATION powersync ADD TABLE public.tenant_gst_profiles`, total 14 published tables).

### 3. API Routes

| Route | File | Behavior |
|-------|------|----------|
| `GET/PUT /api/gst-profile` | [src/app/api/gst-profile/route.ts](src/app/api/gst-profile/route.ts) | `GET` for tenant members; `PUT` restricted to `tenant_admin` / `super_admin` with GSTIN checksum & state validation. |
| `POST /api/invoices` | [src/app/api/invoices/route.ts](src/app/api/invoices/route.ts) | Validates optional `gst_details` at boundary and passes `p_gst_details` to `create_invoice` RPC when provided. |
| `PATCH /api/invoices/[id]` | [src/app/api/invoices/[id]/route.ts](src/app/api/invoices/[id]/route.ts) | Validates optional `gst_details` and passes `p_gst_details` to `edit_invoice` RPC. |
| `POST /api/offline/invoices` | [src/app/api/offline/invoices/route.ts](src/app/api/offline/invoices/route.ts) | Forwards offline payload (including captured `gst_details` snapshot) through `POST /api/invoices` and records `offline_payload_snapshot`. |
| `POST /api/parties`, `PATCH /api/parties/[id]`, `POST /api/offline/parties` | `src/app/api/parties/**`, `src/app/api/offline/parties/route.ts` | Validates structured address and GSTIN fields; offline idempotency check compares `gstin`, `gst_registration_type`, and `state_code`. |

### 4. Offline Queue & PowerSync Sync

- **[powersync/sync-streams.yaml](powersync/sync-streams.yaml)** — added tenant-scoped `SELECT tenant_gst_profiles.*` query (existing `SELECT table.*` queries for `parties`, `invoices`, `invoice_items` automatically include the new columns once deployed).
- **[src/lib/powersync/schema.ts](src/lib/powersync/schema.ts)** — added `tenant_gst_profiles` synced table and GST columns on `parties`, `offline_parties`, `invoices`, `invoice_items`, `offline_invoices`, `offline_invoice_receipts`.
- **[src/lib/powersync/invoice-writes.ts](src/lib/powersync/invoice-writes.ts)** — persists `document_type`, `gst_details`, and `tax_summary` in both `offline_invoices` and `offline_invoice_receipts`; handles older queued rows with `null` GST metadata safely.
- **[src/lib/powersync/party-writes.ts](src/lib/powersync/party-writes.ts)** — persists structured address and GST fields in `offline_parties` and local `parties`.
- **[src/lib/powersync/connector.ts](src/lib/powersync/connector.ts)** — uploads captured `gst_details` for offline invoices and GST fields for offline parties.

### 5. UI Surfaces & Navigation

- **Seller GST Settings (`/settings/gst`):** [src/app/(dashboard)/settings/gst/page.tsx](src/app/(dashboard)/settings/gst/page.tsx) and [src/components/settings/gst-profile-form.tsx](src/components/settings/gst-profile-form.tsx) — registration toggle, legal/trade name, GSTIN (live format + checksum validation), registered address/state, `profile_version` badge, read-only for workers.
- **Navigation links (`c254d7e`):**
  - Desktop top bar ([src/components/layout/app-header.tsx](src/components/layout/app-header.tsx)): **Settings** dropdown containing **GST Settings** (`/settings/gst`), **Team** (`/team`), and **Logs** (`/logs`) for both `tenant_admin` and `super_admin`.
  - Mobile More / avatar menu ([src/components/layout/mobile-more-menu.tsx](src/components/layout/mobile-more-menu.tsx)): **GST Settings**, **Team**, and **Logs** for both `tenant_admin` and `super_admin`.
  - Sales page header ([src/components/sales/offline-sales.tsx](src/components/sales/offline-sales.tsx)): **GST Settings** button next to **Add Sale** when online.
  - Dashboard home ([src/components/powersync/unified-dashboard.tsx](src/components/powersync/unified-dashboard.tsx)): setup prompt banner linking to `/settings/gst` while no registered GST profile is synced locally.
  - New Sale form ([src/components/sales/invoice-form.tsx](src/components/sales/invoice-form.tsx)): inline **Set up GST** link when seller GST profile is missing.
- **Party forms & details:** [party-form.tsx](src/components/parties/party-form.tsx), [offline-party-form.tsx](src/components/parties/offline-party-form.tsx), [party-search.tsx](src/components/parties/party-search.tsx), [offline-parties.tsx](src/components/parties/offline-parties.tsx), [offline-party-detail.tsx](src/components/parties/offline-party-detail.tsx).
- **Invoice editor:** [item-selector.tsx](src/components/sales/item-selector.tsx) (passes `hsn_code`), [line-item-row.tsx](src/components/sales/line-item-row.tsx) (HSN/SAC input, `0/5/12/18/28%` slab presets + custom input, live taxable/CGST/SGST/IGST preview), [invoice-form.tsx](src/components/sales/invoice-form.tsx) (document type toggle, Place of Supply defaulting from customer state and required before saving, seller/buyer snapshot capture, provisional offline estimate notice).
- **Invoice read, print, list, sync & reports:**
  - [offline-invoice-detail.tsx](src/components/sales/offline-invoice-detail.tsx) — renders **TAX INVOICE** (seller/buyer GSTIN, place of supply, HSN/SAC column, taxable value, CGST+SGST or IGST rates/amounts, HSN summary table, scope disclaimer), provisional offline GST estimates, honest **Legacy / Non-GST** badges for historic invoices, and GST mismatch checks.
  - [offline-sales.tsx](src/components/sales/offline-sales.tsx) — `GST`, `Non-GST`, and `Legacy` badges in sales history.
  - [offline-sync-hub.tsx](src/components/powersync/offline-sync-hub.tsx) — mismatch checks for `document_type`, `place_of_supply_state_code`, and `hsn_code`.
  - [offline-reports.tsx](src/components/reports/offline-reports.tsx) — Sales Analysis Report displays GST Taxable Value, CGST, SGST, and IGST KPI totals and document-type badges.

### 6. Tests & Verification Completed

- **Unit, API & UI tests (Vitest):**
  - [src/__tests__/lib/gst.test.ts](src/__tests__/lib/gst.test.ts) — 10 tests (GSTIN checksum, state mismatch, decimal-safe rounding, intrastate/interstate math, odd-paise reconciliation, HSN summary, payload validators).
  - [src/__tests__/api/gst-profile.test.ts](src/__tests__/api/gst-profile.test.ts) — 5 tests (auth, role gating, checksum/state validation, upsert).
  - [src/__tests__/api/invoices.test.ts](src/__tests__/api/invoices.test.ts) — 2 new GST tests (missing POS rejection, validated `p_gst_details` forwarding).
  - [src/__tests__/offline-detail-views.test.tsx](src/__tests__/offline-detail-views.test.tsx) — GST tax invoice rendering test + updated legacy/`Print / PDF` assertions.
  - [src/__tests__/powersync-invoices.test.ts](src/__tests__/powersync-invoices.test.ts) — updated for `document_type`, `gst_details`, `tax_summary` columns.
  - [src/__tests__/offline-sales.test.tsx](src/__tests__/offline-sales.test.tsx) — verified after menu updates.
- **Typecheck & Build:** `npx tsc --noEmit`, ESLint on all new/modified files (0 errors/warnings in our diff; 2 pre-existing `<a>` link lint errors remain in `offline-party-detail.tsx`), and `npm run build` (33 routes compiled) all passed.
- **Live Supabase smoke test (`husnjkbrqfsfojqhduvr`):** Verified inside a rolled-back transaction (`temp_tenant_left = 0`): missing POS rejected (`22023`), intrastate discount-before-tax math (`106.20`, CGST `8.10`, SGST `8.10`), idempotency conflict on altered POS (`55000`), interstate rounding (`10.05 * 18% = 1.81`), `profile_version` bump (`1 → 2`), and offline `seller_snapshot` preservation. Confirmed all 56 existing invoices remained `document_type = 'legacy'` with `cgst_amount IS NULL`.
- **Live Vercel production deployments:**
  - `4a26d46` → `dpl_D5z2V8gog1roJYU2amuSzTj1ChkY` (`READY`, 0 runtime errors, `/api/health` 200, `/settings/gst` & `/api/gst-profile` redirect unauthenticated users to `/login`).
  - `c254d7e` → `dpl_3ez4YLXVfq1pfcyLmv2FNmYNfERZ` (`READY` at `https://eatera.vercel.app`).

### 7. Known Gaps & Follow-Up Checklist

- [ ] **Deploy `powersync/sync-streams.yaml`** in **PowerSync Dashboard → Sync Streams** (no PowerSync deployment MCP/CLI is available in the dev environment).
- [ ] **Configure seller GST profile** at `/settings/gst` for each GST-registered tenant before creating GST tax invoices.
- [ ] **Obtain tax-professional compliance review** of final printed invoices before representing them as legally compliant.
- [ ] **Unrelated pre-existing note:** Migration `010` (`reject_negative_stock` trigger) was observed absent on the live DB during inspection; migration `011` offline columns are present. Revisit `010` separately if oversell DB enforcement is needed.
- [ ] **Deferred features (out of scope for initial release):** e-invoicing/IRN, QR codes, e-way bills, HSN/SAC rate catalog, tax-inclusive pricing, exemptions/nil-rated/non-GST supplies, reverse charge, exports/SEZ, composition scheme, UTGST, and cess.
