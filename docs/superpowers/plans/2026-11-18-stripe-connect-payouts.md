# Stripe Connect Payouts And Card Entry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let drivers onboard to Stripe Connect and actually receive card-payment earnings, and make rider card entry discoverable and usable.

**Architecture:** Store a Stripe Express account reference on `Driver`; expose driver-only onboarding and status endpoints; use Stripe destination charges so ready drivers are paid automatically on successful `PaymentIntent`s; process `account.updated` webhooks idempotently. On the web, add payout setup to the driver earnings/profile surfaces, keep rider card selection enabled at booking, and keep post-ride card entry through Stripe Payment Element as the source of card data. No card numbers ever touch the app.

**Tech Stack:** NestJS, Prisma/Postgres, Stripe SDK/Connect, existing outbox/BullMQ jobs, React Query, Stripe.js, Vitest/Jest.

**Spec:** User correction on 2026-11-18: "I don't see where the user should add their card data to pay or receive." The previous payments plan deliberately deferred Connect; this plan supersedes that decision.

## Global Constraints

- Stripe remains the source of truth for payment and account status; the app never marks success from the client.
- All webhooks must verify signatures against the raw body and be idempotent via `StripeEvent`.
- Never store raw card data, full bank details, or Stripe secrets in the app; store only Stripe IDs and display metadata.
- Only onboarded drivers with `chargesEnabled && payoutsEnabled` receive destination transfers; others fall back to the existing no-payout behavior.
- Commission is computed in app currency minor units with integer math and must match `Payment.commission`.
- Keep the existing per-ride `Payment` attempt model, failed-attempt history, state machine, outbox, receipts, and notifications unchanged.
- Rider card selection must be explicit at booking, but card data is entered only in Stripe-hosted UI after the ride is completed and an actionable payment exists.

## Review Focus

- Driver with incomplete onboarding completes a card ride → earnings recorded, no transfer attempted.
- `account.updated` arrives twice or out of order → idempotent status, no duplicate rows or state regression.
- Webhook signature invalid → rejected before any state change.
- `PaymentIntent` creation with a ready driver → destination account and application fee present; retry uses the same idempotency key.
- Driver navigates away from Stripe onboarding and returns → status reflects actual Stripe account state, not a local optimistic flag.

---

### Task 1: Schema and migration for connected accounts

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261119000000_add_stripe_connect/migration.sql`
- Test: `apps/api/test/payments/stripe-connect.service.spec.ts` (first test only)

**Interfaces:**
- Produces on `Driver`: `stripeAccountId: String? @unique`, `chargesEnabled: Boolean @default(false)`, `payoutsEnabled: Boolean @default(false)`, `detailsSubmitted: Boolean @default(false)`.
- Produces on `Payment`: `stripeTransferId: String?`.

- [ ] **Step 1: Write failing test that introspects the expected schema fields**

- [ ] **Step 2: Run focused test and verify it fails**

- [ ] **Step 3: Add fields and migration; do not backfill invented values**

- [ ] **Step 4: Run focused test and verify it passes**

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma && git commit -m "feat(payments): add stripe connect account fields"
```

### Task 2: Stripe Connect service

**Files:**
- Create: `apps/api/src/payments/stripe-connect.service.ts`
- Modify: `apps/api/src/payments/payments.module.ts`
- Modify: `apps/api/src/payments/payments.config.ts` or create if absent
- Test: `apps/api/test/payments/stripe-connect.service.spec.ts`

**Interfaces:**
- Consumes: `Stripe` client and `PrismaService`.
- Produces:
  - `ensureAccount(driverId: string, email: string): Promise<{ accountId: string }>`
  - `createOnboardingLink(driverId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>`
  - `getStatus(driverId: string): Promise<{ onboarded: boolean; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean }>`
  - `syncAccount(accountId: string, status: StripeConnectStatus): Promise<void>`

- [ ] **Step 1: Write failing tests**
  - Reuses an existing account ID without creating a second Stripe account.
  - Creates an Express account and stores the ID when none exists.
  - Onboarding link uses the correct account and URLs.
  - Status is derived from stored flags and Stripe's live account when available.
  - `syncAccount` updates only the matching driver and is idempotent.

- [ ] **Step 2: Run focused Jest tests and verify they fail**

