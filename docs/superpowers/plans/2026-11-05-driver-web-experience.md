# Driver Web Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give drivers a mobile-first web console for onboarding, going online, receiving and resolving 15-second ride offers, running an active ride through arrival and completion, and sharing live location with the assigned rider.

**Architecture:** Extend the existing NestJS/Prisma API with persisted offer windows and arrival state, then build a role-guarded Next.js driver route group that reuses the current auth store, API client, React Query conventions, header, cards, and map. Polling replaces push: nearby requests every 4–5 seconds, active ride every 10 seconds, driver location every 30 seconds while online and every 10 seconds during a ride, and rider-visible driver location every 5 seconds.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Tailwind/shadcn-style components, TanStack Query, Zustand, MapLibre GL, NestJS, Prisma/PostgreSQL, Zod, Jest, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-04-driver-web-experience-design.md`

## Global Constraints

- Do not add document upload, storage, review, or document-approval UI.
- Do not add Redis or any new infrastructure. Postgres plus polling is the design.
- The 15-second offer window is per driver and per ride. It is not a global reservation.
- Offer suppression is persisted by `rideId`, `driverId`, and the fare shown. A fare change re-exposes the ride with a fresh window.
- `finalFare` remains the accepted `estimatedFare`; completion creates a `PENDING` payment with the existing commission rate (default 20%).
- A driver cannot start a ride before `arrivedAt` is set.
- Driver location is never added to the public driver profile or the general ride payload.
- Preserve the existing tokens, typography, rounded-card language, and `signal` accent. Do not introduce a second design system.
- Drivers are routed to `/driver`; riders are routed to `/`. `/profile` remains shared.
- The offer sheet must be keyboard operable, labelled, focus-managed, and not dismissible by clicking the backdrop.
- Online location updates: about every 30 seconds while online, paused while the tab is hidden.
- Active-ride location updates: about every 10 seconds only while `ACCEPTED` or `IN_PROGRESS`.
- Rider driver-location polling: about every 5 seconds only while `ACCEPTED` or `IN_PROGRESS`.
- Nearby request polling: about every 4.5 seconds, only while online, available, located, no offer is open, and no active ride exists.
- Do not fake success. If location, arrival, or an action cannot be persisted, show an inline error.
- API tests: `npm run test -w api -- <path>`; web tests: `npm run test -w web -- <path>`; typechecks: `npm run typecheck -w api` and `npm run typecheck -w web`.

## Review Focus

- **Server deadline vs. client clock:** A countdown must start from the server's `expiresAt`, not a fresh local 15 seconds; a client whose clock is ahead by several seconds must still be rejected by the API after the real deadline. Tests live in Tasks 4 and 13.
- **Fare changes while an offer is open:** Accepting the old fare must fail with `RIDE_OFFER_CHANGED`; rejecting or expiring the old offer must not hide the new fare. Tests live in Tasks 2, 4, and 13.
- **Geolocation denied or unavailable:** The driver must see a permission message, cannot go online from the web UI, and an already active ride must remain startable/completable. Tests live in Tasks 8, 12, and 15.
- **Two tabs showing the same request:** The second tab must not reset the first tab's countdown; `POST /rides/:rideId/offer` returns the existing same-fare deadline. Tests live in Task 3.
- **Stale driver location:** The rider must see an explicit "may be stale" label after roughly 30 seconds instead of a confidently live marker. Tests live in Task 16.

---

### Task 1: Prisma Arrival State, Offer Model, and Ride Mapping

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261105000000_add_driver_offers_and_arrival/migration.sql`
- Modify: `apps/api/src/drivers/drivers.types.ts`
- Modify: `apps/api/src/drivers/driver.mapper.ts`
- Test: `apps/api/test/drivers/drivers.service.spec.ts`

**Interfaces:**
- Consumes: existing `Ride` mapping and `driverRideInclude`.
- Produces: `Ride.arrivedAt: string | null`; Prisma models `RideOffer` and enum `RideOfferResolution`; `Ride.offers` and `Driver.offers` relations.

- [ ] **Step 1: Write the failing mapping assertion**

In `apps/api/test/drivers/drivers.service.spec.ts`, add `arrivedAt: now` to the default `rideRow()` and add this assertion to the existing `getMyRides` test:

```ts
expect(result.data[0]).toMatchObject({
  id: "ride-1",
  status: "COMPLETED",
  arrivedAt: now.toISOString(),
});
```

- [ ] **Step 2: Run the failing test**

Run: `npm run test -w api -- test/drivers/drivers.service.spec.ts -t "returns a paginated ride history"`
Expected: FAIL because `arrivedAt` is missing from the mapped ride.

- [ ] **Step 3: Update the Prisma schema and migration**

Add to `Ride`:

```prisma
arrivedAt DateTime?
offers    RideOffer[]
```

Add to `Driver`:

```prisma
offers RideOffer[]
```

Add the enum and model:

```prisma
enum RideOfferResolution {
  ACCEPTED
  REJECTED
  EXPIRED
}

model RideOffer {
  id          String               @id @default(uuid()) @db.Uuid
  rideId      String               @db.Uuid
  driverId    String               @db.Uuid
  fareAtOffer Decimal              @db.Decimal(10, 2)
  shownAt     DateTime             @default(now())
  expiresAt   DateTime
  resolution  RideOfferResolution?
  resolvedAt  DateTime?

  ride   Ride   @relation(fields: [rideId], references: [id])
  driver Driver @relation(fields: [driverId], references: [id])

  @@unique([rideId, driverId])
  @@index([driverId, rideId])
  @@index([rideId])
}
```

Create the migration SQL with `ALTER TABLE "Ride" ADD COLUMN "arrivedAt" TIMESTAMP(3);`, the `RideOfferResolution` enum, the `RideOffer` table, the unique/index definitions, and foreign keys to `Ride` and `Driver`.

- [ ] **Step 4: Add `arrivedAt` to the API type and mapper**

In `apps/api/src/drivers/drivers.types.ts`, add `arrivedAt: string | null` after `acceptedAt`. In `driver.mapper.ts`, return `arrivedAt: ride.arrivedAt?.toISOString() ?? null`.

- [ ] **Step 5: Regenerate Prisma and verify**

Run: `npx prisma generate --schema apps/api/prisma/schema.prisma`
Run: `npm run test -w api -- test/drivers/drivers.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/prisma apps/api/src/drivers apps/api/test/drivers/drivers.service.spec.ts
git commit -m "feat(api): persist ride arrivals and offer windows"
```

---

### Task 2: Exclude Same-Fare Offers from Nearby Requests

**Files:**
- Modify: `apps/api/src/drivers/drivers.service.ts`
- Test: `apps/api/test/drivers/drivers.service.spec.ts`

**Interfaces:**
- Consumes: `prisma.rideOffer.findMany`, `Ride.estimatedFare`, `Driver.id`.
- Produces: `getRideRequests` hides a ride when this driver has an offer row whose `fareAtOffer` equals the ride's current `estimatedFare`. A differing fare remains visible.

- [ ] **Step 1: Write the failing tests**

Add `rideOffer: { findMany: jest.fn() }` to `createPrismaMock()` and make it default to an empty array with `.mockResolvedValue([])` so existing tests keep working. Add:

```ts
it("hides a ride this driver was shown at the current fare", async () => {
  const { prisma, service } = createService();
  prisma.driver.findUnique.mockResolvedValue(
    driverRow({ isOnline: true, isAvailable: true, vehicle: vehicleRow() }),
  );
  prisma.ride.findMany.mockResolvedValue([
    rideRow({ id: "ride-same", status: "REQUESTED", driverId: null }),
  ]);
  prisma.rideOffer.findMany.mockResolvedValue([
    { rideId: "ride-same", fareAtOffer: new Prisma.Decimal("96.00") },
  ]);

  const result = await service.getRideRequests("user-1", {
    latitude: 30,
    longitude: 31,
    radiusKm: 5,
    limit: 20,
  });

  expect(result.data).toEqual([]);
});
```

Also add tests named:
- `"shows the ride again when the rider changes the fare"` — offer fare `96.00`, ride fare `120.00`, expect `ride-same` present.
- `"applies suppression before the result limit"` — two visible rides, first suppressed, `limit: 1`, expect the second ride.
- `"does not hide a ride suppressed for another driver"` — `rideOffer.findMany` returns only the caller's rows; expect the ride present.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w api -- test/drivers/drivers.service.spec.ts -t "ride requests"`
Expected: FAIL because suppressed rides are still returned.

- [ ] **Step 3: Implement filtering**

After fetching `rides` and before distance filtering/limiting, fetch the caller's offer rows for those ride IDs:

```ts
const offerRows = await this.prisma.rideOffer.findMany({
  where: { driverId: driver.id, rideId: { in: rides.map((ride) => ride.id) } },
  select: { rideId: true, fareAtOffer: true },
});
```

Build a `Map` from ride ID to `estimatedFare`, then remove any ride whose offer row fare equals the current fare. Run this filter before `slice(0, limit)`.

