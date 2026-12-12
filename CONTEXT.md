# Bill App — Project Context

> **Last Updated**: 2026-11-07
> **Current Version**: V1 (Core Billing & Inventory) — In Progress
> **Conversation ID**: `96716635-c92e-4241-acce-3de0ac6f8da3`

---

## What This App Is

**Bill** is an SME business accounting, billing, and inventory mobile-first web app for **Eatera Foods** — a snack/food distributor based in Gujarat. Similar to Vyapar/MyBillBook.

### Core Workflows (Full Scope)
1. **Sale & Invoicing** — Invoice creation with sequential numbering, Cash/Credit, party selection, line items, payment tracking
2. **Inventory Management** — Item catalog with stock tracking, adjustments
3. **Expense Tracking** — Categorized expenses (Diesel, Salary, Rent, etc.)
4. **Dashboard & Metrics** — Receivables, Payables, Stock Value, Low Stock alerts
5. **Reports & PDF Export** — Sale Reports, Stock Reports, Party Statements, PDF generation

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16.3.4 (App Router, Turbopack) |
| Language | TypeScript |
| UI Components | shadcn/ui (Tailwind CSS v4) + Lucide Icons |
| Database | Supabase (PostgreSQL) |
| Auth (V4) | Supabase Auth |
| PDF (V3) | @react-pdf/renderer |
| Toasts | sonner |
| Hosting (V4) | Vercel |

> **Note**: Bootstrap was deliberately dropped — it conflicts with shadcn/ui's Tailwind CSS. See implementation plan for rationale.

### Key Next.js 16 / React 19 Rules
- `params` and `searchParams` in pages/routes are **Promises** — must `await` them
- `cookies()` and `headers()` from `next/headers` are **async**
- Server Components are default; add `'use client'` only for interactivity
- Use `@supabase/ssr` (not deprecated `@supabase/auth-helpers-nextjs`)
- Use `getUser()` not `getSession()` for auth validation on server

---

## Phased Roadmap

| Version | Scope | Status |
|---------|-------|--------|
| **V1**: Core Billing & Inventory | Item Catalog, Party Management, Add Sale, Invoice saving, Stock deduction | ✅ **Code complete & verified** |
| **V2**: Stock Adjustments & Expenses | Stock In/Out modal, Expense logging, Dashboard metrics, Monthly chart | ✅ **Code complete** |
| **V3**: Reporting & PDF Engine | Sale Report, Stock Detail Report, Party Statement, PDF generation | ✅ **Code complete** |
| **V4**: Auth & Business | Supabase Auth, `businesses` mapping | ✅ **Code complete** |
| **V5**: Multi-Tenant & Soft Delete | `tenants`, `tenant_members`, Super Admin vs Client Admin RBAC, Global Audit Logs | ✅ **Code complete** |

---

### Phase 5 Multi-Tenant & RBAC Analysis (Reference)

The application utilizes a strict, Postgres-enforced Role-Based Access Control (RBAC) architecture.

**1. Database Schema & Triggers:**
- **Users Table** (`public.users`): Stores the global `system_role` (`super_admin` or `user`).
- **Tenants & Members** (`public.tenants`, `public.tenant_members`): Maps users to specific businesses with a `tenant_role` (`tenant_admin`, `distributor`, `worker`).
- **Soft Deletes**: Deletions on core business tables update `deleted_at` instead of hard deleting. A `BEFORE UPDATE` Postgres trigger ensures *only* `tenant_admin` (or `super_admin`) can modify the `deleted_at` column.
- **Audit Logging**: The `005_audit_logs.sql` trigger automatically logs every `INSERT`, `UPDATE`, and `SOFT_DELETE` into an immutable `audit_logs` ledger.
- **Auto-Provisioning**: The `handle_new_user` Postgres trigger ensures that upon sign-up, users are automatically placed into `public.users`, assigned a default `tenant`, and made a `tenant_admin`.

**2. Application Access Levels (What they see):**
- **Super Admin (`system_role = 'super_admin'`)**:
  - **Data Level (RLS)**: Bypasses all Row Level Security. Can read/write every row across all tenants globally. Can view soft-deleted rows and global audit logs.
  - **Application UI**: Has exclusive access to `/admin/tenants` (Global Tenant Management) and `/admin/logs` (Global Audit Ledger). 
  - **Dashboard Usage**: Because the `006` migration backfilled Super Admins with their own default tenant, they also have a valid `tenant_id`. When a Super Admin visits the normal dashboard (`/`, `/sales`), the Next.js Middleware resolves their personal tenant, allowing them to use the app identically to a standard user.
