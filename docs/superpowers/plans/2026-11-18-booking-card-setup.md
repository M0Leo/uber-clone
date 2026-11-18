# Booking Card Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native here). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Let a rider save a card through a Stripe-hosted form during booking, then charge that saved card after the ride completes.

**Architecture:** Add Stripe customer/payment-method fields to `User`. A rider-only SetupIntent endpoint opens the Stripe Payment Element in setup mode; `setup_intent.succeeded` is recorded by the signed webhook. Ride completion creates the PaymentIntent with the saved customer/payment method and `off_session: true`, preserving Connect destination charges and the existing post-ride fallback.

**Tech Stack:** NestJS, Prisma/Postgres, Stripe SetupIntents + Payment Element, React Query, Vitest/Jest.

**Spec:** Approved in chat: card form appears at booking before ride request; ride is gated until card saved; charge happens after completion; no raw card data touches the app.

## Global Constraints

- No raw card data may touch the app; card entry must use Stripe-hosted UI.
- Webhooks remain source of truth; signatures verified against raw body.
- Postgres is authoritative; Redis only location index/realtime adapter.
- Preserve existing post-ride Payment Element fallback when no saved card exists.
- Keep destination charge and integer `application_fee_amount` logic unchanged.
- Never commit generated files (`apps/web/next-env.d.ts`, generated Prisma client).

## Review Focus

- Rider taps Card without a saved card: Request ride disabled until Stripe reports success — pinned in Task 6.
- Duplicate/replayed `setup_intent.succeeded`: no duplicate card write — pinned in Task 3 via `stripeEvent` dedupe.
- Signed webhook for another user's setup intent: ignored safely — pinned in Task 3.
- Saved card charge: customer + payment method + `off_session` sent, destination charge unchanged — pinned in Task 4.
- Stripe requires 3DS after ride: existing post-ride confirmation path still works — pinned in Task 4 fallback test.

---