- [ ] **Step 4: Run the tests and typecheck**

Run: `npm run test -w api -- test/drivers/drivers.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/drivers/drivers.service.ts apps/api/test/drivers/drivers.service.spec.ts
git commit -m "feat(api): suppress same-fare ride offers per driver"
```

---

### Task 3: Open and Decline Offer Windows

**Files:**
- Modify: `apps/api/src/rides/dto/ride.schemas.ts`
- Modify: `apps/api/src/rides/rides.types.ts`
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `requireAvailableDriver`, `Ride`, `RideOffer`, `RideOfferResolution`.
- Produces:
  - `RideOfferWindow { rideId: string; fare: string; shownAt: string; expiresAt: string }`
  - `openOffer(userId: string, rideId: string): Promise<RideOfferWindow>`
  - `declineOffer(userId: string, rideId: string, reason: "REJECTED" | "EXPIRED"): Promise<void>`
  - `POST /rides/:rideId/offer` and `POST /rides/:rideId/decline`.

- [ ] **Step 1: Write the failing tests**

Extend `createTxMock()` in `apps/api/test/rides/rides.service.spec.ts` with:

```ts
rideOffer: {
  findUnique: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
},
```

Add an `offerRow()` helper with `fareAtOffer: new Prisma.Decimal("96.00")`, `shownAt: now`, `expiresAt: new Date(now.getTime() + 15_000)`, `resolution: null`, and `resolvedAt: null`.

Add these tests:

```ts
it("records a 15-second offer for an eligible driver", async () => {
  jest.useFakeTimers().setSystemTime(now);
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(null);
  tx.rideOffer.create.mockResolvedValue(offerRow());

  const result = await service.openOffer("user-1", "ride-1");

  expect(result).toMatchObject({ rideId: "ride-1", fare: "96.00" });
  expect(tx.rideOffer.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      rideId: "ride-1",
      driverId: "driver-1",
      expiresAt: new Date(now.getTime() + 15_000),
    }),
  });
});

it("returns the existing deadline for an active same-fare offer", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  const existing = offerRow();
  tx.rideOffer.findUnique.mockResolvedValue(existing);

  const result = await service.openOffer("user-1", "ride-1");

  expect(result.expiresAt).toBe(existing.expiresAt.toISOString());
  expect(tx.rideOffer.create).not.toHaveBeenCalled();
  expect(tx.rideOffer.update).not.toHaveBeenCalled();
});

it("reopens the offer when the fare changed", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({
      status: "REQUESTED",
      driverId: null,
      acceptedAt: null,
      estimatedFare: new Prisma.Decimal("120.00"),
    }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(offerRow());
  tx.rideOffer.update.mockResolvedValue(
    offerRow({ fareAtOffer: new Prisma.Decimal("120.00") }),
  );

  const result = await service.openOffer("user-1", "ride-1");

  expect(result.fare).toBe("120.00");
  expect(tx.rideOffer.update).toHaveBeenCalledWith({
    where: { id: "offer-1" },
    data: expect.objectContaining({
      fareAtOffer: expect.anything(),
      resolution: null,
      resolvedAt: null,
    }),
  });
});

it("marks a rejected offer as resolved", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(offerRow());

  await service.declineOffer("user-1", "ride-1", "REJECTED");

  expect(tx.rideOffer.update).toHaveBeenCalledWith({
    where: { id: "offer-1" },
    data: { resolution: "REJECTED", resolvedAt: expect.any(Date) },
  });
});
```

Also add:
- `"rejects an offer for an accepted ride"` — `RIDE_NOT_AVAILABLE`.
- `"does not hide a newer fare when declining an old offer"` — offer `96.00`, ride `120.00`, expect no update.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "offer"`
Expected: FAIL because `openOffer` and `declineOffer` do not exist.

- [ ] **Step 3: Implement the service methods**

Add `const RIDE_OFFER_WINDOW_MS = 15_000;` at module scope in `rides.service.ts`. Both methods run inside `this.prisma.$transaction`.

`openOffer` must:
1. Call `requireAvailableDriver(tx, userId)`.
2. Take the existing `driver:${driver.id}` advisory transaction lock so two tabs cannot race.
3. Load the ride with `id`, `status`, `driverId`, and `estimatedFare`; missing ride returns `RIDE_NOT_FOUND`, non-`REQUESTED` or assigned return `RIDE_NOT_AVAILABLE`.
4. Read `rideOffer` by `rideId_driverId`.
5. If the row has the same fare and no resolution, return it unchanged.
6. If the row has the same fare but a resolution, throw `409 RIDE_OFFER_UNAVAILABLE`.
7. If the row has a different fare, update it to the current fare, `shownAt: now`, `expiresAt: new Date(now + 15_000)`, `resolution: null`, `resolvedAt: null`.
8. Otherwise create the row.

`declineOffer` must:
1. Call `requireDriverId(tx, userId)` so an offline driver can still resolve an offer.
2. Load the ride and the offer row; missing ride returns `RIDE_NOT_FOUND`, missing offer returns `404 RIDE_OFFER_NOT_FOUND`.
3. Return without updating when the offer is already resolved or its `fareAtOffer` differs from the ride's current fare.
4. Otherwise update `resolution` to the supplied reason and `resolvedAt` to now.

Add `RideOfferWindow` to `rides.types.ts`.

- [ ] **Step 4: Add the DTO and controller routes**

In `ride.schemas.ts`:

```ts
export const declineRideOfferSchema = z.object({
  reason: z.enum(["REJECTED", "EXPIRED"]),
});
export type DeclineRideOfferInput = z.infer<typeof declineRideOfferSchema>;
```

Add controller handlers with `@Roles("DRIVER")`, `@HttpCode(HttpStatus.OK)`, `ParseUUIDPipe`, and the Zod pipe:

- `@Post(":rideId/offer")` returns `RideOfferWindow`.
- `@Post(":rideId/decline")` returns `void`.

- [ ] **Step 5: Run tests and typecheck**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): add ride offer windows and decline handling"
```

---

### Task 4: Guard Accept with Fare, Expiry, and Resolution

**Files:**
- Modify: `apps/api/src/rides/dto/ride.schemas.ts`
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `openOffer` rows from Task 3 and existing `acceptRide`.
- Produces: `acceptRide(userId: string, rideId: string, expectedFare?: number): Promise<Ride>`; `POST /rides/:rideId/accept` accepts optional `{ expectedFare: number }`.

- [ ] **Step 1: Write the failing tests**

Update the local `DriverActions` type so `acceptRide` accepts an optional third argument `expectedFare?: number`.

Add tests:

```ts
it("rejects an accept after the offer deadline", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(
    offerRow({ expiresAt: new Date(now.getTime() - 1_000) }),
  );

  await expectDomainError(
    service.acceptRide("user-1", "ride-1", 96),
    "RIDE_OFFER_EXPIRED",
  );
  expect(tx.driver.updateMany).not.toHaveBeenCalled();
});

it("rejects an accept when the fare changed", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(offerRow());

  await expectDomainError(
    service.acceptRide("user-1", "ride-1", 90),
    "RIDE_OFFER_CHANGED",
  );
  expect(tx.ride.updateMany).not.toHaveBeenCalled();
});

it("marks the offer accepted on a successful accept", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
  );
  tx.rideOffer.findUnique.mockResolvedValue(offerRow());
  tx.driver.updateMany.mockResolvedValue({ count: 1 });
  tx.ride.findFirst.mockResolvedValue(null);
  tx.ride.updateMany.mockResolvedValue({ count: 1 });
  tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow());

  await service.acceptRide("user-1", "ride-1", 96);

  expect(tx.rideOffer.update).toHaveBeenCalledWith({
    where: { id: "offer-1" },
    data: { resolution: "ACCEPTED", resolvedAt: expect.any(Date) },
  });
});
```

Also add `"rejects an already resolved offer"` with `resolution: "REJECTED"` and expect `RIDE_OFFER_UNAVAILABLE`.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "accept"`
Expected: FAIL because accept ignores the offer row and expected fare.

- [ ] **Step 3: Add the accept DTO**

```ts
export const acceptRideSchema = z
  .object({
    expectedFare: z.number().positive().optional(),
  })
  .default({});
export type AcceptRideInput = z.infer<typeof acceptRideSchema>;
```

Use `@Body(new ZodValidationPipe(acceptRideSchema)) dto: AcceptRideInput` on the accept handler and pass `dto.expectedFare`.

- [ ] **Step 4: Enforce offer guards inside the accept transaction**

After `requireAvailableDriver` and the advisory lock, and before reserving the driver, load the ride and the caller's `rideOffer` row.

When a row exists:
- Missing `expectedFare` or a fare that differs from `offer.fareAtOffer` or `ride.estimatedFare` throws `409 RIDE_OFFER_CHANGED` with message `"The fare changed. Review the new offer before accepting."`
- `resolution !== null` throws `409 RIDE_OFFER_UNAVAILABLE`.
- `expiresAt <= now` throws `409 RIDE_OFFER_EXPIRED`.

When no row exists, keep the legacy accept path working with no offer update. When a row exists and the guards pass, after the ride is successfully claimed, update the offer row to `resolution: "ACCEPTED"` and `resolvedAt: new Date()` in the same transaction.

- [ ] **Step 5: Run tests and typecheck**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): guard ride accepts with offer state"
```

