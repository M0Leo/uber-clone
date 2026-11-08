# Ride History and Driver Earnings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give riders a real ride-history experience and give drivers ride history plus earnings, using the existing API where it already exists and adding only the rider history endpoint.

**Architecture:** Add a rider-only `GET /rides` history endpoint to the existing `RidesService` using the shared `driverRideInclude` mapper and pagination contract. On the web, add typed API clients and React Query hooks, then presentational history/earnings components and the `/history`, `/driver/history`, and `/driver/earnings` pages. Reuse the existing driver history and earnings endpoints. Settle cash payments on completion so earnings are meaningful.

**Tech Stack:** NestJS 11, Prisma 7, Zod 4, Jest, Next.js 16, React 19, TanStack Query 5, Tailwind CSS 4, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-08-ride-history-earnings-design.md`

## Global Constraints

- Use TDD for every production behavior change: write the failing test, run it, implement, run it green.
- Do not change pricing, routing, distance, duration, auth, role guards, geolocation, polling, or public URLs.
- Keep one top-level route audience group per layout: `(auth)`, `(rider)`, `(driver)`.
- Keep driver map markers as they are; do not reintroduce car-shaped markers.
- Use the existing `signal`, card, button, and typography conventions.
- Keep API calculations server-side. The web client only sends query filters.
- Prettier must pass for touched TypeScript/TSX files.
- Do not add a new rider bottom nav.
- Leave `docs/superpowers/plans/2026-11-04-rider-booking.md` untouched.

---

## Task 1: Rider history API contract and schema

**Files:**
- Modify: `apps/api/src/rides/dto/ride.schemas.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

- [x] Add `rideHistoryQuerySchema` with:
  - `page` coerce integer min 1 default 1
  - `limit` coerce integer min 1 max 100 default 20
  - `status` optional `RideStatus` enum
  - `from`/`to` optional ISO date-time with offset
  - `sort` optional string matching `^(requestedAt|createdAt|status)(:(asc|desc))?$`
- [x] Export `RideHistoryQuery`.
- [x] Add a test in `describe("getRideHistory")` that mocks `prisma.ride.findMany` and `prisma.ride.count` and expects:
  - `riderId` scoping
  - default terminal statuses `COMPLETED` and `CANCELLED`
  - `requestedAt: "desc"`
  - `skip: 20`, `take: 20` for page 2
  - mapped `data` and `meta: { page: 2, limit: 20, total: 1, totalPages: 1 }`
- [x] Add a test that an explicit `status: "CANCELLED"` replaces the default terminal-status filter.
- [x] Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "getRideHistory"` and confirm RED.
- [x] Implement `RidesService.getRideHistory(userId, query)` with a `Prisma.RideWhereInput`, date range, sort parser, `driverRideInclude`, `Promise.all`, and local `pageMeta` helper.
- [x] Run the targeted test and confirm GREEN.

**Exact interface:**

```ts
async getRideHistory(
  userId: string,
  query: RideHistoryQuery,
): Promise<Paginated<Ride>>
```

**Behavior:**

```ts
const where: Prisma.RideWhereInput = {
  riderId: userId,
  status: query.status ?? { in: ["COMPLETED", "CANCELLED"] },
};

if (query.from || query.to) {
  where.requestedAt = {
    ...(query.from ? { gte: new Date(query.from) } : {}),
    ...(query.to ? { lte: new Date(query.to) } : {}),
  };
}
```

---

## Task 2: Rider history controller route

**Files:**
- Modify: `apps/api/src/rides/rides.controller.ts`
- Modify: `apps/api/test/rides/rides.service.spec.ts` only if a controller-level test is practical

- [x] Import `rideHistoryQuerySchema`, `RideHistoryQuery`, `Paginated`, `Query`, and `PageMeta`/`Paginated`.
- [x] Add `@Get()` above `@Get("active")`:
  - `@Roles("RIDER")`
  - `@Query(new ZodValidationPipe(rideHistoryQuerySchema)) query`
  - return `this.ridesService.getRideHistory(user.id, query)`
- [x] Verify TypeScript accepts the static `@Get()` root route alongside `@Get("active")` and `@Get(":rideId/...")`.
- [x] Run `npm run typecheck -w api`.

---

## Task 3: Cash payments settle on completion

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Add: `apps/api/prisma/migrations/20261108000000_settle_cash_payments/migration.sql`
- Test: `apps/api/test/rides/rides.service.spec.ts`

- [x] Update the existing completion test to expect:
  - `status: "SUCCEEDED"` for a `CASH` ride
  - `processedAt` set to a `Date`
  - `tx.payment.create` receives `status: "SUCCEEDED"` and `processedAt: expect.any(Date)`
- [x] Add a second completion test with `paymentMethod: "STRIPE"` expecting `status: "PENDING"` and `processedAt: null`.
- [x] Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "completeRide"` and confirm RED.
- [x] In `completeRide`, compute `const completedAt = new Date();` and `const cashCollected = existing.paymentMethod === "CASH";`.
- [x] Use `completedAt` for `completedAt` and for `processedAt` when cash is collected.
- [x] Use `status: cashCollected ? "SUCCEEDED" : "PENDING"`.
- [x] Add the migration:

