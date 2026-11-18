# Stripe Payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add backend-owned Stripe PaymentIntent payments, webhook-driven status, a transactional outbox, and BullMQ post-payment jobs to the existing NestJS + Prisma + Next.js Uber clone.

**Architecture:** Payments get a dedicated NestJS module. The API creates one `Payment` row per attempt, creates/reuses a Stripe PaymentIntent, returns only the client secret to Next.js, and treats signed webhooks as the only source of truth. Successful/failed transitions write outbox rows in the same DB transaction; a dispatcher publishes them to BullMQ, where idempotent workers create earnings, receipts, and notifications.

**Tech Stack:** NestJS 11, Prisma 7, PostgreSQL, Stripe Node SDK, Stripe.js + React Stripe.js, BullMQ, ioredis, Zod, Jest, Vitest, Next.js 16.

**Spec:** Requirements supplied in conversation on 2026-11-18: PaymentIntents, one Payment per ride and per attempt, client secret to Next.js, Payment Element confirmation, signed idempotent webhooks, statuses PENDING/PROCESSING/SUCCEEDED/FAILED/CANCELLED/REFUNDED, BullMQ post-payment jobs, transactional outbox, no Stripe Connect/payouts in this original phase. Stripe Connect payouts were subsequently implemented in `docs/superpowers/plans/2026-11-18-stripe-connect-payouts.md`.

## Global Constraints

- Keep all Stripe API calls and payment state transitions in the backend.
- Never trust frontend success responses; only verified webhooks may mark a payment SUCCEEDED/FAILED/CANCELLED/REFUNDED.
- Keep payment history: never overwrite or delete previous failed attempts.
- Stripe Connect, driver payouts, and destination charges were originally deferred here; they are now implemented by the follow-up Stripe Connect payouts plan.
- Keep the design extensible for future Connect by storing amounts/commission/net separately.
- Preserve existing CASH ride completion behavior.
- Do not commit generated files such as `apps/web/next-env.d.ts` or `.next/`.
- Follow existing module/DTO/Zod/Jest/Vitest conventions; add no unnecessary abstraction or dependency.

## Review Focus

- Invalid or replayed webhook signatures must never change payment state — covered by Task 3 webhook verification and idempotency tests.
- A late `payment_intent.processing` event after SUCCEEDED must not downgrade a payment — covered by Task 3 transition guard tests.
- Redis/BullMQ downtime must not lose post-payment work — covered by Task 4 dispatcher retry tests.
- Retrying a failed payment must create a new attempt, not mutate the failed record — covered by Task 2 retry tests.
- Frontend confirmation success alone must never mark a ride paid — covered by Task 5 UI tests asserting status comes from the API/payment query.

---

## File Structure

**Create**
- `apps/api/src/payments/payments.module.ts`
- `apps/api/src/payments/payments.controller.ts`
- `apps/api/src/payments/payments.service.ts`
- `apps/api/src/payments/payments.types.ts`
- `apps/api/src/payments/dto/payment.schemas.ts`
- `apps/api/src/payments/stripe.provider.ts`
- `apps/api/src/payments/stripe-webhook.service.ts`
- `apps/api/src/payments/payment-state.ts`
- `apps/api/src/payments/outbox-dispatcher.service.ts`
- `apps/api/src/payments/payment-jobs.processor.ts`
- `apps/api/prisma/migrations/20261118000000_add_stripe_payments/migration.sql`
- `apps/api/test/payments/payments.service.spec.ts`
- `apps/api/test/payments/stripe-webhook.service.spec.ts`
- `apps/api/test/payments/outbox-dispatcher.service.spec.ts`
- `apps/api/test/payments/payment-jobs.processor.spec.ts`
- `apps/web/lib/payments-api.ts`
- `apps/web/lib/payment-types.ts`
- `apps/web/hooks/use-payments.ts`
- `apps/web/components/app/pending-payment-card.tsx`
- `apps/web/components/app/pending-payment-card.test.tsx`