---

### Task 5: Arrival Endpoint and Start-After-Arrival Rule

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `Ride.arrivedAt` from Task 1.
- Produces: `arriveRide(userId: string, rideId: string): Promise<Ride>`; `POST /rides/:rideId/arrive`; `startRide` throws `ARRIVAL_REQUIRED` before arrival.

- [ ] **Step 1: Write the failing tests**

Add `arrivedAt: now` to the default `rideRow()` so existing start tests stay valid. Add:

```ts
it("marks an accepted ride as arrived", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "ACCEPTED", arrivedAt: null }),
  );
  tx.ride.updateMany.mockResolvedValue({ count: 1 });
  tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow({ arrivedAt: now }));

  const result = await service.arriveRide("user-1", "ride-1");

  expect(result.arrivedAt).toBe(now.toISOString());
  expect(tx.ride.updateMany).toHaveBeenCalledWith({
    where: {
      id: "ride-1",
      driverId: "driver-1",
      status: "ACCEPTED",
      arrivedAt: null,
    },
    data: { arrivedAt: expect.any(Date) },
  });
});

it("is idempotent when already arrived", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "ACCEPTED", arrivedAt: now }),
  );
  tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow({ arrivedAt: now }));

  await service.arriveRide("user-1", "ride-1");

  expect(tx.ride.updateMany).not.toHaveBeenCalled();
});

it("requires arrival before starting", async () => {
  const { tx, service } = createService();
  tx.driver.findUnique.mockResolvedValue(driverRow());
  tx.ride.findUnique.mockResolvedValue(
    rideRow({ status: "ACCEPTED", arrivedAt: null }),
  );

  await expectDomainError(
    service.startRide("user-1", "ride-1"),
    "ARRIVAL_REQUIRED",
  );
  expect(tx.ride.updateMany).not.toHaveBeenCalled();
});
```

Also add `"rejects arrival for a ride assigned to another driver"` with `INVALID_RIDE_STATUS`.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "arriv"`
Expected: FAIL because `arriveRide` does not exist and start ignores `arrivedAt`.

- [ ] **Step 3: Implement arrival**

`arriveRide` runs in a transaction:
1. `requireDriverId`.
2. Load the ride's `id`, `driverId`, `status`, and `arrivedAt`.
3. Missing ride -> `RIDE_NOT_FOUND`; not the caller's ride or not `ACCEPTED` -> `INVALID_RIDE_STATUS`.
4. If already arrived, return the mapped ride without updating.
5. Update with `where: { id, driverId, status: "ACCEPTED", arrivedAt: null }`, then return the ride with `driverRideInclude`.

Add the controller handler with `@Roles("DRIVER")` and `@HttpCode(HttpStatus.OK)`.

- [ ] **Step 4: Enforce arrival in start**

Include `arrivedAt` in the start lookup. After confirming the ride is the caller's `ACCEPTED` ride, throw `409 ARRIVAL_REQUIRED` with `"Mark arrival at pickup before starting the ride"` when `arrivedAt` is null. Add `arrivedAt: { not: null }` to the `updateMany` guard.

- [ ] **Step 5: Run tests and typecheck**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): add ride arrival and require it before start"
```

---

### Task 6: Rider-Authorized Driver Location Endpoint

**Files:**
- Modify: `apps/api/src/rides/rides.types.ts`
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `Driver.currentLatitude`, `Driver.currentLongitude`, `Driver.lastLocationUpdate`.
- Produces: `DriverLocationResponse { location: { latitude: number; longitude: number; updatedAt: string } | null }`; `getDriverLocation(userId: string, rideId: string): Promise<DriverLocationResponse>`; `GET /rides/:rideId/driver-location` for riders.

- [ ] **Step 1: Write the failing tests**

Add tests:

```ts
it("returns the assigned driver's last location to the rider", async () => {
  const { prisma, service } = createService();
  prisma.ride.findFirst.mockResolvedValue({
    driver: {
      currentLatitude: new Prisma.Decimal("30.01100000"),
      currentLongitude: new Prisma.Decimal("31.02200000"),
      lastLocationUpdate: now,
    },
  });

  const result = await service.getDriverLocation("rider-1", "ride-1");

  expect(result).toEqual({
    location: {
      latitude: 30.011,
      longitude: 31.022,
      updatedAt: now.toISOString(),
    },
  });
  expect(prisma.ride.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        id: "ride-1",
        riderId: "rider-1",
        status: { in: ["ACCEPTED", "IN_PROGRESS"] },
      },
    }),
  );
});

it("returns null before the driver has shared a location", async () => {
  const { prisma, service } = createService();
  prisma.ride.findFirst.mockResolvedValue({
    driver: {
      currentLatitude: null,
      currentLongitude: null,
      lastLocationUpdate: null,
    },
  });

  await expect(service.getDriverLocation("rider-1", "ride-1")).resolves.toEqual({
    location: null,
  });
});

it("returns not found for a non-participant or inactive ride", async () => {
  const { prisma, service } = createService();
  prisma.ride.findFirst.mockResolvedValue(null);

  await expectDomainError(
    service.getDriverLocation("rider-2", "ride-1"),
    "RIDE_NOT_FOUND",
  );
});
```

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts -t "driver's last location"`
Expected: FAIL because the method does not exist.

- [ ] **Step 3: Implement the method and controller route**

Add `getDriverLocation` to `RidesService`. Use one `findFirst` with `id`, `riderId`, and status `in ["ACCEPTED", "IN_PROGRESS"]`, selecting the driver's three location fields. Return `RIDE_NOT_FOUND` when no row matches. Return `{ location: null }` when the driver or any location field is missing; otherwise return the decimal values as numbers and the timestamp as ISO.

Add `@Get(":rideId/driver-location")` with `@Roles("RIDER")` and `ParseUUIDPipe`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm run test -w api -- test/rides/rides.service.spec.ts`
Run: `npm run typecheck -w api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): expose driver location to the assigned rider"
```

---

### Task 7: Web Data Foundation — Error Codes, Types, and API Clients

**Files:**
- Modify: `apps/web/lib/api-client.ts`
- Modify: `apps/web/lib/api-client.test.ts`
- Create: `apps/web/lib/driver-types.ts`
- Create: `apps/web/lib/drivers-api.ts`
- Create: `apps/web/lib/drivers-api.test.ts`
- Modify: `apps/web/lib/ride-types.ts`
- Modify: `apps/web/lib/rides-api.ts`
- Create: `apps/web/lib/rides-api.test.ts`

**Interfaces:**
- Produces:
  - `ApiError.code: string | null`
  - `DriverProfile`, `DriverVehicle`, `DriverLocation`, `RideRequestSummary`, `Paginated<T>`
  - `driversApi.profile`, `createProfile`, `updateProfile`, `updateStatus`, `updateLocation`, `rideRequests`, `createVehicle`, `updateVehicle`
  - `Ride.arrivedAt`, `RideOfferWindow`, `RideCompletionResponse`, `CompleteRideInput`, `DriverLocationResponse`
  - `ridesApi.openOffer`, `declineOffer`, `accept`, `arrive`, `start`, `complete`, `driverLocation`

- [ ] **Step 1: Write the failing API-client tests**

In `api-client.test.ts`, add:

```ts
it("exposes the API domain error code", async () => {
  fetchMock.mockResolvedValue(
    jsonResponse(
      {
        statusCode: 404,
        message: "Driver profile not found",
        code: "DRIVER_PROFILE_NOT_FOUND",
      },
      { status: 404 },
    ),
  );

  await expect(apiRequest("/drivers/me")).rejects.toMatchObject({
    status: 404,
    code: "DRIVER_PROFILE_NOT_FOUND",
  });
});
```