```sql
UPDATE "Payment"
SET "status" = 'SUCCEEDED',
    "processedAt" = COALESCE("processedAt", "createdAt")
WHERE "method" = 'CASH'
  AND "status" = 'PENDING';
```

- [x] Run the targeted tests and confirm GREEN.
- [x] Run `npm run test -w api -- test/rides/rides.service.spec.ts`.

---

## Task 4: Web money, date, and earnings-period formatters

**Files:**
- Modify: `apps/web/lib/format.ts`
- Test: `apps/web/lib/format.test.ts`

- [x] Add failing tests for:
  - `formatMoney("96", "EGP")` -> `"EGP 96.00"`
  - `formatRideDate("2026-11-08T14:05:00.000Z")` -> a stable `en` date/time string (assert with `toContain("Nov")` and `toContain("2026")`)
  - `formatEarningsPeriod("2026-11-08T00:00:00.000Z", "day")`
  - `formatEarningsPeriod(..., "month")`
- [x] Run: `npm run test -w web -- lib/format.test.ts` and confirm RED.
- [x] Implement:
  - `formatMoney(value: string | number, currency: string): string`
  - `formatRideDate(value: string): string`
  - `formatEarningsPeriod(value: string, granularity: "day" | "week" | "month"): string`
- [x] Keep the existing `formatWholeEgp` and `formatUpdatedAgo` behavior unchanged.
- [x] Run the targeted test and confirm GREEN.

**Expected formatting:**

```ts
export function formatMoney(value: string | number, currency: string): string
export function formatRideDate(value: string): string
export function formatEarningsPeriod(
  value: string,
  granularity: "day" | "week" | "month",
): string
```

---

## Task 5: Web types and API clients

**Files:**
- Modify: `apps/web/lib/ride-types.ts`
- Modify: `apps/web/lib/rides-api.ts`
- Modify: `apps/web/lib/driver-types.ts`
- Modify: `apps/web/lib/drivers-api.ts`
- Test: `apps/web/lib/rides-api.test.ts`
- Test: `apps/web/lib/drivers-api.test.ts`

- [x] Fix `PaymentStatus` in `ride-types.ts` to match Prisma:
  `"PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED" | "CANCELLED" | "REFUNDED" | "PARTIALLY_REFUNDED"`.
- [x] Add `RideHistoryQuery`:
  ```ts
  export interface RideHistoryQuery {
    page?: number
    limit?: number
    status?: RideStatus
    from?: string
    to?: string
    sort?: string
  }
  ```
- [x] Add `EarningsGranularity`, `EarningsTotals`, `EarningsPeriod`, `EarningsSummary`, `DriverRidesQuery`, and `EarningsQuery` to `driver-types.ts`.
  - `EarningsQuery.status?: import("./ride-types").PaymentStatus`
- [x] Add failing `rides-api` test expecting:
  ```ts
  ridesApi.history({ page: 2, limit: 10, status: "COMPLETED" }, "token")
  ```
  calls `/rides?page=2&limit=10&status=COMPLETED` with `{ token: "token" }`.
- [x] Add failing `drivers-api` tests expecting:
  - `driversApi.rides({ page: 1, limit: 20, status: "COMPLETED" }, "token")` calls `/drivers/me/rides?page=1&limit=20&status=COMPLETED`
  - `driversApi.earnings({ granularity: "week" }, "token")` calls `/drivers/me/earnings?granularity=week`
- [x] Run both targeted tests and confirm RED.
- [x] Implement URL builders and methods.
- [x] Run both targeted tests and confirm GREEN.

**Expected signatures:**

```ts
history(query: RideHistoryQuery, token: string): Promise<Paginated<Ride>>
rides(query: DriverRidesQuery, token: string): Promise<Paginated<Ride>>
earnings(query: EarningsQuery, token: string): Promise<EarningsSummary>
```

For `Paginated<T>`, reuse the existing type in `driver-types.ts`. For rider
history, import it from `driver-types.ts` or add a local alias; avoid duplicating
the page-meta shape.

---

