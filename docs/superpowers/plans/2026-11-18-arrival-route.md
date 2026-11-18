# Driver Arrival Route Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a real in-app route from the driver's live position to the pickup while a ride is `ACCEPTED` and before arrival.

**Architecture:** Add a driver-only API endpoint that resolves the current driver position to the ride pickup through the existing OSRM-backed `RoutingService`. The web app polls that endpoint only during the arrival phase, renders the geometry as a second distinct line on `RideMap`, and keeps the persisted pickup→dropoff route visible. The external Navigate link gains an explicit origin.

**Tech Stack:** NestJS, Zod, Prisma/Postgres, existing OSRM routing adapter, React Query, MapLibre, Vitest/Jest.

**Spec:** `docs/superpowers/specs/2026-11-04-driver-web-experience-design.md` plus the user's correction on 2026-11-18: "there is still no route from driver location to pickup for the arriving status of ride."

## Global Constraints

- Postgres is authoritative; no new client-side routing source.
- The accepted-ride trip route must remain unchanged; arrival geometry is additional, not a replacement.
- Do not refit the map on every location heartbeat; only when the arrival route first appears or its geometry materially changes.
- Driver location is sensitive: the endpoint must be driver-only and must verify the ride belongs to the authenticated driver.
- If routing fails, the map keeps the last good arrival route and the external Navigate link still works.
- No route is requested or rendered after arrival or once the ride is `IN_PROGRESS`.

## Review Focus

- A driver requests the arrival route for someone else's ride → 403/404 and no geometry.
- Accepted ride with no live location → no arrival route, no crash.
- Driver moves while accepted → route refreshes but map does not jitter.
- Driver marks arrived → polling stops and arrival line disappears.
- OSRM failure → previous route retained, no unhandled error.

---

### Task 1: Driver arrival-route API

**Files:**
- Modify: `apps/api/src/rides/dto/ride.schemas.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.types.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`
- Test: `apps/api/test/rides/rides.controller.spec.ts`

**Interfaces:**
- Consumes: `RoutingService.route(pickup, dropoff): Promise<FareEstimate>` and `PrismaService.ride`.
- Produces: `POST /rides/:rideId/arrival-route` with body `{ latitude: number, longitude: number }`, returning `{ route: RouteGeometry | null }`.
- Produces: `RidesService.getArrivalRoute(rideId: string, driverId: string, location: MapCoordinates): Promise<{ route: RouteGeometry | null }>`.

- [ ] **Step 1: Write failing tests for ownership/status and successful geometry**
  - Driver assigned + `ACCEPTED` + valid coordinates returns the route from coordinates to `ride.pickup`.
  - Ride belonging to another driver is rejected.
  - Non-`ACCEPTED` ride returns `{ route: null }`.

- [ ] **Step 2: Run the focused Jest tests and verify they fail**

- [ ] **Step 3: Implement schema, controller route, and service method**
  - Validate body with Zod; guard with `@Roles("DRIVER")`.
  - Reuse `RoutingService.route` with synthetic pickup/dropoff `{ latitude, longitude, address }`.

- [ ] **Step 4: Run the focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/rides apps/api/test/rides && git commit -m "feat(api): add driver arrival route endpoint"
```

### Task 2: Web hook and API client

**Files:**
- Modify: `apps/web/lib/rides-api.ts`
- Modify: `apps/web/hooks/use-rides.ts`
- Test: `apps/web/hooks/use-rides.test.tsx`

**Interfaces:**
- Consumes: `POST /rides/:rideId/arrival-route`.
- Produces: `useArrivalRoute(ride: Ride | null, location: MapCoordinates | null): UseQueryResult<{ route: RouteGeometry | null }>`.

- [ ] **Step 1: Write failing hook tests**
  - Query enabled only for `ACCEPTED` rides with no `arrivedAt` and a location.
  - Query key changes only after the driver moves at least 50 metres.

- [ ] **Step 2: Run focused Vitest tests and verify they fail**

- [ ] **Step 3: Implement the API client method and hook**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/rides-api.ts apps/web/hooks/use-rides.ts apps/web/hooks/use-rides.test.tsx && git commit -m "feat(web): poll driver arrival route"
```

### Task 3: Render the arrival line and wire ActiveDrive

**Files:**
- Modify: `apps/web/components/app/ride-map.tsx`
- Modify: `apps/web/components/app/ride-map.test.tsx`
- Modify: `apps/web/components/driver/active-drive.tsx`
- Modify: `apps/web/components/driver/active-drive.test.tsx`
- Modify: `apps/web/lib/map-route.ts`
- Modify: `apps/web/lib/map-route.test.ts`

**Interfaces:**
- Consumes: `useArrivalRoute`.
- Produces: `RideMap` prop `arrivalRoute?: RouteGeometry | null`, rendered as a second GeoJSON source with distinct dashed styling and included in fit bounds once.

- [ ] **Step 1: Write failing tests**
  - `RideMap` adds an arrival source/layer and sets its data from `arrivalRoute`.
  - Arrival route key changes when arrival geometry changes.
  - `ActiveDrive` passes `arrivalRoute` and an explicit `origin` in the Navigate URL while `ACCEPTED`.
  - No arrival query is rendered after `arrivedAt`.

- [ ] **Step 2: Run focused web tests and verify they fail**

- [ ] **Step 3: Implement second route layer, key helper, and ActiveDrive wiring**

- [ ] **Step 4: Run focused tests and verify they pass**

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/app/ride-map.tsx apps/web/components/app/ride-map.test.tsx apps/web/components/driver/active-drive.tsx apps/web/components/driver/active-drive.test.tsx apps/web/lib/map-route.ts apps/web/lib/map-route.test.ts && git commit -m "feat(web): draw driver arrival route"
```

### Task 4: Verification and docs

**Files:**
- Modify: `docs/API.md`
- Modify: `docs/openapi.yml`

- [ ] **Step 1: Run full API and web test suites, typechecks, and web build**

- [ ] **Step 2: Document the endpoint and map behavior**

- [ ] **Step 3: Commit**

```bash
git add docs/API.md docs/openapi.yml && git commit -m "docs: document driver arrival route"
```
