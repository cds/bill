# Supabase SQL Editor test-data scripts

These are manual, **development/test project** scripts for the multi-tenant Bill app. They are not migrations and do not run automatically during deployment.

## What each script does

| Script | Purpose | Safe to run when |
|---|---|---|
| [`reset_all_business_data.sql`](./reset_all_business_data.sql) | Deletes business records and business-record audit history from **every tenant**, while preserving Auth users, `public.users`, tenants, tenant memberships, and invoice-number sequences. | Only when you intentionally want a global clean slate and have reviewed its row counts. |
| [`setup_demo_test_users.sql`](./setup_demo_test_users.sql) | Links four existing Auth accounts to the demo tenant and assigns super-admin, tenant-admin, worker, and distributor roles. | After creating four dedicated test accounts in Supabase Auth. |
| [`seed_demo_tenant.sql`](./seed_demo_tenant.sql) | Adds repeatable demo catalog, customers/supplier, opening stock, 12 sales, and 18 expenses to the tenant-admin test account's tenant. | After setup, on a non-production project. It only touches rows identified by its fixture UUIDs and `DEMO FIXTURE` marker. |

## Do I need to copy user UUIDs into SQL?

No. Create the four accounts first in **Supabase Dashboard → Authentication → Users** (or use your normal approved Auth invite flow). In each script, replace the example email strings with those accounts' emails. The script looks up each `auth.users.id` dynamically by email; it does not create Auth users, set passwords, or require UUIDs to be copied into SQL.

Use fresh, dedicated test accounts. The signup trigger creates a personal tenant and `tenant_admin` membership for every account. Setup reuses the configured tenant-admin account's one tenant as the demo tenant and requires its business data to be empty or previously created by this fixture. It also requires the proposed super-admin account's separate tenant to be empty. For the worker and distributor, it removes their signup-created membership only if that membership is their only membership and their other tenant has no business rows; the empty tenant itself is left untouched. If these safety checks fail, setup stops for manual review.

## Recommended run order

1. **Refresh the PowerSync stream when offline-origin columns change.**
   - Apply `supabase/migrations/011_offline_origin_audit.sql` in the Supabase SQL Editor (unless it is already applied).
   - Deploy `powersync/sync-streams.yaml` in the PowerSync Dashboard under **Sync Streams**.
   - Wait for deployment/validation to complete before testing synced offline-origin columns.
2. Create four dedicated Auth users and confirm they can sign in.
3. Edit the four email constants near the top of `setup_demo_test_users.sql`, then run it. Review its final membership table. Setup requires dedicated accounts and an empty demo tenant; it refuses to promote a super-admin account whose separate tenant contains business records.
4. Edit the tenant-admin email in `seed_demo_tenant.sql`, then run it. Review its final demo record counts.
5. Sign into the app as the tenant admin and verify Dashboard, Sales, Expenses, Items, Parties, and Reports.
6. For actual offline-to-online testing, sync the demo tenant online first, then use a browser/device: disconnect, create a supported offline record, reconnect, and verify pending/synced status and receipt details in `/sync`. SQL Editor cannot create that device-local pending queue.
7. Use the global reset only when you explicitly want to delete business data across **all** tenants. Run the preflight counts first, then change the confirmation string inside the reset script from `NOT CONFIRMED` to `DELETE ALL TENANT BUSINESS DATA`. Do not run this against production.

## Reset behavior and cautions

The reset removes rows from `items`, `parties`, `invoices`, `invoice_items`, `stock_adjustments`, and `expenses`, along with audit rows for those business tables and `invoice_creation_operations`. It preserves `auth.users`, `public.users`, `tenants`, `tenant_members`, other audit rows (such as tenant-member administration), and invoice-number sequences. All tenants are affected, not just the demo tenant.

The reset does not erase browser PowerSync databases or pending offline writes. A device may later upload locally queued records, so inspect/clear the test devices before a clean-reset test. The seed also does not create pending offline entries; those must be created through the app.

The seed is repeatable for its own fixture rows: it uses deterministic, tenant-specific IDs/operation IDs and marker text, removes its prior generated invoices/expenses and reverses their stock/credit effects before rebuilding them. It is not a cleanup script for records manually created during app testing.

**Never execute these scripts on production.** The reset is intentionally global and destructive. Keep credentials and service-role keys out of SQL scripts.