### Task 1: Persist rider card references

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261119000001_add_rider_stripe_card/migration.sql`

**Interfaces:**
- Produces: `User.stripeCustomerId: String? @unique`, `User.stripePaymentMethodId: String?`, `User.cardBrand: String?`, `User.cardLast4: String?`.

- [ ] **Step 1: Write the failing test** — Add a Prisma schema assertion test in `apps/api/test/payments/stripe-card.service.spec.ts` that reads `User` fields and expects the four new fields.
- [ ] **Step 2: Run test** — `npm --prefix apps/api test -- test/payments/stripe-card.service.spec.ts`; expect FAIL for missing fields.
- [ ] **Step 3: Add fields and migration SQL** — `ALTER TABLE "User" ADD COLUMN "stripeCustomerId" TEXT`, `ADD COLUMN "stripePaymentMethodId" TEXT`, `ADD COLUMN "cardBrand" TEXT`, `ADD COLUMN "cardLast4" TEXT`, plus unique index on `stripeCustomerId`.
- [ ] **Step 4: Generate and migrate** — `npx prisma generate --schema apps/api/prisma/schema.prisma`; apply migration to local databases.
- [ ] **Step 5: Run test and commit** — Expect PASS; commit only schema and migration.

### Task 2: SetupIntent API

**Files:**
- Create: `apps/api/src/payments/stripe-card.service.ts`
- Create: `apps/api/src/payments/dto/card.schemas.ts` (if validation needed; otherwise none)
- Modify: `apps/api/src/payments/payments.controller.ts`
- Modify: `apps/api/src/payments/payments.types.ts`
- Modify: `apps/api/src/payments/payments.module.ts`
- Test: `apps/api/test/payments/stripe-card.service.spec.ts`

**Interfaces:**
- Produces: `StripeCardService.createSetupIntent(userId, email): Promise<SetupIntentResponse>`, `getSavedCard(userId): Promise<SavedCardResponse>`, `getChargeCard(userId): Promise<{ customerId: string; paymentMethodId: string } | null>`, `recordSetupIntent(setupIntent: Stripe.SetupIntent): Promise<void>`.
- Produces types: `SetupIntentResponse { clientSecret: string; publishableKey: string }`, `SavedCardResponse { card: { brand: string; last4: string } | null }`.
- Produces endpoints: `POST /payments/setup-intent`, `GET /payments/card` (declare before `GET /payments/:id`).

- [ ] **Step 1: Write failing tests** — Existing customer reused; new customer created and stored; SetupIntent uses `usage: "off_session"` and `metadata.userId`; publishable key returned; saved-card query returns brand/last4 or null.
- [ ] **Step 2: Run tests** — expect FAIL because service/endpoints missing.
- [ ] **Step 3: Implement service and wire module/controller** — No card data stored; only Stripe IDs and card metadata.
- [ ] **Step 4: Run tests and typecheck** — Expect PASS.
- [ ] **Step 5: Commit** — `feat(payments): add rider card setup endpoints`.

### Task 3: Webhook records saved card

**Files:**
- Modify: `apps/api/src/payments/stripe-webhook.service.ts`
- Modify: `apps/api/src/payments/stripe-webhook.service.spec.ts`
- Modify docs webhook event list.

**Interfaces:**
- Consumes: `StripeCardService.recordSetupIntent`.
- Produces: handling of `setup_intent.succeeded` with signed raw body and `stripeEvent` dedupe.

- [ ] **Step 1: Write failing test** — Valid signature + `setup_intent.succeeded` with `metadata.userId` and `payment_method` persists card brand/last4 and returns 200.
- [ ] **Step 2: Run test** — expect FAIL (event ignored).
- [ ] **Step 3: Add `card` EventEffect and call `recordSetupIntent` inside existing transaction** — Unknown user or missing metadata returns no effect.
- [ ] **Step 4: Add duplicate-event test and unknown-user test; implement their behavior; run tests** — Expect PASS.
- [ ] **Step 5: Commit** — `feat(payments): persist setup intent cards from webhook`.

### Task 4: Charge saved card after completion

**Files:**
- Modify: `apps/api/src/payments/payments.service.ts`
- Modify: `apps/api/test/payments/payments.service.spec.ts`

**Interfaces:**
- Consumes: `StripeCardService.getChargeCard`.
- Produces: PaymentIntent created with `customer`, `payment_method`, `confirm: true`, `off_session: true` when a saved card exists; unchanged behavior otherwise.

- [ ] **Step 1: Write failing tests** — With saved card: create call includes customer/payment method/confirm/off_session and still includes destination charge + application fee. Without saved card: create call has no saved-card fields and returns client secret for post-ride form.
- [ ] **Step 2: Run tests** — expect FAIL.
- [ ] **Step 3: Inject `StripeCardService` and add saved-card fields conditionally** — Keep metadata and idempotency key unchanged.
- [ ] **Step 4: Run tests and API suite** — Expect PASS.
- [ ] **Step 5: Commit** — `feat(payments): charge saved rider card after ride`.

### Task 5: Web Stripe setup form

**Files:**
- Create: `apps/web/components/app/card-setup-form.tsx`
- Create: `apps/web/components/app/card-setup-form.test.tsx`
- Modify: `apps/web/lib/payment-types.ts`
- Modify: `apps/web/lib/payments-api.ts`
- Modify: `apps/web/hooks/use-payments.ts`

**Interfaces:**
- Produces: `useCreateSetupIntent()`, `useSavedCard()`, `paymentsApi.createSetupIntent(token)`, `paymentsApi.savedCard(token)`.
- Produces: `CardSetupForm({ onSaved: () => void })` using Stripe `PaymentElement` and `confirmSetup`, `redirect: "if_required"`.

- [ ] **Step 1: Write failing tests** — Setup form requests a SetupIntent on mount, renders PaymentElement, and calls `onSaved` after `confirmSetup` succeeds without errors.
- [ ] **Step 2: Run tests** — expect FAIL.
- [ ] **Step 3: Implement API client/hooks/component** — Only Stripe Elements renders card fields; no card values in React state.
- [ ] **Step 4: Run tests and web typecheck** — Expect PASS.
- [ ] **Step 5: Commit** — `feat(payments): add Stripe card setup form`.

### Task 6: Gate booking until card saved

**Files:**
- Modify: `apps/web/app/(rider)/rides/new/page.tsx`
- Modify: `apps/web/app/(rider)/rides/new/page.test.tsx`

**Interfaces:**
- Consumes: `useSavedCard`, `CardSetupForm`.
- Produces: Card selection shows saved card summary or setup form; `canSubmit` false while Card selected and no saved card.

- [ ] **Step 1: Write failing tests** — With Card selected and no saved card: Request ride disabled and setup form visible. After saved card query returns card: button enabled and `Visa •••• 4242` visible. Cash flow unchanged.
- [ ] **Step 2: Run tests** — expect FAIL.
- [ ] **Step 3: Implement page state/rendering and gating** — Keep guide disclosure; Change card reopens setup form.
- [ ] **Step 4: Run focused and full web tests** — Expect PASS.
- [ ] **Step 5: Commit** — `feat(payments): require saved card before card ride request`.

### Task 7: Docs and full verification

**Files:**
- Modify: `docs/API.md`, `docs/openapi.yml`
- Modify: `apps/api/.env.example` only if new env vars are introduced (none expected).

**Interfaces:**
- Consumes: all above.

- [ ] **Step 1: Document new endpoints, webhook event, and booking flow** — Include exact response shapes and Stripe Dashboard webhook event list.
- [ ] **Step 2: Run API tests, web tests, API/web typechecks, OpenAPI ref check, web build retry** — All green.
- [ ] **Step 3: Commit docs** — `docs(payments): document booking card setup`.