Add `drivers-api.test.ts` and `rides-api.test.ts` using `vi.mock("./api-client", ...)` to capture calls. At minimum assert:
- `driversApi.rideRequests({ latitude: 30, longitude: 31, radiusKm: 5, limit: 20 }, "token")` calls `GET /drivers/me/ride-requests?latitude=30&longitude=31&radiusKm=5&limit=20` with the token.
- `ridesApi.openOffer("ride-1", "token")` calls `POST /rides/ride-1/offer`.
- `ridesApi.accept("ride-1", { expectedFare: 96 }, "token")` sends `{ expectedFare: 96 }`.
- `ridesApi.driverLocation("ride-1", "token")` calls `GET /rides/ride-1/driver-location`.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- lib/api-client.test.ts lib/drivers-api.test.ts lib/rides-api.test.ts`
Expected: FAIL because the code field and clients are missing.

- [ ] **Step 3: Add `ApiError.code`**

Extend `ErrorPayload` with `code?: string`. Add `readonly code: string | null` and a fourth constructor argument defaulting to `null`. Add a helper that returns `payload.code` when it is a non-empty string. Pass it from `apiRequest`.

- [ ] **Step 4: Add shared driver and ride types**

Create `driver-types.ts` with:

```ts
export type VehicleApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface DriverVehicle {
  id: string;
  driverId: string;
  make: string;
  model: string;
  color: string;
  plateNumber: string;
  approvalStatus: VehicleApprovalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DriverLocation {
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface DriverProfile {
  id: string;
  userId: string;
  licenseNumber: string;
  isOnline: boolean;
  isAvailable: boolean;
  rating: string;
  totalRides: number;
  currentLocation: DriverLocation | null;
  vehicle: DriverVehicle | null;
  user: import("./auth-types").AuthUser;
}

export interface RideRequestSummary {
  rideId: string;
  pickup: import("./ride-types").Place;
  dropoff: import("./ride-types").Place;
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  distanceToPickupKm: number;
  requestedAt: string;
}

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface CreateDriverProfileInput { licenseNumber: string }
export interface UpdateDriverProfileInput { licenseNumber: string }
export interface VehicleInput { make: string; model: string; color: string; plateNumber: string }
export interface RideRequestsQuery { latitude: number; longitude: number; radiusKm?: number; limit?: number }
```

In `ride-types.ts`, add `arrivedAt: string | null` to `Ride`, plus:

```ts
export interface RideOfferWindow {
  rideId: string;
  fare: string;
  shownAt: string;
  expiresAt: string;
}

export interface CompleteRideInput {
  actualDistance: string;
  actualDuration: number;
}

export interface RideCompletionResponse {
  ride: Ride;
  payment: RidePayment;
}

export interface DriverLocationResponse {
  location: import("./driver-types").DriverLocation | null;
}
```

- [ ] **Step 5: Add the API clients**

Create `drivers-api.ts` with one method per driver endpoint, using `apiRequest` and encoding query parameters with `URLSearchParams`.

Extend `ridesApi` with the seven driver/ride methods listed in Interfaces. `complete` accepts `CompleteRideInput`; `accept` accepts `{ expectedFare?: number }`.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm run test -w web -- lib/api-client.test.ts lib/drivers-api.test.ts lib/rides-api.test.ts`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/lib
git commit -m "feat(web): add driver API types and clients"
```

---

### Task 8: Query Hooks, Availability Rules, and Geolocation Primitives

**Files:**
- Create: `apps/web/lib/driver-state.ts`
- Create: `apps/web/lib/driver-state.test.ts`
- Create: `apps/web/lib/geolocation.ts`
- Create: `apps/web/lib/geolocation.test.ts`
- Create: `apps/web/hooks/use-geolocation.ts`
- Create: `apps/web/hooks/use-geolocation.test.ts`
- Create: `apps/web/hooks/use-driver-profile.ts`
- Create: `apps/web/hooks/use-driver-requests.ts`
- Create: `apps/web/hooks/use-driver-location.ts`
- Create: `apps/web/hooks/use-rides.test.tsx`
- Modify: `apps/web/hooks/use-rides.ts`
- Modify: `apps/web/hooks/use-auth.ts`
- Modify: `apps/web/lib/format.ts`
- Create: `apps/web/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `driverKeys`
  - `useDriverProfile()`, `useCreateDriverProfile()`, `useUpdateDriverLicense()`, `useUpdateDriverStatus()`, `useUpdateDriverLocation()`, `useCreateVehicle()`, `useUpdateVehicle()`
  - `useNearbyRideRequests(location: MapCoordinates | null, enabled: boolean)` returning the React Query result for `Paginated<RideRequestSummary>`
  - `useRiderDriverLocation(ride: Ride | null)`
  - `useArriveRide()`, `useStartRide()`, `useCompleteRide()`
  - `useGeolocation({ enabled, intervalMs })`
  - `useDriverLocationPublisher({ mode, locate }: { mode: "off" | "online" | "active"; locate: boolean })` returning `DriverLocationState`
  - `DriverLocationState { coordinates: MapCoordinates | null; status: "idle" | "locating" | "ready" | "denied" | "unavailable"; error: string | null; updatedAt: string | null; lastSharedAt: string | null; refresh: () => void }`
  - `deriveDriverAvailability(input)`
  - `formatUpdatedAgo(updatedAt: string, now?: number): string`

- [ ] **Step 1: Write the failing pure-function and hook tests**

`driver-state.test.ts` must cover:

```ts
it("reports an active ride before any availability problem", () => {
  expect(
    deriveDriverAvailability({
      profile: driverProfile({ vehicle: null, isOnline: true }),
      hasActiveRide: true,
      coordinates: null,
      locationStatus: "denied",
    }),
  ).toBe("on-ride");
});

it("reports the missing vehicle before location", () => {
  expect(
    deriveDriverAvailability({
      profile: driverProfile({ vehicle: null, isOnline: false }),
      hasActiveRide: false,
      coordinates: { latitude: 30, longitude: 31 },
      locationStatus: "ready",
    }),
  ).toBe("vehicle-missing");
});

it("reports a denied location", () => {
  expect(
    deriveDriverAvailability({
      profile: driverProfile({ vehicle: approvedVehicle(), isOnline: false }),
      hasActiveRide: false,
      coordinates: null,
      locationStatus: "denied",
    }),
  ).toBe("location-denied");
});

it("reports online when approved and located", () => {
  expect(
    deriveDriverAvailability({
      profile: driverProfile({
        vehicle: approvedVehicle(),
        isOnline: true,
        isAvailable: true,
      }),
      hasActiveRide: false,
      coordinates: { latitude: 30, longitude: 31 },
      locationStatus: "ready",
    }),
  ).toBe("online");
});
```

Add cases for `vehicle-pending`, `vehicle-rejected`, `location-missing`, and `offline`.

`format.test.ts` must assert `formatUpdatedAgo(nowIso, now + 2_000) === "Updated 2s ago"` and a minute-scale value.

`use-geolocation.test.ts` must mock `navigator.geolocation.getCurrentPosition`:
- Resolves a position and exposes `status: "ready"` plus coordinates.
- Invokes the error callback with code `1` and exposes `status: "denied"` and a permission message.
- Does not request a fix when `enabled` is false.

`use-rides.test.tsx`:
- `useRiderDriverLocation` is disabled for `REQUESTED` and `COMPLETED` rides.
- It is enabled for `ACCEPTED` and `IN_PROGRESS` rides.
- When a completed ride reuses a query that already cached a location, the hook result exposes `location: null`.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- lib/driver-state.test.ts lib/format.test.ts hooks/use-geolocation.test.ts hooks/use-rides.test.tsx`
Expected: FAIL because the helpers and hooks do not exist.

- [ ] **Step 3: Implement the pure helpers**

`driver-state.ts` exports:

```ts
export type DriverAvailability =
  | "offline"
  | "online"
  | "on-ride"
  | "vehicle-missing"
  | "vehicle-pending"
  | "vehicle-rejected"
  | "location-missing"
  | "location-denied";

export function deriveDriverAvailability(input: {
  profile: DriverProfile;
  hasActiveRide: boolean;
  coordinates: MapCoordinates | null;
  locationStatus: "idle" | "locating" | "ready" | "denied" | "unavailable";
}): DriverAvailability
```

Precedence: active ride, missing vehicle, pending/rejected vehicle, denied location, missing coordinates, online, offline. `offline` is the fallback when the driver is located with an approved vehicle but not online.

`formatUpdatedAgo` returns `Updated just now` for less than one second, `Updated Ns ago` under 60 seconds, and `Updated Nm ago` otherwise.

`geolocation.ts` wraps `navigator.geolocation.getCurrentPosition` in a promise and maps permission/error codes to readable messages.

- [ ] **Step 4: Implement `useGeolocation`**

Return `{ coordinates, status, error, updatedAt, refresh }`. On `enabled`, request an initial fix, then poll at `intervalMs` when it is greater than zero. Add a `visibilitychange` listener that skips polls while hidden and requests a fresh fix when the tab becomes visible. Clear timers and listeners on unmount. Keep the last coordinates when a later fix fails.

- [ ] **Step 5: Implement the driver and rider query hooks**

In `use-driver-profile.ts`:
- Query key: `["driver", "profile", userId]`.
- Disable retries for `ApiError` with `code === "DRIVER_PROFILE_NOT_FOUND"` so the onboarding gate reacts immediately.
- Mutations invalidate `driverKeys.all` and update the cached profile on success.
- `useUpdateDriverLocation` writes the returned location into the cached profile.

In `use-driver-requests.ts`:
- Query key: `["driver", "requests", userId, latitude, longitude]`.
- `enabled` is the caller's flag plus a token, user, and location.
- `refetchInterval: 4_500`, `retry: 1`.

In `use-rides.ts`:
- Add `useArriveRide()`, `useStartRide()`, and `useCompleteRide()` mutations for `arrive`, `start`, and `complete`. They invalidate `rideKeys.all`; arrive and start set `rideKeys.active(userId)` from the response. Completion leaves the active-ride cache empty because the driver active endpoint excludes completed rides.
- Add `useRiderDriverLocation(ride)` with key `["rides", "driver-location", rideId]`, enabled only for `ACCEPTED` or `IN_PROGRESS`, and `refetchInterval: 5_000`. Use `select` to force `{ location: null }` whenever the current ride is not `ACCEPTED` or `IN_PROGRESS`, so cached data cannot render after completion.
- Preserve the existing rider hooks and query keys.

In `use-auth.ts`, clear driver queries on login, logout, and session failure in addition to the existing ride cleanup. Add `queryClient.removeQueries({ queryKey: driverKeys.all })` next to the existing `removeQueries` calls so a previous driver's profile and request cache never leak into another session.

- [ ] **Step 6: Implement `useDriverLocationPublisher`**

It uses `useGeolocation`, enabled by `locate`. `off` requests no interval but still allows an initial fix when `locate` is true. `online` sends at most every 30 seconds and `active` at most every 10 seconds. It posts through `useUpdateDriverLocation` whenever a new coordinate is available and the mode is not `off`. Return the full `DriverLocationState`, including `updatedAt` (the age of the local fix) and `lastSharedAt` (the last successful API write). Set `error` to the latest API share failure when one exists, otherwise the geolocation error.

- [ ] **Step 7: Run tests and typecheck**

Run: `npm run test -w web -- lib/driver-state.test.ts lib/format.test.ts hooks/use-geolocation.test.ts hooks/use-rides.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/lib apps/web/hooks
git commit -m "feat(web): add driver queries, availability rules, and geolocation"
```

---

### Task 9: Role Routing, Role-Aware Header, and Rider Route Guard

**Files:**
- Create: `apps/web/components/auth/role-guard.tsx`
- Create: `apps/web/components/auth/role-guard.test.tsx`
- Modify: `apps/web/components/auth/auth-guard.tsx`
- Modify: `apps/web/components/app/app-header.tsx`
- Create: `apps/web/components/app/app-header.test.tsx`
- Create: `apps/web/components/driver/driver-bottom-nav.tsx`
- Create: `apps/web/app/(app)/(rider)/layout.tsx`
- Move: `apps/web/app/(app)/page.tsx` → `apps/web/app/(app)/(rider)/page.tsx`
- Move: `apps/web/app/(app)/rides/new/page.tsx` → `apps/web/app/(app)/(rider)/rides/new/page.tsx`
- Modify: `apps/web/components/auth/login-form.tsx`
- Modify: `apps/web/components/auth/login-form.test.tsx`
- Modify: `apps/web/components/auth/register-form.tsx`
- Modify: `apps/web/components/auth/register-form.test.tsx`

**Interfaces:**
- Produces:
  - `RoleGuard({ role, redirectTo, children }: { role: UserRole; redirectTo: string; children: ReactNode })`
  - Role-aware `AppHeader` navigation: driver `Drive` → `/driver`, `Profile` → `/driver/profile`; rider `Home` → `/`, `Profile` → `/profile`.
  - `DriverBottomNav` fixed below `md`.
  - Rider route group guarded with `RoleGuard role="RIDER" redirectTo="/driver"`.

- [ ] **Step 1: Write the failing tests**

`role-guard.test.tsx`:
- Authenticated rider renders children when `role="RIDER"`.
- Authenticated rider with `role="DRIVER"` calls `router.replace("/")`.
- `status="loading"` renders the existing `AuthLoading` and does not redirect.
- `GuestOnly` sends an authenticated driver to `/driver` and an authenticated rider to `/`.

`app-header.test.tsx`:
- Rider sees `Home` and `/profile`.
- Driver sees `Drive` and `/driver/profile`, and the logo link is `/driver`.
- On `/driver/profile`, only `Profile` has `aria-current="page"`; `Drive` does not match it by prefix.
- The driver top nav includes the class that hides it below `md`; the rider top nav keeps the existing mobile behaviour. The bottom nav is tested separately by rendering it and asserting `aria-current="page"` on the active route.

Update login and register tests:
- Login response with `role: "RIDER"` still pushes `/`.
- Add a driver login response and expect `push("/driver")`.
- Register response with `role: "DRIVER"` now expects `push("/driver")`.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/auth/role-guard.test.tsx components/app/app-header.test.tsx components/auth/login-form.test.tsx components/auth/register-form.test.tsx`
Expected: FAIL because role guards, role-aware navigation, and role redirects are absent.

- [ ] **Step 3: Implement `RoleGuard`**

Read `status` and `user` from `useAuthStore`. When authenticated and the role matches, render children. When authenticated and the role differs, call `router.replace(redirectTo)` in an effect and render `AuthLoading` meanwhile. While loading or unauthenticated, render `AuthLoading`; the existing `AuthGuard` handles the unauthenticated redirect.

Also make the existing `GuestOnly` role-aware: authenticated drivers go to `/driver`, authenticated riders go to `/`. This keeps the login and register pages from bouncing drivers through the rider home.

- [ ] **Step 4: Make the header role-aware and add bottom navigation**

In `AppHeader`, choose navigation and the logo target from `user?.role`. Keep the current rider behaviour for riders. For drivers, add `hidden md:flex` to the top nav so the driver bottom nav is used on narrow screens; do not hide the rider nav on mobile. Define active state by role: rider Home is active for `/` and `/rides/*`; driver Drive is active only for `/driver` and `/driver/ride`; Profile is active for `/profile` or `/driver/profile`. Keep the theme toggle and sign-out controls visible.

Create `DriverBottomNav` with two links, `Drive` and `Profile`, using `usePathname` and `aria-current="page"`, fixed to the bottom with `md:hidden`, and safe-area padding. Use the same exact active-state rules as the header so Profile does not keep Drive highlighted.

- [ ] **Step 5: Move rider pages behind the rider guard**

Create `app/(app)/(rider)/layout.tsx`:

```tsx
<RoleGuard role="RIDER" redirectTo="/driver">{children}</RoleGuard>
```

Move `/` and `/rides/new` into that group. Leave `app/(app)/profile/page.tsx` untouched so `/profile` remains shared.

- [ ] **Step 6: Redirect after authentication by role**

In both login and register forms, capture the mutation result:

```ts
const session = await login.mutateAsync(parsed.data);
router.push(session.user.role === "DRIVER" ? "/driver" : "/");
```

Use the same rule in register.

- [ ] **Step 7: Run tests and typecheck**

Run: `npm run test -w web -- components/auth/role-guard.test.tsx components/app/app-header.test.tsx components/auth/login-form.test.tsx components/auth/register-form.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/app apps/web/components/auth apps/web/components/app apps/web/components/driver
git commit -m "feat(web): add role-aware routing and driver navigation"
```

---

### Task 10: First-Run Driver Onboarding

**Files:**
- Create: `apps/web/app/(driver)/layout.tsx`
- Create: `apps/web/app/(driver)/driver/page.tsx`
- Create: `apps/web/app/(driver)/driver/onboarding/page.tsx`
- Create: `apps/web/components/driver/onboarding-flow.tsx`
- Create: `apps/web/components/driver/onboarding-flow.test.tsx`

**Interfaces:**
- Consumes: `useDriverProfile`, `useCreateDriverProfile`, `useCreateVehicle`, `/drivers` and `/drivers/me/vehicle` API clients.
- Produces: `/driver/onboarding`, a two-step flow: license then vehicle, with a skip action after license creation. Reads an optional `?next=/driver/...` destination, accepts only known driver paths, and redirects there on completion or when an existing profile is detected.

- [ ] **Step 1: Write the failing tests**

`onboarding-flow.test.tsx`:
- Renders the read-only account name, email, and phone plus a license field.
- Submitting a license calls `createProfile({ licenseNumber: "LIC-123" })` and moves to the vehicle step.
- The vehicle step submits `{ make, model, color, plateNumber }` and pushes `/driver`.
- `"Skip for now"` pushes `/driver`.
- When the profile query already has a profile on initial mount, the flow replaces the route with `/driver`.
- With `?next=/driver/profile`, completion and the existing-profile redirect go to `/driver/profile`; an unsafe external `next` falls back to `/driver`.

Mock `next/navigation`, `useDriverProfile`, and the driver mutations.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/driver/onboarding-flow.test.tsx`
Expected: FAIL because the flow does not exist.

- [ ] **Step 3: Create the driver route layout and placeholder home**

`app/(driver)/layout.tsx` wraps children in the existing `AuthGuard` and `RoleGuard role="DRIVER" redirectTo="/"`. Render `AppHeader` and the `DriverBottomNav`.

Create a temporary `app/(driver)/driver/page.tsx` card that links to `/driver/onboarding`. Task 12 replaces this page with the real driver home. This keeps `/driver` navigable while the next tasks land.

- [ ] **Step 4: Implement the onboarding flow**

Use local state `step: "license" | "vehicle"`. Show the account details from `useAuthStore`. On license success, keep the new profile in the React Query cache so the flow can continue. On vehicle success or skip, `router.push(nextPath)`.

`page.tsx` reads `?next` with `useSearchParams`, accepts only paths that start with `/driver` and do not contain `//`, and passes the safe destination to `OnboardingFlow`. Use `/driver` as the fallback. Wrap the client content in `<Suspense>` so Next's static rendering does not fail on `useSearchParams`. When the profile query already has a profile on initial mount, replace with the safe destination too, so a driver sent here from `/driver/profile` returns there.

Use the existing `Input`, `Label`, `Button`, `Card`, `FormAlert`, and `FieldMessage` patterns. Do not create a separate design system.

- [ ] **Step 5: Run tests and typecheck**

Run: `npm run test -w web -- components/driver/onboarding-flow.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/app apps/web/components/driver
git commit -m "feat(web): add first-run driver onboarding"
```

---

### Task 11: Driver Shell, Profile Gate, and Location Context

**Files:**
- Create: `apps/web/components/driver/driver-profile-gate.tsx`
- Create: `apps/web/components/driver/driver-profile-gate.test.tsx`
- Create: `apps/web/components/driver/driver-location-context.tsx`
- Create: `apps/web/components/driver/driver-shell.tsx`
- Modify: `apps/web/app/(driver)/layout.tsx`

**Interfaces:**
- Consumes: `useDriverProfile`, `useActiveRide`, `useDriverLocationPublisher`.
- Produces:
  - `DriverShell({ children })` with the header, gate, location provider, content padding, and bottom nav.
  - `DriverLocationProvider` and `useDriverLocation()` returning `DriverLocationState` with `{ coordinates, status, error, updatedAt, lastSharedAt, refresh }`.
  - `DriverProfileGate({ children })`.

- [ ] **Step 1: Write the failing gate tests**

`driver-profile-gate.test.tsx`:
- Missing profile (`ApiError` code `DRIVER_PROFILE_NOT_FOUND`) on `/driver` calls `router.replace("/driver/onboarding?next=%2Fdriver")`.
- Missing profile on `/driver/profile` preserves the requested route in `next`.
- Missing profile on `/driver/onboarding` renders the children.
- Existing profile on `/driver/onboarding` renders the children; the onboarding flow owns its own initial redirect.
- A non-404 profile error renders a retry card and does not redirect.

Mock `useDriverProfile` and `next/navigation`.

- [ ] **Step 2: Run the failing test**

Run: `npm run test -w web -- components/driver/driver-profile-gate.test.tsx`
Expected: FAIL because the gate does not exist.

- [ ] **Step 3: Implement the gate**

Use `usePathname`. For the missing-profile error, redirect to `/driver/onboarding?next=${encodeURIComponent(pathname)}` only when the current path is not `/driver/onboarding`. While redirecting or loading, render `AuthLoading`. For other errors, render a card with `"Couldn't load your driver profile"` and a retry action that calls the query's `refetch`.

- [ ] **Step 4: Implement the location provider**

The provider runs `useDriverLocationPublisher`:
- `mode = "active"` when the active ride is `ACCEPTED` or `IN_PROGRESS`.
- `mode = "online"` when the profile is online and there is no active ride.
- Otherwise `"off"`.

Pass `locate = mode !== "off" || pathname === "/driver" || pathname.startsWith("/driver/ride")`, so `/driver` and `/driver/ride` request an initial fix even while offline, but other offline routes do not prompt for location. Sends updates only when mode is not `"off"`. Provide the context values through `DriverLocationContext`.

- [ ] **Step 5: Implement the shell**

`DriverShell` renders `AppHeader`, then `DriverProfileGate` wrapping `DriverLocationProvider` and the children inside a `<main className="pb-24 md:pb-0">`, then `DriverBottomNav`. Keep the provider inside the gate so it does not run before a driver profile exists. Do not add the offer surface yet; Task 13 owns it. The shell may call `useActiveRide` for the gate/location mode, but it must not render driver home content.

Update `app/(driver)/layout.tsx` to use `DriverShell` inside the auth/role guards.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm run test -w web -- components/driver/driver-profile-gate.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/components/driver apps/web/app/\(driver\)/layout.tsx
git commit -m "feat(web): add driver shell, profile gate, and location context"
```

---

### Task 12: Driver Home — Online Control, Location, and Map

**Files:**
- Create: `apps/web/components/driver/driver-status-card.tsx`
- Create: `apps/web/components/driver/driver-status-card.test.tsx`
- Create: `apps/web/components/driver/location-summary.tsx`
- Create: `apps/web/components/driver/location-summary.test.tsx`
- Create: `apps/web/hooks/use-location-label.ts`
- Modify: `apps/web/app/(driver)/driver/page.tsx`
- Modify: `apps/web/components/app/ride-map.tsx`

**Interfaces:**
- Consumes: `deriveDriverAvailability`, `useDriverLocation`, `useUpdateDriverStatus`, `useActiveRide`, `reverseGeocode`.
- Produces: Driver Home with status card, location summary, map, online/offline toggle, update-location action, waiting state, and active-ride resume card.
  - `DriverStatusCard({ availability, isUpdating, onToggle, onRetryLocation })`
  - `LocationSummary({ coordinates, updatedAt, status, onRefresh })`

- [ ] **Step 1: Write the failing component tests**

`driver-status-card.test.tsx`:
- `availability="vehicle-missing"` disables the toggle and links to `/driver/profile`.
- `availability="vehicle-pending"` explains that approval is required.
- `availability="location-denied"` shows a permission message and a retry action.
- `availability="offline"` shows `"Go online"`.
- `availability="online"` shows `"You're online"` and `"Waiting for nearby requests"`.
- `availability="on-ride"` shows `"On a ride"` and a link to `/driver/ride`; the offline toggle is disabled.

`location-summary.test.tsx`:
- Renders a reverse-geocoded address when available.
- Falls back to formatted coordinates when geocoding fails.
- Shows `"Updated Ns ago"` from the location timestamp.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/driver/driver-status-card.test.tsx components/driver/location-summary.test.tsx`
Expected: FAIL because the components do not exist.

- [ ] **Step 3: Implement the status card and location summary**

The status card receives `availability`, `isUpdating`, `onToggle`, and `onRetryLocation`. Use copy from the spec and existing card/signal treatments. The toggle is a real button with an accessible label. Never rely on colour alone; pair online/offline/approval states with text.

`useLocationLabel` uses React Query with key `["geocode", latitude, longitude]`, `queryFn: ({ signal }) => reverseGeocode(latitude, longitude, signal)`, and `staleTime: 5 * 60_000`. `LocationSummary` shows the address or coordinates, the relative update time, and `"Update location"`.

- [ ] **Step 4: Build Driver Home**

Replace the placeholder page with a client component that:
- Reads `profile` from `useDriverProfile`, `activeRide` from `useActiveRide`, and location context from `useDriverLocation`.
- Derives availability with `deriveDriverAvailability`.
- Calls `useUpdateDriverStatus` with `{ isOnline: true, isAvailable: true }` or `{ isOnline: false, isAvailable: false }`.
- Shows the active-ride resume card when a ride exists.
- Shows the waiting state when availability is `online`.
- Renders `RideMap` with `driverLocation={coordinates ?? profile.currentLocation}` and no pickup/dropoff.
- Shows a map-failure-safe layout: the map is one section, not a wrapper around the status/actions.

- [ ] **Step 5: Add driver-location support to `RideMap`**

Add optional `driverLocation?: MapCoordinates | null`. Create a separate marker ref/effect so driver movement never re-runs the pickup/dropoff fit effect. When there are no pickup/dropoff coordinates and a driver location first appears, ease to it once; do not recenter on every update. Use an `aria-label="Driver location"` marker with a dark fill and signal ring.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm run test -w web -- components/driver/driver-status-card.test.tsx components/driver/location-summary.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/\(driver\)/driver/page.tsx apps/web/components/driver apps/web/hooks/use-location-label.ts apps/web/components/app/ride-map.tsx
git commit -m "feat(web): add driver home status, location, and map"
```

---

### Task 13: Incoming Offer Flow and 15-Second Sheet

**Files:**
- Create: `apps/web/hooks/use-offer-flow.ts`
- Create: `apps/web/hooks/use-offer-flow.test.tsx`
- Create: `apps/web/components/driver/offer-countdown.tsx`
- Create: `apps/web/components/driver/offer-countdown.test.tsx`
- Create: `apps/web/components/driver/offer-sheet.tsx`
- Create: `apps/web/components/driver/offer-sheet.test.tsx`
- Create: `apps/web/components/driver/offer-surface.tsx`
- Modify: `apps/web/components/driver/driver-shell.tsx`

**Interfaces:**
- Consumes: `useNearbyRideRequests`, `ridesApi.openOffer`, `ridesApi.declineOffer`, `ridesApi.accept`, `useActiveRide`.
- Produces:
  - `useOfferFlow({ enabled, requests, onAccepted, onOpenChange }: { enabled: boolean; requests: RideRequestSummary[]; onAccepted: (ride: Ride) => void; onOpenChange?: (open: boolean) => void })` returning `{ offer: RideOfferWindow | null; error: string | null; isOpening: boolean; isAccepting: boolean; accept: () => void; reject: () => void; expire: () => void; retry: () => void }`.
  - `OfferCountdown({ expiresAt, onExpire, onTick? })`
  - `OfferSheet({ offer, isAccepting, error, onAccept, onReject, onExpire })`
  - `OfferSurface()` (no props; reads profile, active ride, and location context).

- [ ] **Step 1: Write the failing countdown test**

Use fake timers and an `expiresAt` five seconds in the future:

```tsx
it("counts down from the server deadline", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-05T10:00:00.000Z"));
  render(
    <OfferCountdown
      expiresAt="2026-11-05T10:00:05.000Z"
      onExpire={onExpire}
    />,
  );

  expect(screen.getByRole("timer")).toHaveTextContent("5");
  act(() => vi.advanceTimersByTime(5_000));
  expect(onExpire).toHaveBeenCalledTimes(1);
});
```

Add a test whose `expiresAt` is already in the past and expect `onExpire` immediately, once.

- [ ] **Step 2: Write the failing flow tests**

`use-offer-flow.test.tsx` with `renderHook` and a `QueryClientProvider`:
- With `enabled=false`, `openOffer` is not called.
- When enabled and a request is present, `openOffer(rideId)` is called once and the returned window becomes `offer`.
- After an `openOffer` failure, `retry()` calls `openOffer` again with the same ride id.
- `onOpenChange(true)` fires when the offer opens and `onOpenChange(false)` fires when it closes.
- `accept` calls `accept(rideId, { expectedFare: Number(offer.fare) })`, calls `onAccepted`, and clears the offer.
- Reject calls `declineOffer(rideId, "REJECTED")` and clears the offer.
- After rejecting, the same `rideId:fare` does not reopen from the stale cached request list; a changed fare can open.
- Expire calls `declineOffer(rideId, "EXPIRED")`.
- An accept rejection with `ApiError` code `RIDE_OFFER_CHANGED` clears the offer, exposes the error, and invalidates the requests query.

`offer-sheet.test.tsx`:
- Renders pickup, destination, distance to pickup, trip distance, duration, and fare.
- `role="dialog"`, an accessible name, and initial focus on Accept.
- Accept and Reject call the supplied callbacks.
- Escape calls `onReject`.
- Clicking the backdrop does not call `onReject`.
- Accept is disabled after the countdown reaches zero.

- [ ] **Step 3: Run the failing tests**

Run: `npm run test -w web -- hooks/use-offer-flow.test.tsx components/driver/offer-countdown.test.tsx components/driver/offer-sheet.test.tsx`
Expected: FAIL because the flow and components do not exist.

- [ ] **Step 4: Implement the countdown**

`OfferCountdown` computes `Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000))`, ticks every second, and calls `onExpire` exactly once when it reaches zero. It renders `role="timer"`, a numeric `Ns` label, and a progress bar. Respect reduced motion for any animation. Disable Accept at zero via a parent `isExpired` callback or by having `OfferSheet` own the same countdown state.

Use the server's `expiresAt`. Do not compute a fresh 15-second deadline in the browser.

- [ ] **Step 5: Implement `useOfferFlow`**

State machine:
- `offer: RideOfferWindow | null`
- `error: string | null`
- `pendingRideId: string | null`
- `isOpening`, `isAccepting`
- A suppressed-key set of `rideId:fare` values resolved or failed in this tab.

When enabled, requests are non-empty, no offer is open, no open request is in flight, and the first request's `rideId:estimatedFare` key is not suppressed, call `openOffer(requests[0].rideId)` and remember that ride id. On success clear `pendingRideId`, call `onOpenChange(true)`, and set `offer`. On failure, keep `pendingRideId`, set an error, and leave the offer null.

`retry` calls `openOffer(pendingRideId)` again when one is remembered. This matters because the server may have recorded the offer even when the response was lost; the ride is then suppressed from the nearby list, but the idempotent open call can still recover its deadline.

`accept` calls `ridesApi.accept` with the displayed fare. On success, set the active-ride cache, invalidate driver/ride queries, clear the offer, call `onOpenChange(false)`, and call `onAccepted(ride)`. On failure, clear the offer, call `onOpenChange(false)`, and invalidate requests when the error is `RIDE_OFFER_CHANGED`, `RIDE_OFFER_EXPIRED`, `RIDE_OFFER_UNAVAILABLE`, or `RIDE_NOT_AVAILABLE`.

`reject` and `expire` call `declineOffer`, suppress the current `rideId:fare` key, clear the offer, and call `onOpenChange(false)`. Suppression prevents a stale cached request from immediately reopening before the next poll; a changed fare has a different key and can open normally. While an offer is open, ignore incoming request poll results; do not open a second offer and do not let a changed request list replace the sheet.

- [ ] **Step 6: Implement the offer sheet and surface**

Add `OfferSheet` as a labelled modal. Use a small focus trap: store the previously focused element, focus Accept on mount, cycle Tab within the dialog, handle Escape as Reject, restore focus on close, and do not close on backdrop click. Include a visible close control that also acts as Reject. Announce the dialog and use `role="timer"` for the countdown. Show an inline error area for failures.

Mount `<OfferSurface />` inside `DriverShell` so offers can appear over `/driver` and `/driver/profile`. `OfferSurface` keeps an `offerOpen` state callback from `useOfferFlow`. It reads the profile, active ride, and location context, then calls `useNearbyRideRequests` with `enabled = profile.isOnline && profile.isAvailable && !activeRide && Boolean(coordinates) && !offerOpen`. It passes `requestsQuery.data?.data ?? []` to `useOfferFlow` and renders `OfferSheet`. On accepted, `router.push("/driver/ride")`.

When `useOfferFlow` exposes an error and no offer is open, render a small non-blocking alert above the page content with the message and a retry action. Retry calls `flow.retry()` when a pending ride id exists, then invalidates the requests query. If the offer-window request failed, no countdown or Accept control is shown; the next poll (or retry) can try again.

- [ ] **Step 7: Run tests and typecheck**

Run: `npm run test -w web -- hooks/use-offer-flow.test.tsx components/driver/offer-countdown.test.tsx components/driver/offer-sheet.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/hooks/use-offer-flow.ts apps/web/hooks/use-offer-flow.test.tsx apps/web/components/driver apps/web/components/driver/driver-shell.tsx
git commit -m "feat(web): add incoming ride offer flow"
```

---

### Task 14: Driver Profile and Vehicle Settings

**Files:**
- Create: `apps/web/app/(driver)/driver/profile/page.tsx`
- Create: `apps/web/components/driver/license-editor.tsx`
- Create: `apps/web/components/driver/vehicle-approval-badge.tsx`
- Create: `apps/web/components/driver/vehicle-editor.tsx`
- Create: `apps/web/components/driver/driver-profile.test.tsx`

**Interfaces:**
- Consumes: `useDriverProfile`, `useUpdateDriverLicense`, `useCreateVehicle`, `useUpdateVehicle`.
- Produces: `/driver/profile` with read-only personal info, editable license, vehicle add/edit, and approval status.

- [ ] **Step 1: Write the failing tests**

`driver-profile.test.tsx`:
- Renders full name, email, phone, and license number.
- Saving a changed license calls `updateLicense({ licenseNumber: "LIC-999" })`.
- A missing vehicle shows `"Add vehicle"` and submits the vehicle form.
- An existing `APPROVED` vehicle shows `"Approved"`.
- `PENDING` shows `"Under review"` and an explanation that going online is blocked.
- `REJECTED` shows `"Needs attention"`.
- The edit form contains the warning that saving resets approval to `PENDING` and takes the driver offline.
- A `DRIVER_HAS_ACTIVE_RIDE` error is shown in place.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/driver/driver-profile.test.tsx`
Expected: FAIL because the page and components do not exist.