- [ ] **Step 3: Implement service with injected Stripe client and config values**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments apps/api/test/payments && git commit -m "feat(payments): add stripe connect service"
```

### Task 3: Driver payout endpoints

**Files:**
- Modify: `apps/api/src/payments/payments.controller.ts`
- Test: `apps/api/test/payments/payments.controller.spec.ts`

**Interfaces:**
- Produces:
  - `POST /payments/payouts/account` (`DRIVER`) → `{ url: string }`
  - `GET /payments/payouts/status` (`DRIVER`) → `StripeConnectStatus`

- [ ] **Step 1: Write failing controller tests for auth roles and delegation**

- [ ] **Step 2: Run focused tests and verify they fail**

- [ ] **Step 3: Implement endpoints**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments/payments.controller.ts apps/api/test/payments/payments.controller.spec.ts && git commit -m "feat(api): add driver payout endpoints"
```

### Task 4: Destination charges on successful rides

**Files:**
- Modify: `apps/api/src/payments/payments.service.ts`
- Modify: `apps/api/src/payments/stripe.provider.ts`
- Test: `apps/api/test/payments/payments.service.spec.ts`

**Interfaces:**
- Consumes: driver connect status from `StripeConnectService`.
- Produces: `stripe.paymentIntents.create` with `transfer_data.destination` and `application_fee_amount` only for ready drivers; still returns the same `CreatePaymentResponse`.

- [ ] **Step 1: Write failing tests**
  - Ready driver → destination account and integer application fee from `Payment.commission`.
  - Not-ready driver → no destination/fee fields.
  - Existing intent reuse does not create duplicate Stripe calls.

- [ ] **Step 2: Run focused tests and verify they fail**

- [ ] **Step 3: Implement amount conversion and conditional parameters**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments apps/api/test/payments/payments.service.spec.ts && git commit -m "feat(payments): route card earnings to connected drivers"
```

### Task 5: Connect webhook handling

**Files:**
- Modify: `apps/api/src/payments/stripe-webhook.service.ts`
- Test: `apps/api/test/payments/stripe-webhook.service.spec.ts`

**Interfaces:**
- Consumes: `account.updated` events.
- Produces: idempotent `StripeConnectService.syncAccount` call recorded in `StripeEvent`.

- [ ] **Step 1: Write failing tests for valid event, duplicate event, and unknown account**

- [ ] **Step 2: Run focused tests and verify they fail**

- [ ] **Step 3: Implement event switch addition**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments/stripe-webhook.service.ts apps/api/test/payments/stripe-webhook.service.spec.ts && git commit -m "feat(payments): handle stripe connect webhooks"
```

### Task 6: Rider card entry and driver payout UI

**Files:**
- Modify: `apps/web/app/(rider)/rides/new/page.tsx`
- Modify: `apps/web/app/(rider)/profile/page.tsx`
- Modify: `apps/web/app/(driver)/driver/earnings/page.tsx`
- Modify: `apps/web/app/(driver)/driver/profile/page.tsx`
- Create: `apps/web/components/driver/payout-setup-card.tsx`
- Create: `apps/web/hooks/use-payouts.ts`
- Modify: `apps/web/lib/payments-api.ts`
- Modify: `apps/web/lib/payment-types.ts`
- Modify tests for each touched component/hook

**Interfaces:**
- Consumes: payout endpoints and `usePendingPayment`.
- Produces: rider booking card option enabled with "Card details are entered securely after the ride"; driver payout card with status and "Set up payouts" action.

- [ ] **Step 1: Write failing UI tests**
  - Booking screen allows selecting Card and explains when card data is entered.
  - Rider profile links to outstanding payment and explains card entry happens in Stripe's form.
  - Payout card shows onboarding link when not ready and verified status when ready.
  - Completion receipt shows payout status without claiming unsupported payouts.

- [ ] **Step 2: Run focused web tests and verify they fail**

- [ ] **Step 3: Implement hooks, API client, and UI**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/web && git commit -m "feat(web): add payout setup and card entry guidance"
```

### Task 7: Configuration, migrations, and docs

**Files:**
- Modify: `apps/api/.env.example`
- Modify: `docs/API.md`
- Modify: `docs/openapi.yml`
- Modify: `docs/superpowers/plans/2026-11-18-stripe-payments.md` (mark payouts no longer deferred)

- [ ] **Step 1: Run full API/web tests, typechecks, and web build**

- [ ] **Step 2: Apply migrations to configured dev databases and document env vars**
  - `STRIPE_CONNECT_REFRESH_URL`
  - `STRIPE_CONNECT_RETURN_URL`

- [ ] **Step 3: Update docs and commit**

```bash
git add apps/api/.env.example docs && git commit -m "docs: document stripe connect payouts"
```