## Task 6: React Query hooks and cache keys

**Files:**
- Modify: `apps/web/hooks/use-rides.ts`
- Add: `apps/web/hooks/use-driver-history.ts`
- Test: `apps/web/hooks/use-rides.test.tsx`

- [x] Extend `rideKeys` with:
  ```ts
  history: (
    userId: string | null | undefined,
    page: number,
    limit: number,
    status: RideStatus | undefined,
  ) => ["rides", "history", userId, page, limit, status ?? "ALL"] as const
  ```
- [x] Add a failing hook test that mocks `ridesApi.history` and asserts the hook is enabled only with a token/user and returns the mock data.
- [x] Implement `useRideHistory({ page = 1, limit = 20, status })`:
  - query key from `rideKeys.history`
  - `enabled: Boolean(token && userId)`
  - `placeholderData: keepPreviousData`
  - `retry: 2`
- [x] Add `use-driver-history.ts` with:
  ```ts
  export const driverHistoryKeys = {
    rides: (userId, page, limit, status) => [...],
    earnings: (userId, granularity, status) => [...],
  }
  export function useDriverRides(query)
  export function useDriverEarnings(query)
  ```
- [x] Invalidate driver queries after completion: in `useCompleteRide.onSuccess`, also invalidate `["driver"]` (or `driverKeys.all`).
- [x] Run the targeted hook tests and confirm GREEN.

---

## Task 7: Shared history UI components

**Files:**
- Add: `apps/web/components/rides/ride-status-badge.tsx`
- Add: `apps/web/components/rides/ride-history-row.tsx`
- Add: `apps/web/components/rides/pagination-controls.tsx`
- Test: `apps/web/components/rides/ride-history-row.test.tsx`
- Test: `apps/web/components/rides/pagination-controls.test.tsx`

- [x] Write failing tests for a rider row:
  - renders `Completed`, pickup/dropoff, `EGP 96.00`, driver name
  - renders `Cancelled` without a fare amount
- [x] Write failing tests for a driver row:
  - renders rider name, `EGP 120.00` fare, `EGP 96.00` earnings, `Paid`
  - renders an em dash when no payment exists
- [x] Write failing pagination tests:
  - shows `Page 1 of 2`
  - disables Previous on page 1
  - calls `onNext` when Next is clicked
- [x] Run the targeted tests and confirm RED.
- [x] Implement the components with `role` prop `"RIDER" | "DRIVER"`.
- [x] Use `formatMoney`, `formatRideDate`, and the existing `Card`/`Button` primitives.
- [x] Run the targeted tests and confirm GREEN.

**Row interface:**

```ts
export function RideHistoryRow({
  ride,
  role,
  compact = false,
}: {
  ride: Ride
  role: "RIDER" | "DRIVER"
  compact?: boolean
})
```

**Status badge mapping:**

- `COMPLETED`: signal
- `CANCELLED`: destructive/muted
- `REQUESTED`, `ACCEPTED`, `IN_PROGRESS`: amber/muted
- `PAID` is the payment status label for `SUCCEEDED`; show `Pending` for
  `PENDING`.

---

## Task 8: Rider home, profile entry point, and history page

**Files:**
- Modify: `apps/web/app/(rider)/page.tsx`
- Modify: `apps/web/app/(rider)/profile/page.tsx`
- Add: `apps/web/app/(rider)/history/page.tsx`
- Test: `apps/web/components/rides/ride-history-row.test.tsx` covers rows
- Optional: add a page test if the page extracts presentational state

- [x] Replace the hardcoded Recent rides placeholder in the home with:
  - `useRideHistory({ page: 1, limit: 3 })`
  - loading skeleton
  - retryable error
  - empty state
  - three `RideHistoryRow` rows with `compact`
  - a `View all` link to `/history`
- [x] Replace the profile "Trip history" placeholder with a real card that links
  to `/history` and explains completed/cancelled trips live there.
- [x] Build `/history`:
  - header "Ride history"
  - filters All / Completed / Cancelled
  - page state reset to 1 on filter change
  - `useRideHistory({ page, limit: 10, status })`
  - list of `RideHistoryRow role="RIDER"`
  - `PaginationControls`
  - empty and error states
- [x] Run `npm run typecheck -w web` and `npm run test -w web`.

---

## Task 9: Driver history page

**Files:**
- Add: `apps/web/app/(driver)/driver/history/page.tsx`
- Test: shared row components cover rendering; add a page test only if needed

- [x] Build the page with:
  - header "Ride history" and a link to Earnings
  - filters All / Completed / Cancelled
  - `useDriverRides({ page, limit: 10, status })`
  - list of `RideHistoryRow role="DRIVER"`
  - `PaginationControls`
  - empty and error states