- [ ] **Step 3: Implement the profile page**

Use the existing `Card` section rhythm and `initials` helper. Personal info is read-only. License editing uses an inline edit/save/cancel state with validation and server errors. Vehicle create/edit uses the existing four fields; no delete action. Show the approval badge as text plus colour. Do not add a dev-approve control.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm run test -w web -- components/driver/driver-profile.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/\(driver\)/driver/profile apps/web/components/driver
git commit -m "feat(web): add driver profile and vehicle settings"
```

---

### Task 15: Active Ride — Arrival, Start, Completion, and Location Sharing

**Files:**
- Create: `apps/web/app/(driver)/driver/ride/page.tsx`
- Create: `apps/web/components/driver/active-drive.tsx`
- Create: `apps/web/components/driver/ride-progress.tsx`
- Create: `apps/web/components/driver/complete-ride-sheet.tsx`
- Create: `apps/web/components/driver/completion-receipt.tsx`
- Create: `apps/web/components/driver/active-drive.test.tsx`

**Interfaces:**
- Consumes: `useActiveRide`, `useArriveRide`, `useStartRide`, `useCompleteRide`, `useDriverLocation`, `RideMap`.
- Produces: `/driver/ride` with empty, accepted, arrived, in-progress, completed-receipt, and cancelled-notice states.
  - `ActiveDrive({ ride }: { ride: Ride })` owns ride actions, the completion sheet, and the receipt.
  - `RideProgress({ ride })`
  - `CompleteRideSheet({ ride, open, isSubmitting, error, onSubmit, onClose })`
  - `CompletionReceipt({ result, onDone }: { result: RideCompletionResponse; onDone: () => void })`

- [ ] **Step 1: Write the failing tests**

`active-drive.test.tsx`:
- No ride shows the empty state and a link to `/driver`.
- `ACCEPTED` shows `"Heading to pickup"`, Navigate, Mark as arrived, and no Start button.
- `ACCEPTED` with `arrivedAt` shows `"At pickup"` and Start as the primary action.
- Clicking Mark as arrived calls `arriveRide(rideId)`.
- Clicking Start after arrival calls `startRide(rideId)`.
- `IN_PROGRESS` shows `"On the way"` and Complete ride.
- Opening Complete prefills distance from `estimatedDistance` and duration from elapsed minutes since `startedAt`, minimum 1.
- Submitting the completion form calls `completeRide(rideId, { actualDistance, actualDuration })`.
- A completed response renders the receipt with final fare, commission, driver earnings, `PENDING`, and a button to `/driver`.
- A location error renders `"Rider can't see your live location"` but does not disable Start or Complete.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/driver/active-drive.test.tsx`
Expected: FAIL because the active ride UI does not exist.

