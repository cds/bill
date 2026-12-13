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

### Supabase SQL Editor test data

For dedicated multi-tenant test users, repeatable demo records, a guarded global business-data reset, and the PowerSync `tenant_data` stream refresh steps, see [`supabase/scripts/README.md`](./supabase/scripts/README.md). These are manual development/test SQL Editor scripts, not migrations. Create four dedicated Auth accounts first; SQL resolves their UUIDs dynamically from the configured emails, so UUID copy/paste is not needed. Never run the global reset script in production.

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
- A generic static `/offline` client entry resolves the saved local session and tenant, then renders the existing PowerSync-backed core screens without server route lookups.
- The service worker caches `/offline` and its referenced static assets only; it does not cache authenticated dashboard navigation HTML. Failed navigations redirect to `/offline` with the requested path retained. The generic offline client statically includes its supported core screens and PowerSync database client so their JavaScript is loaded with the offline entry instead of waiting for a later lazy-chunk request.
- Service-worker installation does not activate unless the offline entry and discovered static assets are cached successfully. A failed install removes its partial cache.
- Loading progress distinguishes the verified offline-entry cache, priority Next.js route prefetches, and the PowerSync tenant-stream download. Readiness requires the cached entry (including referenced assets), completion of the priority route prefetch queue, and a completed initial tenant sync. This covers the supported screens inside `/offline` and warms dashboard/report route bundles, but it does not claim Team, Logs, Admin, or server-rendered route data is available offline.
- First-time PowerSync sync defaults to Online. An explicit Local-only selection remains saved and pauses remote synchronization.
- Dashboard, BottomNav, and Reports links now allow Next.js route prefetching instead of disabling it.
- Sales, Stock, Party, and Expense report routes now use the existing PowerSync `OfflineReports` UI instead of server-only Supabase reads.
- The `/offline` entry renders the dashboard, item/party lists and details, sales list/details/new-sale form, expenses, and reports from local PowerSync data.
- Offline creation of items, parties, invoices, and expenses uses the existing local queues. The offline entry is excluded from middleware; tenant data remains scoped by the signed-in user's local session and PowerSync stream authorization.
- Admin has a separate Dashboard return button in the header on both desktop and mobile.
- Focused Vitest coverage verifies the default sync mode, server-rendered status label, tenant stream subscription, real download progress, route prefetch coverage, and ready state.

### Online/Offline Screen UI Update — 2026-12-12

- Online and network-connected screens no longer show `"(Offline)"` in Product, Party, or other standard form titles.
- Explicit Local-only mode and disconnected browser state both use the offline-mode UI treatment.
- Dashboard screens receive a subtle grey `offline-mode` frame only in Local-only or network-offline state; Online mode remains standard in color.
- Offline mode also greys Cards, tables, form inputs, Dialog and Sheet surfaces, plus the modal overlay; print styles restore transparent/white report output.
- Screen copy distinguishes synced/local-first behavior from actual sync or network mode, including Items, Parties, Sales, and Reports.
- Tests cover Online mode, Local-only mode, network-offline mode, and the `data-offline-mode` frame state.

### Offline Boundary

- PowerSync preloads synced tenant business data: items, parties, invoices, invoice items, and expenses.
- The generic `/offline` entry can resolve dynamic item, party, and invoice IDs against the local PowerSync database; records outside the synced dataset show a not-found/local-data state.
- Team membership and audit-log screens remain server-backed because their tables are not yet included in the tenant PowerSync stream/schema.
- Offline edits/deletes for items and parties, stock adjustments, and edits/voids of existing invoices are not implemented. Do not queue these against existing APIs until duplicate-safe transactional server operations and conflict recovery are available.
- The tenant stream still syncs all active invoice/expense history. A user-configurable history range and staged history sync are not implemented; they require a matching PowerSync Sync Stream deployment as well as client parameters.
- Offline-created invoices, expenses, items, and parties retain server-side origin metadata and an immutable payload snapshot using stable operation IDs. Pending queues stay private to the signed-in user's device; synced origin labels flow to tenant history. The `/sync` verification view groups pending, synced, and rejected records, offers retry for rejected uploads, and supports creator-local hiding of completed entries. Invoice mismatches or unavailable review data block clearing until receipt review is possible. Apply `supabase/migrations/011_offline_origin_audit.sql` before deploying this application and ensure the `tenant_data` PowerSync stream is redeployed so its `SELECT *` records include the new audit columns.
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

## Performance Issue Backlog — Planned Fixes

This is a static-code audit, not a substitute for browser or production tracing. Measure before and after each item.

### P0 — Fix Before Launch