- **Tenant Admin (`tenant_role = 'tenant_admin'`)**:
  - **Data Level (RLS)**: Strictly isolated to rows where `tenant_id` matches their own. Cannot see rows where `deleted_at IS NOT NULL`.
  - **Application UI**: Has exclusive access to `/team` (invite users, assign roles) and `/logs` (scoped view of their own business's audit trail). Can perform Soft Deletes.
- **Tenant Worker / Distributor**:
  - **Data Level (RLS)**: Same row isolation as Tenant Admin. 
  - **Application UI**: Has access to core business flows (`/sales`, `/items`) but is entirely blocked from `/team`, `/logs`, and `/admin`. The Soft Delete trigger blocks them from deleting records.

*All TypeScript errors, Next.js Middleware routing boundaries, and base-ui prop incompatibilities have been resolved. The app compiles cleanly.*

---

## Project Structure

```
bill/
├── .env.local.example          # Supabase credentials template
├── next.config.ts
├── package.json
├── components.json             # shadcn/ui config
├── supabase/
│   ├── migrations/001_initial_schema.sql
│   └── seed.sql
└── src/
    ├── app/
    │   ├── layout.tsx          # Root layout (header + bottom nav + toaster)
    │   ├── page.tsx            # Dashboard
    │   ├── globals.css         # Tailwind v4 + shadcn theme (green primary, PDF Print styles)
    │   ├── items/              # Item catalog pages
    │   ├── parties/            # Party management pages
    │   ├── sales/              # Invoice pages (list, new, detail)
    │   ├── expenses/           # Expense tracking pages
    │   ├── reports/            # Reports (sales, expenses, stock, parties)
    │   └── api/                # REST route handlers
    │       ├── items/
    │       ├── parties/
    │       ├── expenses/
    │       └── invoices/
    ├── components/
    │   ├── ui/                 # 20+ shadcn/ui components
    │   ├── layout/             # AppHeader, BottomNav
    │   ├── items/              # ItemCard, ItemForm, ItemsPageClient, StockAdjustmentModal
    │   ├── parties/            # PartyForm, PartySearch
    │   ├── sales/              # InvoiceForm, LineItemRow, ItemSelector, InvoiceActions
    │   ├── expenses/           # ExpenseForm
    │   ├── reports/            # DateRangeFilter, PartySelector, PartyStatementActions
    │   └── shared/             # PageHeader, EmptyState, Currency, StatCard, PrintButton
    └── lib/
        ├── supabase/           # client.ts, server.ts, types.ts
        └── utils.ts            # cn, formatCurrency, formatDate, tempId
```

---

## Setup Instructions (for new sessions)

1. **Supabase**: Create project → run `001_initial_schema.sql` → run `seed.sql`
2. **Env**: Copy `.env.local.example` → `.env.local`, fill in Supabase URL + anon key
3. **Dev**: `npm run dev` (uses Turbopack)
4. **Build**: `npm run build` (needs network for Google Fonts)

---

## Testing & Coverage Reference

### Commands

```bash
npm run test            # Vitest watch mode
npm run test:run        # Single full-suite run
npm run test:coverage   # Single full-suite run with V8 coverage
```

Tests live under `src/__tests__/` and use Vitest with `vite-tsconfig-paths`.
`src/__tests__/setup.ts` initializes test environment variables and resets mocks;
`src/__tests__/__mocks__/supabase.ts` contains reusable Supabase mock utilities.
API route tests call handlers directly with `NextRequest` and mocked Supabase
clients, so they do not exercise a live Supabase instance or full middleware
request pipeline.

### Current verified baseline

As of 2026-11-07, `npm run test:coverage` passes **137 tests across 9 test files**.
All **12 instrumented source files** have 100% statement, branch, function, and
line coverage (360/360 statements, 234/234 branches, 39/39 functions, 346/346
lines).

| Test file | Main coverage |
|-----------|---------------|
| `src/__tests__/middleware.test.ts` | Authentication routing, system/tenant roles, forwarded tenant headers, matcher exclusions, cookie refresh and missing-role fallback |
| `src/__tests__/actions/admin-actions.test.ts` | Super-admin authorization, tenant/member CRUD, database error mapping, cache revalidation and cookie callbacks |
| `src/__tests__/actions/soft-delete.test.ts` | Table allowlist, soft-delete update/path mapping, cookie callbacks and database/RLS error propagation |
| `src/__tests__/api/health.test.ts` | Health endpoint responses |
| `src/__tests__/api/expenses.test.ts` | Expense list/create validation, tenant requirement, database errors and unexpected failures |
| `src/__tests__/api/invoices.test.ts` | Invoice list/create, totals/defaults, stock and party updates, rollback and error fallbacks |
| `src/__tests__/api/invoices-id.test.ts` | Invoice retrieval/deletion, stock/balance reversion and missing/error cases |
| `src/__tests__/api/items.test.ts` | Item CRUD, opening-stock adjustments, stock adjustment success/failure paths |
| `src/__tests__/api/parties.test.ts` | Party list/filter/create/update/delete and linked-invoice/error paths |

Authorization for `softDeleteRecord` is enforced by database RLS; the action
does not independently inspect a user's tenant role. Its tests therefore verify
that successful updates are revalidated and that database RLS errors are
returned, rather than treating a mocked role label as authorization.

New edge cases added while closing uncovered coverage included Supabase/client
and request parsing failures, invoice/item/party records disappearing between
queries, database update failures, cookie getter callbacks, tenant-header
forwarding, and generic error-message fallbacks. Keep these cases aligned with
the route/action behavior when those implementations change.

---

## Future Roadmap: Advanced Auth & RBAC
1. **Granular Permissions (Custom Roles)**: Instead of rigid enums, allow Tenant Admins to create custom roles (e.g., "Cashier") with specific boolean toggles (Can create invoice, Can delete items, Can view reports).
2. **User Invite Email Flow**: Transition from UUID-based assignment to a magic link email invitation flow, allowing new workers to seamlessly join a tenant.
3. **Manager Approvals**: Enforce rule-based workflows (e.g., Worker needs a manager's PIN/Approval to issue a discount over 10% or delete a critical invoice).
4. **Tenant MFA Enforcement**: Allow Tenant Admins to mandate that all workers enable Two-Factor Authentication (2FA) via Supabase.
5. **Super Admin Impersonation Mode**: Allow Super Admins to instantly "Login As" a specific tenant to debug issues and see exactly what the user sees.
6. **API Key Management**: Allow tenants to generate scoped API keys for external POS or E-commerce integrations.
---

## Offline Preload and Performance Update — 2026-12-12

### Implemented

- The dashboard layout now owns a persistent PowerSync tenant-stream preload shell, so route navigation keeps one shared offline database context.
- A loading/progress bar appears below the application header while the `tenant_data` stream and dashboard route bundles are being prepared.
- The bar reports real PowerSync download progress, route preload progress, offline/local-only states, an error state, and an "Offline screens ready" completion state.
- First-time PowerSync sync defaults to Online. An explicit Local-only selection remains saved and pauses remote synchronization.
- Dashboard, BottomNav, and Reports links now allow Next.js route prefetching instead of disabling it.
- Sales, Stock, Party, and Expense report routes now use the existing PowerSync `OfflineReports` UI instead of server-only Supabase reads.
- Core list/detail/create flows for Items, Parties, Sales, Invoices, and Expenses continue to use PowerSync-backed local components.
- Admin has a separate Dashboard return button in the header on both desktop and mobile.
- Focused Vitest coverage verifies the default sync mode, server-rendered status label, tenant stream subscription, real download progress, route prefetch coverage, and ready state.

### Offline Boundary

- PowerSync preloads synced tenant business data: items, parties, invoices, invoice items, and expenses.
- Dynamic IDs that have not been opened before still require an online route lookup or need their own entity-level preload; once a route/data component has been loaded, PowerSync can keep its associated entity local.
- Team membership and audit-log screens remain server-backed because their tables are not yet included in the tenant PowerSync stream/schema.
- Edit-sale offline support remains limited to the existing local-first/new-sale behavior. Editing an already-synced invoice is intentionally online-only until an offline edit mutation is implemented.
- Admin management routes are online control-plane screens and should not be represented as local tenant business data.

### Optimization Methods

1. **Route prefetching**: Preload static/high-frequency routes from the persistent dashboard shell, and retain normal Next.js Link prefetching for hover/touch navigation.
2. **PowerSync stream subscriptions**: Keep the tenant stream subscribed once at layout level instead of creating duplicate subscriptions in every page.
3. **Incremental stream priorities**: Split frequently used data (dashboard, current sales, catalog) from lower-priority history/report data so first paint completes faster.
4. **Indexed SQLite queries**: Keep tenant, date, and invoice indexes aligned with the most frequent `WHERE` and `ORDER BY` clauses.
5. **React Query result limits**: Paginate or virtualize large Items, Parties, Sales, Expenses, and Logs lists instead of loading every record into memory.
6. **Server Component boundaries**: Keep layout/header data server-side while moving tenant-data views to focused client components to reduce server round trips.
7. **Dynamic imports**: Lazy-load report charts, print/PDF tools, dialogs, and rarely used editors with `next/dynamic`.
8. **Asset optimization**: Use local/self-hosted fonts, Next `<Image>` for future images, and cache hashed `_next/static` assets through the existing Service Worker.
9. **Database/API tuning**: Add Supabase indexes for tenant_id plus date/status/deleted_at, use select projections instead of `select('*')`, and add route/database response caching where freshness permits.
10. **Mutation batching**: Batch low-risk local writes and sync status updates, and avoid re-running queries unnecessarily after successful uploads.
11. **Bundle analysis**: Run `npx @next/bundle-analyzer` and split large sales/report dependencies, then track route chunk sizes in CI.
12. **Performance budgets**: Track LCP, INP, CLS, first local database init time, first PowerSync sync time, and route chunk cache hit rate in a small in-app or analytics dashboard.

### Verification Commands

- `npm run test:run`
- `npx vitest run src/__tests__/dashboard-screen-preloader.test.tsx src/__tests__/offline-sync-status.test.tsx`
- `npx tsc --noEmit`
- `npm run build`