- [x] Run `npm run typecheck -w web` and `npm run test -w web`.

---

## Task 10: Driver earnings page and summary component

**Files:**
- Add: `apps/web/components/driver/earnings-summary.tsx`
- Add: `apps/web/app/(driver)/driver/earnings/page.tsx`
- Test: `apps/web/components/driver/earnings-summary.test.tsx`

- [x] Write failing tests for `EarningsSummary`:
  - renders net, gross, commission, and rides
  - renders a period row with `formatEarningsPeriod`
  - renders "No earnings yet" when totals are zero and series is empty
- [x] Run the targeted test and confirm RED.
- [x] Implement `EarningsSummary` as a presentational component with:
  - a prominent net card
  - gross/commission/rides detail
  - grouping toggle passed in via props
  - horizontal bars for the latest periods
- [x] Build `/driver/earnings`:
  - `useDriverEarnings({ granularity })`
  - Daily / Weekly / Monthly toggle
  - loading, error, and empty states
  - note that cash settles on completion and card payment is coming soon
  - link to `/driver/history`
- [x] Run the targeted test and confirm GREEN.

---

## Task 11: Navigation and page links

**Files:**
- Modify: `apps/web/components/app/app-header.tsx`
- Modify: `apps/web/components/driver/driver-bottom-nav.tsx`
- Modify: `apps/web/lib/navigation.ts` only if the new routes need special matching
- Test: `apps/web/components/app/app-header.test.tsx`

- [x] Add `History` to rider navigation: `{ href: "/history", label: "History" }`.
- [x] Add `Earnings` and `History` to driver navigation:
  ```ts
  { href: "/driver/earnings", label: "Earnings" },
  { href: "/driver/history", label: "History" },
  ```
- [x] Add the same items to `DriverBottomNav` with `Wallet`/`Banknote` and
  `History` icons.
- [x] Update tests to assert the new links and active states.
- [x] Ensure the rider `/` active rule does not mark `/history` active.
- [x] Run the targeted test and confirm GREEN.

---

## Task 12: Documentation and OpenAPI

**Files:**
- Modify: `docs/API.md`
- Modify: `docs/openapi.yml`
- Modify: `docs/superpowers/specs/2026-11-04-driver-web-experience-design.md`

- [x] Update the implemented/planned summary and endpoint tables:
  - `GET /rides` is implemented for `RIDER`.
  - D7/D8 remain the driver contracts.
- [x] Replace the R4 section with the rider-only contract:
  - query parameters
  - default terminal statuses
  - `Paginated<Ride>` response
- [x] Update R8:
  - cash payment `SUCCEEDED` + `processedAt`
  - Stripe payment `PENDING`
- [x] Update D8 notes to mention cash settlement.
- [x] Update OpenAPI `/rides`:
  - change `get` from planned to implemented
  - `x-required-role: RIDER`
  - description: rider history, terminal by default
  - parameters: `status`, `From`, `To`, `Page`, `Limit`, `sort`
- [x] Update OpenAPI completion description and any `PENDING` example that now
  refers to cash.
- [x] Update the driver web experience design note that says completion creates a
  `PENDING` payment.
- [x] Run a YAML sanity check if available (`npx yaml-lint docs/openapi.yml` or
  equivalent) and `npx prettier --check docs/openapi.yml docs/API.md` if the
  repo formats markdown/YAML.

---

## Task 13: Full verification

- [x] `npm run test -w api`
- [x] `npm run typecheck -w api`
- [x] `npm run build -w api`
- [x] `npm run test -w web`
- [x] `npm run typecheck -w web`
- [x] `npm run build -w web`
- [x] `npx prettier --check` on touched TS/TSX files
- [x] Confirm the only remaining lint issues are the pre-existing
  `use-geolocation.ts` and `ride-map.test.tsx` warnings.
- [x] Review `git diff --stat` and ensure no car-marker, pricing, routing, auth,
  or unrelated files were changed.

## Manual smoke test

- [ ] Rider with no history sees the empty recent-rides state and the profile
  history link.
- [ ] Rider completes a cash ride, sees it in Recent rides and `/history`.
- [ ] Rider filters to Cancelled and sees cancelled trips without a fare.
- [ ] Driver completes a cash ride, sees it in `/driver/history` with net
  earnings, and sees the totals in `/driver/earnings`.
- [ ] Driver switches Daily/Weekly/Monthly grouping without errors.
- [ ] Desktop and mobile navigation reach both driver pages.
- [ ] A Stripe ride remains `PENDING` and does not appear in default earnings.