**Modify**
- `apps/api/prisma/schema.prisma`
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts`
- `apps/api/src/drivers/drivers.types.ts`
- `apps/api/src/drivers/driver.mapper.ts`
- `packages/shared/src/realtime.ts`
- `apps/api/src/realtime/realtime.gateway.ts`
- `apps/web/hooks/use-realtime.ts`
- `apps/web/lib/ride-types.ts`
- `apps/web/lib/rides-api.ts` (only if shared response helpers change)
- `apps/web/app/(rider)/page.tsx`
- `apps/api/package.json`, `apps/web/package.json`
- `docs/API.md`, `docs/openapi.yml`

---

### Task 1: Schema, dependencies, and module wiring

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261118000000_add_stripe_payments/migration.sql`
- Modify: `apps/api/package.json`, `apps/web/package.json`
- Create: `apps/api/src/payments/payments.module.ts`
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/main.ts`
- Modify: `apps/api/src/drivers/drivers.types.ts`, `apps/api/src/drivers/driver.mapper.ts`

**Interfaces:**
- Consumes: existing `Payment`, `PaymentStatus`, `PaymentMethod`, `Ride`, `User`, `Driver` models.
- Produces: `Payment.attempt: number`; `OutboxEvent`, `StripeEvent`, `DriverEarning`, `PaymentReceipt`, `Notification` models; `PaymentsModule` registered in `AppModule`; raw body enabled for webhook verification.

- [ ] **Step 1: Update Prisma schema**

  In `apps/api/prisma/schema.prisma`:
  - Remove `@@unique([rideId])` from `Payment`.
  - Add `attempt Int @default(1)` and `@@unique([rideId, attempt])` to `Payment`.
  - Keep `stripePaymentIntentId String? @unique`.
  - Add enum `OutboxEventStatus { PENDING PROCESSING PUBLISHED FAILED }`.
  - Add enum `NotificationType { PAYMENT_SUCCEEDED PAYMENT_FAILED }`.
  - Add `notifications Notification[]` to `User`.
  - Add `earnings DriverEarning[]` to `Driver`.
  - Add models:
    - `StripeEvent { id String @id, type String, createdAt DateTime @default(now()) }`
    - `OutboxEvent { id String @id @default(uuid()) @db.Uuid, eventKey String @unique, type String, payload Json, status OutboxEventStatus @default(PENDING), attempts Int @default(0), availableAt DateTime @default(now()), lastError String?, publishedAt DateTime?, createdAt DateTime @default(now()), updatedAt DateTime @updatedAt, @@index([status, availableAt]) }`
    - `DriverEarning { id String @id @default(uuid()) @db.Uuid, driverId String @db.Uuid, paymentId String @unique @db.Uuid, rideId String @unique @db.Uuid, grossAmount Decimal @db.Decimal(10,2), commission Decimal @db.Decimal(10,2), netAmount Decimal @db.Decimal(10,2), currency String, createdAt DateTime @default(now()), driver Driver @relation(...), payment Payment @relation(...) }`
    - `PaymentReceipt { id String @id @default(uuid()) @db.Uuid, paymentId String @unique @db.Uuid, rideId String @db.Uuid, riderId String @db.Uuid, amount Decimal @db.Decimal(10,2), currency String, payload Json, issuedAt DateTime @default(now()), payment Payment @relation(...), ride Ride @relation(...), rider User @relation(...) }`
    - `Notification { id String @id @default(uuid()) @db.Uuid, eventKey String @unique, userId String @db.Uuid, type NotificationType, title String, body String, readAt DateTime?, createdAt DateTime @default(now()), user User @relation(...) }`
  - Add the reverse relations to `Payment`, `Ride`, and `User` as required by Prisma.

- [ ] **Step 2: Write the migration SQL**

  Create the migration to drop the old `Payment.ride_id` unique constraint, add `attempt`, add the new enums/tables/indexes, and backfill existing rows with `attempt = 1`. Use existing migration naming and PostgreSQL identifier style as reference.

- [ ] **Step 3: Add dependencies**

  Run:
  ```bash
  npm install stripe bullmq --workspace api
  npm install @stripe/stripe-js @stripe/react-stripe-js --workspace web
  npx prisma generate --schema apps/api/prisma/schema.prisma
  ```

- [ ] **Step 4: Wire the Payments module and raw webhook body**

  Create `PaymentsModule` importing `PrismaModule`, registering the Stripe provider, controller, services, dispatcher, and worker as providers. Import it in `AppModule`. Change `NestFactory.create(AppModule)` to `NestFactory.create(AppModule, { rawBody: true })` in `apps/api/src/main.ts`.

- [ ] **Step 5: Expose `attempt` in mapped payment types**

  Add `attempt: number` to the API `Payment` interface in `apps/api/src/drivers/drivers.types.ts`, return it from `mapPayment()` in `apps/api/src/drivers/driver.mapper.ts`, and add it to the web `RidePayment` interface in `apps/web/lib/ride-types.ts`.

- [ ] **Step 6: Verify schema and baseline**

  Run:
  ```bash
  npx prisma validate --schema apps/api/prisma/schema.prisma
  npm run typecheck
  npm test
  ```
  Expected: all pass. Then commit:
  ```bash
  git add apps/api/prisma apps/api/package.json apps/web/package.json package-lock.json apps/api/src apps/web/lib/ride-types.ts
  git commit -m "feat(payments): add stripe schema and module wiring"
  ```

---

### Task 2: PaymentIntent creation, client secret, and retry attempts

**Files:**
- Create: `apps/api/src/payments/stripe.provider.ts`, `apps/api/src/payments/payments.types.ts`, `apps/api/src/payments/dto/payment.schemas.ts`, `apps/api/src/payments/payments.service.ts`, `apps/api/src/payments/payments.controller.ts`
- Test: `apps/api/test/payments/payments.service.spec.ts`

**Interfaces:**
- Consumes: `PrismaService`, `Stripe` from `STRIPE_CLIENT`, `ConfigService`, `mapPayment`, `mapRide`, `driverRideInclude`.
- Produces:
  - `POST /payments` body `{ rideId: string }` → `CreatePaymentResponse { paymentId, rideId, attempt, amount, currency, status, clientSecret, publishableKey }`.
  - `GET /payments/:id` → `{ payment: Payment }`.
  - `GET /payments/pending` → `{ payment: Payment | null, ride: Ride | null }`.
  - `PaymentsService.createIntent(userId: string, rideId: string): Promise<CreatePaymentResponse>`.
  - `PaymentsService.getPayment(userId: string, paymentId: string): Promise<Payment>`.
  - `PaymentsService.getPendingPayment(userId: string): Promise<{ payment: Payment | null; ride: Ride | null }>`.

- [ ] **Step 1: Write failing tests for intent creation**

  In `apps/api/test/payments/payments.service.spec.ts`, mock Prisma and Stripe. Write tests asserting:
  - A completed STRIPE ride with one PENDING attempt with no intent creates a PaymentIntent with amount `finalFare * 100` in minor units and metadata `{ paymentId, rideId, attempt }`, then returns `clientSecret` and the publishable key.
  - The attempt row is updated with `stripePaymentIntentId` and status PENDING; no new Payment row is created.
  - A PENDING attempt that already has an intent returns the retrieved intent's `client_secret` without creating a new intent or row.
  - A FAILED latest attempt creates attempt 2 with a new PaymentIntent and leaves attempt 1 unchanged.
  - A CASH ride, non-owner ride, non-completed ride, or ride with a SUCCEEDED payment is rejected with a `DomainException`.

- [ ] **Step 2: Run the tests and verify they fail**

  Run `npx jest test/payments/payments.service.spec.ts --runInBand` from `apps/api`. Expected: FAIL because the service does not exist.

- [ ] **Step 3: Implement the Stripe provider and service**

  In `stripe.provider.ts`, export `STRIPE_CLIENT` and an injectable factory using `STRIPE_SECRET_KEY`. In `payments.service.ts`, implement the three public methods using a Prisma transaction for ownership/status checks and attempt creation. Return `STRIPE_PUBLISHABLE_KEY` from `ConfigService` in the create-intent response. Use Stripe idempotency keys of `${rideId}:${attempt}`. Add Zod schemas in `dto/payment.schemas.ts` and map responses with `mapPayment`/`mapRide`.

- [ ] **Step 4: Implement the controller**

  Add `@Post("payments")`, `@Get("payments/:id")`, and `@Get("payments/pending")` with `@Roles("RIDER")` and Zod validation. Return typed responses.

- [ ] **Step 5: Run tests and verify they pass**

  Run `npx jest test/payments/payments.service.spec.ts --runInBand`. Expected: PASS. Then commit:
  ```bash
  git add apps/api/src/payments apps/api/test/payments
  git commit -m "feat(payments): create payment intents and attempts"
  ```

---

### Task 3: Signed webhooks, idempotent transitions, and outbox events

**Files:**
- Create: `apps/api/src/payments/stripe-webhook.service.ts`, `apps/api/src/payments/payment-state.ts`
- Modify: `apps/api/src/payments/payments.controller.ts`, `packages/shared/src/realtime.ts`, `apps/api/src/realtime/realtime.gateway.ts`, `apps/web/hooks/use-realtime.ts`
- Test: `apps/api/test/payments/stripe-webhook.service.spec.ts`

**Interfaces:**
- Consumes: `Stripe`, `PrismaService`, `RealtimeGateway`.
- Produces:
  - `StripeWebhookService.handle(rawBody: Buffer, signature: string): Promise<void>`.
  - `POST /payments/webhook` public endpoint using the raw body.
  - `REALTIME_EVENTS.paymentUpdated` with `{ paymentId, rideId, status }`.
  - `RealtimeGateway.emitPaymentUpdated(riderId: string, driverId: string | null, payload: PaymentUpdatedPayload): void`.
  - Outbox event keys: `payment:${paymentId}:earnings`, `payment:${paymentId}:receipt`, `payment:${paymentId}:notify-rider`, `payment:${paymentId}:notify-driver`, `payment:${paymentId}:notify-rider-failed`.

- [ ] **Step 1: Write failing webhook tests**

  Create tests asserting:
  - An invalid signature throws and makes no DB writes.
  - A valid `payment_intent.succeeded` event sets the matching attempt SUCCEEDED, sets `processedAt`, inserts one `StripeEvent` row, and inserts the four success outbox rows.
  - Redelivery of the same Stripe event id is a no-op: no second transition, no duplicate outbox rows.
  - `payment_intent.processing` after SUCCEEDED does not change status.
  - `payment_intent.payment_failed` sets FAILED with the Stripe error message and inserts only the rider-failed-notification outbox row.
  - `payment_intent.canceled` sets CANCELLED.
  - `charge.refunded` sets REFUNDED when fully refunded and PARTIALLY_REFUNDED otherwise.
  - The gateway emits `paymentUpdated` only when a transition actually occurs.

- [ ] **Step 2: Run the tests and verify they fail**

  Run `npx jest test/payments/stripe-webhook.service.spec.ts --runInBand`. Expected: FAIL because the webhook service does not exist.

- [ ] **Step 3: Implement the state machine and webhook handler**

  In `payment-state.ts`, define allowed transitions:
  - PENDING → PROCESSING, SUCCEEDED, FAILED, CANCELLED
  - PROCESSING → SUCCEEDED, FAILED, CANCELLED
  - FAILED → SUCCEEDED, CANCELLED
  - CANCELLED → SUCCEEDED
  - SUCCEEDED → REFUNDED, PARTIALLY_REFUNDED
  - PARTIALLY_REFUNDED → REFUNDED
  - REFUNDED → no further transition

  In `stripe-webhook.service.ts`, verify with `stripe.webhooks.constructEvent`, resolve the payment by `metadata.paymentId` first and `stripePaymentIntentId` second, and perform `StripeEvent` insert, payment update, and outbox inserts in one Prisma transaction. Use a unique-constraint catch on `StripeEvent.id` for replay safety.

- [ ] **Step 4: Wire the webhook endpoint and realtime event**

  Add `@Post("webhook")` with `@Public()` and `@HttpCode(200)` in `payments.controller.ts`; pass `req.rawBody` and the `stripe-signature` header. Add `paymentUpdated` to shared realtime types, emit it from `RealtimeGateway`, and invalidate `paymentKeys.all` in `apps/web/hooks/use-realtime.ts`.

- [ ] **Step 5: Verify webhook tests and module tests**

  Run `npx jest test/payments --runInBand` and `npm run typecheck`. Expected: PASS. Then commit:
  ```bash
  git add apps/api/src/payments apps/api/test/payments packages/shared apps/api/src/realtime apps/web/hooks/use-realtime.ts
  git commit -m "feat(payments): verify stripe webhooks and enqueue outbox events"
  ```

---

### Task 4: Transactional outbox dispatcher and BullMQ workers

**Files:**
- Create: `apps/api/src/payments/outbox-dispatcher.service.ts`, `apps/api/src/payments/payment-jobs.processor.ts`
- Test: `apps/api/test/payments/outbox-dispatcher.service.spec.ts`, `apps/api/test/payments/payment-jobs.processor.spec.ts`
- Modify: `apps/api/src/payments/payments.module.ts`

**Interfaces:**
- Consumes: `OutboxEvent` rows, `Queue` named `post-payment`, Prisma.
- Produces:
  - `OutboxDispatcherService` with `onModuleInit()`, `onModuleDestroy()`, and `dispatchPending()`.
  - BullMQ jobs named `payment.earnings`, `payment.receipt`, `payment.notify.rider`, `payment.notify.driver`, `payment.notify.rider-failed`.
  - `PaymentJobsProcessor.handle(job: Job): Promise<void>`.

- [ ] **Step 1: Write failing dispatcher tests**

  Mock Prisma and BullMQ `Queue`. Assert:
  - Pending rows with `availableAt <= now` are claimed, added with `jobId: event.id`, attempts/backoff options, then marked PUBLISHED.
  - A publish failure leaves the row PENDING, increments `attempts`, sets `lastError`, and pushes `availableAt` into the future.
  - Rows with `attempts >= 5` are marked FAILED and not retried.
  - `onModuleInit()` resets stale PROCESSING rows to PENDING.

- [ ] **Step 2: Run dispatcher tests and verify they fail**

  Run `npx jest test/payments/outbox-dispatcher.service.spec.ts --runInBand`. Expected: FAIL because the dispatcher does not exist.

- [ ] **Step 3: Implement the dispatcher**

  Implement a 1-second interval (configurable via `PAYMENTS_OUTBOX_POLL_MS`) with batch size 20. Use `findMany` + `updateMany` claim; publish with `queue.add(event.type, event.payload, { jobId: event.id, attempts: 5, backoff: { type: "exponential", delay: 5000 } })`. Recover PROCESSING rows on init and clear the interval on destroy.

- [ ] **Step 4: Write failing worker tests**

  In `payment-jobs.processor.spec.ts`, mock Prisma and assert:
  - `payment.earnings` upserts `DriverEarning` keyed by `paymentId` with gross/commission/net from the Payment; running twice does not duplicate.
  - `payment.receipt` upserts `PaymentReceipt` keyed by `paymentId`.
  - `payment.notify.rider` and `payment.notify.driver` create `Notification` rows keyed by `eventKey`; running twice does not duplicate.
  - `payment.notify.rider-failed` creates a FAILED-type notification only for the rider.
  - An unknown job name is ignored.

- [ ] **Step 5: Run worker tests and verify they fail**

  Run `npx jest test/payments/payment-jobs.processor.spec.ts --runInBand`. Expected: FAIL because the processor does not exist.

- [ ] **Step 6: Implement the processor and register the worker**

  Implement idempotent Prisma upserts for each job name. For driver notifications, resolve the target user id from `payment.driverId` via the `Driver` record. Create a BullMQ `Worker` in `PaymentsModule` with a dedicated Redis connection (`maxRetriesPerRequest: null`) and close it on module destroy. Register dispatcher and processor providers.

- [ ] **Step 7: Verify and commit**

  Run `npx jest test/payments --runInBand` and `npm run typecheck`. Expected: PASS. Then commit:
  ```bash
  git add apps/api/src/payments apps/api/test/payments
  git commit -m "feat(payments): add outbox dispatcher and background jobs"
  ```

---

### Task 5: Next.js Payment Element flow

**Files:**
- Create: `apps/web/lib/payment-types.ts`, `apps/web/lib/payments-api.ts`, `apps/web/hooks/use-payments.ts`, `apps/web/components/app/pending-payment-card.tsx`, `apps/web/components/app/pending-payment-card.test.tsx`
- Modify: `apps/web/app/(rider)/page.tsx`, `apps/web/hooks/use-realtime.ts`, `apps/web/lib/ride-types.ts`

**Interfaces:**
- Consumes: `POST /payments`, `GET /payments/pending`, `GET /payments/:id`, `paymentUpdated` realtime event.
- Produces:
  - `paymentsApi.createIntent(rideId, token)`
  - `paymentsApi.pending(token)`
  - `paymentsApi.get(paymentId, token)`
  - `usePendingPayment()`, `useCreatePaymentIntent()`, `usePaymentStatus(paymentId)`
  - `PendingPaymentCard` rendered on the rider home when there is no active ride and a pending/failed STRIPE payment exists.

- [ ] **Step 1: Write failing web tests**

  Mock `paymentsApi`, Stripe modules, and `@tanstack/react-query` hooks. Assert:
  - The card does not render for CASH payments.
  - The card renders amount/currency and a Pay button for a PENDING STRIPE payment.
  - Clicking Pay calls `paymentsApi.createIntent` and passes the returned `clientSecret` and `publishableKey` to `Elements`/`loadStripe`.
  - A `require_payment_method` style confirmation error is shown and the retry action creates a new attempt when the current attempt is FAILED.
  - A successful `confirmPayment` response only invalidates/refetches payment queries; it does not locally mark the payment SUCCEEDED.

- [ ] **Step 2: Run tests and verify they fail**

  Run `npx vitest run components/app/pending-payment-card.test.tsx` from `apps/web`. Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement API client and hooks**

  Add typed response types and `paymentsApi`. Add hooks with `paymentKeys` and realtime invalidation on `paymentUpdated`. Poll `GET /payments/:id` every 3 seconds while status is PENDING or PROCESSING.

- [ ] **Step 4: Implement the Payment Element card**

  Use `loadStripe(publishableKey)`, `Elements`, `PaymentElement`, and `useStripe()/useElements()`. Confirm with `redirect: "if_required"` and `return_url: ${window.location.origin}/?payment=return`. Show status, error messages, and a retry button only for FAILED/CANCELLED attempts.

- [ ] **Step 5: Render on rider home**

  In `apps/web/app/(rider)/page.tsx`, render `<PendingPaymentCard />` above the booking card when there is no active ride and the pending-payment query returns a payment.

- [ ] **Step 6: Verify and commit**

  Run `npx vitest run components/app/pending-payment-card.test.tsx`, then `npm run typecheck` and `npm test`. Expected: PASS. Then commit:
  ```bash
  git add apps/web
  git commit -m "feat(payments): add stripe payment element to rider app"
  ```

---

### Task 6: Documentation, configuration notes, and final verification

**Files:**
- Modify: `docs/API.md`, `docs/openapi.yml`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: documented endpoints and environment variables.

- [ ] **Step 1: Document endpoints and env vars**

  Add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY`, `PAYMENTS_OUTBOX_POLL_MS`, and `PAYMENTS_JOB_ATTEMPTS` to setup docs. Document the payment endpoints, webhook payload expectation, and status lifecycle.

- [ ] **Step 2: Run full verification**

  Run:
  ```bash
  npm run typecheck
  npm test
  npm run build -w web
  ```
  Expected: all pass. Note any pre-existing build nudge separately; do not commit generated files.

- [ ] **Step 3: Commit docs**

  ```bash
  git add docs/API.md docs/openapi.yml
  git commit -m "docs: document stripe payment endpoints"
  ```