- [ ] **Step 3: Implement the page and state machine**

The page reads the active ride. If it is null, show the empty state. If it disappears after a ride was previously shown, show `"This ride was cancelled"` briefly. Use local state for the completion receipt so the completed response survives until the driver leaves the page.

- [ ] **Step 4: Implement the ride actions**

- Navigate opens `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>` in a new tab.
- Mark as arrived calls `arriveRide` and refreshes the active ride.
- Start is enabled only when `ride.status === "ACCEPTED" && ride.arrivedAt !== null`.
- Complete opens a sheet with editable distance (two decimals) and duration (integer minutes). Prefill distance from `estimatedDistance` and duration from `Math.max(1, Math.ceil((Date.now() - new Date(startedAt).getTime()) / 60_000))`.
- After completion, render the receipt from the mutation response.
- On mobile, put the current primary action in a sticky bottom action area with safe-area padding; on desktop, keep the actions in the ride card.

- [ ] **Step 5: Add progress and location status**

`RideProgress` renders a vertical Heading to pickup → Arrived → In progress → Complete timeline with text labels. Render `RideMap` with `pickup={ride.pickup}`, `dropoff={ride.dropoff}`, and `driverLocation` from `useDriverLocation`, then display:
- `"Sharing live location"` with the last shared time when location is available and recent.
- `"Rider can't see your live location"` with a retry when denied or unavailable.
Do not block ride actions on location failure.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm run test -w web -- components/driver/active-drive.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/\(driver\)/driver/ride apps/web/components/driver
git commit -m "feat(web): add driver active ride experience"
```

---

### Task 16: Rider Live Driver Location

**Files:**
- Modify: `apps/web/app/(app)/(rider)/page.tsx`
- Modify: `apps/web/components/app/active-ride-card.tsx`
- Create: `apps/web/components/app/driver-location-status.tsx`
- Create: `apps/web/components/app/driver-location-status.test.tsx`
- Modify: `apps/web/components/app/ride-map.tsx`
- Add tests to: `apps/web/components/app/active-ride-card.test.tsx` (create if absent)
- Add tests to: `apps/web/hooks/use-rides.test.tsx` (create if absent)

**Interfaces:**
- Consumes: `useRiderDriverLocation`, `ridesApi.driverLocation`, `Ride.arrivedAt`.
- Produces: rider active ride shows the driver's live marker, a freshness label, the arrived copy, and no location outside `ACCEPTED`/`IN_PROGRESS`.

- [ ] **Step 1: Write the failing tests**

`driver-location-status.test.tsx`:
- No location shows `"Waiting for driver location"`.
- A location updated 2 seconds ago shows `"Updated 2s ago"` and a live indicator.
- A location updated 31 seconds ago shows the stale warning.
- A query error shows `"Driver location is unavailable"` without removing the ride card.

`active-ride-card.test.tsx`:
- An `ACCEPTED` ride with `arrivedAt` set shows `"Your driver has arrived"`.
- An `ACCEPTED` ride without `arrivedAt` keeps the existing on-the-way copy.

`use-rides.test.tsx`:
- `useRiderDriverLocation` does not call the API for `REQUESTED` or `COMPLETED` rides.
- It calls the API for `ACCEPTED` and `IN_PROGRESS` rides.
- It returns `location: null` for a completed ride even when the driver-location query cache holds an old location.

- [ ] **Step 2: Run the failing tests**

Run: `npm run test -w web -- components/app/driver-location-status.test.tsx components/app/active-ride-card.test.tsx hooks/use-rides.test.tsx`
Expected: FAIL because the live location display and arrived copy do not exist.

- [ ] **Step 3: Wire the rider home**

In the rider home page, call `useRiderDriverLocation(activeRide)`. Gate the rendered value on the current ride status: pass `driverLocationQuery.data?.location ?? null` to `RideMap` and render `DriverLocationStatus` only when the ride is `ACCEPTED` or `IN_PROGRESS`. Keep the existing active ride card, map, and booking flow intact.

- [ ] **Step 4: Update the active ride copy**

In `ActiveRideCard`, change `statusDescription` so an `ACCEPTED` ride with `arrivedAt` returns `"Your driver has arrived."`. Keep the driver details and live-location status visible.

- [ ] **Step 5: Update the map marker and freshness label**

`RideMap`'s `driverLocation` marker must move without re-fitting the map. Fit once when the ride becomes active; afterward only update the marker's position. `DriverLocationStatus` ticks each second, computes the age from `updatedAt`, and shows:
- `"Waiting for driver location"` when null.
- `"Updated Ns ago"` and a live dot when under 30 seconds.
- A `"Location may be stale"` warning when 30 seconds or older.
- A quiet unavailable message on query failure.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm run test -w web -- components/app/driver-location-status.test.tsx components/app/active-ride-card.test.tsx hooks/use-rides.test.tsx`
Run: `npm run typecheck -w web`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/\(app\)/\(rider\)/page.tsx apps/web/components/app apps/web/hooks/use-rides.ts apps/web/hooks/use-rides.test.tsx
git commit -m "feat(web): show live driver location to riders"
```

---

### Task 17: API Documentation and Full Verification

**Files:**
- Modify: `docs/API.md`
- Modify: `docs/openapi.yml`

**Interfaces:**
- Consumes: all endpoints and fields from Tasks 1–6.
- Produces: updated API reference and OpenAPI contract.

- [ ] **Step 1: Update `docs/API.md`**

Add the new endpoints to the endpoint table and add sections covering:
- `POST /rides/:rideId/offer` with `{ fare, shownAt, expiresAt }`
- `POST /rides/:rideId/decline` with `{ reason }`
- `POST /rides/:rideId/accept` with optional `{ expectedFare }`
- `POST /rides/:rideId/arrive`
- `GET /rides/:rideId/driver-location`
- `Ride.arrivedAt`
- `RideOffer` model, unique constraint, and fare-change suppression
- Error codes `RIDE_OFFER_EXPIRED`, `RIDE_OFFER_UNAVAILABLE`, `RIDE_OFFER_CHANGED`, `ARRIVAL_REQUIRED`

Mark the endpoints as implemented, matching the existing rider-booking documentation style.

- [ ] **Step 2: Update `docs/openapi.yml`**

Add the paths, request bodies, response schemas, `arrivedAt`, `RideOfferWindow`, and `DriverLocationResponse`. Reuse the existing schema/component style.

- [ ] **Step 3: Run the full automated verification**

Run:
```bash
npm run test -w api
npm run test -w web
npm run typecheck -w api
npm run typecheck -w web
```
Expected: all tests and typechecks pass.

- [ ] **Step 4: Run the manual two-session check**

Start the API and web app with the repository's normal commands. In separate browser sessions:
1. Register a driver, complete onboarding, add a vehicle, and approve it with the existing development endpoint.
2. Go online, register a rider, create a ride, and confirm the driver receives a 15-second offer.
3. Accept, confirm the rider sees the driver marker, mark arrived, confirm the rider sees the arrived copy, start, complete, and confirm the rider sees completion and the payment is `PENDING`.
4. Reject another offer, refresh the driver, confirm it stays hidden, change the rider fare, and confirm it reappears with a fresh 15-second window.
5. Deny browser location and confirm the driver sees the permission state, cannot go online, but an already active ride remains startable/completable.
6. Block map tiles and confirm the offer sheet, status card, and ride actions still work.

- [ ] **Step 5: Commit**

```bash
git add docs/API.md docs/openapi.yml
git commit -m "docs(api): document driver offers, arrival, and live location"
```