| Issue | Evidence | Fix plan | Acceptance target |
|---|---|---|---|
| Offline readiness not yet measured on target devices | Readiness now requires the `/offline` entry in the active v5 cache plus the PowerSync tenant stream's initial sync; production localhost smoke verified redirects and the cached shell, but not signed-in tenant data on target devices. | Run cold-launch and direct-route offline tests with a signed-in pilot account on supported browsers; record preparation time and storage use. | Core screens reopen from local data after cold launch, with no private navigation HTML in Cache Storage. |
| Offline entry bundle size not measured | `/offline` statically imports the core local-first screens so all required UI assets can be cached together. | Measure the production route bundle and split heavy report/PDF code only if it preserves verified offline asset coverage. | Common offline screens open without fetching uncached JavaScript; initial install/download remains within the agreed device budget. |
| Party report page retains legacy server implementation | [src/app/(dashboard)/reports/parties/page.tsx](src/app/(dashboard)/reports/parties/page.tsx) still contains server imports and a large unreachable legacy page below the offline wrapper. | Remove all legacy imports, server queries, and unreachable JSX; keep one small PowerSync route wrapper. | TypeScript/ESLint has no unused legacy imports and the route diff contains only the wrapper. |
| Mixed sync/preload timers and intervals | PowerSync provider polling runs every 2 seconds, the pending-sync flow polls every 500 ms, and route-ready UI uses timers. | Replace polling where listener-based status is available; remove duplicated provider/status polling; centralize pending-crud state. | No 500 ms or 2 second polling remains unless a specific testable requirement requires it. |
| No bundle/cache measurements | The app has no bundle report or route-level performance baseline. | Add Next bundle analysis, route chunk size tracking, and Core Web Vitals recording for dashboard/list/detail/report routes. | CI records bundle and route budgets, and a baseline report is stored in the repo or release notes. |

### P1 — High Impact

| Issue | Evidence | Fix plan | Acceptance target |
|---|---|---|---|
| Duplicate dashboard prefetch opt-outs remain | Some dashboard action cards and recent-sales links still use `prefetch={false}` in [src/components/powersync/unified-dashboard.tsx](src/components/powersync/unified-dashboard.tsx). | Remove opt-outs for stable routes and confirm only Admin or high-cost dynamic routes remain opt-out. | All normal dashboard navigation routes prefetch through Next unless explicitly role-dependent. |
| Team and Logs are server-only | Team and Logs are outside `tenant_data` and are not locally cached. | Decide whether to add server-backed local tables/streams for team/log data or keep these as explicit online-only screens with clear UI states. | Offline navigation either shows cached data or a specific offline-unavailable state; no silent failure. |
| Admin routes are server-heavy | Admin pages query Supabase and list users/tenants/logs separately on the server. | Keep Admin online-first, move to paginated server queries, select only required columns, and add loading boundaries. | Admin list pages load in bounded pages and do not perform unbounded `select('*')` reads. |
| Report routes read broad datasets | The offline report component fetches invoice, item, party, and expense data without explicit limits. | Add date-range/default limits, pagination or virtualized report rows, and indexed PowerSync SQLite queries. | Large business datasets render a bounded visible window and do not block the main thread. |
| Sale creation performs duplicate local and remote paths | New sales can use local queued writes or API writes based on sync mode; behavior is split across the form, connector, and status UI. | Centralize create-sale enqueue/send policy and remove duplicate idempotency/session checks. | One code path owns one sale submission, and retries remain safe under network failures. |

### P2 — Resource and UX Improvements

| Issue | Evidence | Fix plan | Acceptance target |
|---|---|---|---|
| Large list rendering | Items, Parties, Sales, Expenses, and Party detail maps render complete query arrays. | Use pagination, cursor loading, or a virtualized list for high-volume records. | At least 500 visible records do not cause a measurable interaction stall. |
| Repeated local data transformations | Dashboard and reports repeatedly filter/reduce the same arrays on every render. | Compute derived data in one memoized or query-level block and avoid recomputation across child rerenders. | React dev tooling shows no avoidable repeated full-array reductions on unrelated state changes. |
| Broad Supabase projections | Several routes/actions use `select('*')` or return full audit/admin records. | Replace broad projections with explicit columns required by UI; hide sensitive fields not needed client-side. | No high-volume list route requires full-row JSON payloads. |
| Supabase/PowerSync initialization duplication | Tenant resolution and offline tenant persistence call browser auth/Supabase independently in layout, shell, and provider. | Centralize tenant/session resolution and pass resolved tenant/auth state through a small context or hook. | One session lookup per dashboard boot; tenant changes invalidate only the tenant database/provider slice. |
| Service Worker cache can become stale | The worker cache name is manually versioned and the generic offline shell is refreshed after successful navigations. | Add cache-size limits and a build-generated asset manifest; keep old static bundles only while an open offline shell may still reference them. | A deployment updates offline assets predictably without serving mismatched shell/chunk versions. |
| Missing performance budgets | No Lighthouse/Core Web Vitals or PowerSync timing instrumentation is currently documented. | Add LCP, INP, CLS, first database init, first sync, route cache hit, and offline navigation metrics. | P75 budgets are recorded for dashboard, list, detail, and report views in CI or analytics. |

### Suggested Fix Order

1. Remove Party legacy server implementation and remaining `prefetch={false}` occurrences.
2. Replace fake route-progress counting with cache/route verification and reduce eager prefetch scope.
3. Remove or centralize polling; add stream/listener tests.
4. Add pagination and explicit Supabase projections for high-volume routes.
5. Separate online-only Team/Logs/Admin behavior from the tenant offline dashboard.
6. Add bundle and Core Web Vitals baselines, then optimize against measured budgets.
7. Add offline entity-edit support if synced sales editing must work without a connection.
