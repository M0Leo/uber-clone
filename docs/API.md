# API Reference

This is the API-first contract for the NestJS API in [`apps/api`](../apps/api).
It has two parts:

- **Implemented** — authentication, profile management,
  the driver workspace (profile, status, heartbeat, location, current offer,
  nearby requests, ride history, earnings, and ratings), vehicle
  registration/management, rider fare estimates, ride requests, fare updates,
  cancellation, ride details, active-ride lookup with dispatch state, rider
  ride history,
  Redis GEO sequential dispatch, the driver accept/arrive/start/complete
  lifecycle, cash settlement on completion, Stripe PaymentIntents with signed
  idempotent webhooks, destination charges to onboarded Connect drivers, a
  transactional outbox for post-payment jobs, Connect payout onboarding, rider
  polling of the assigned driver's live location, nearby-driver visibility while
  matching, ride ratings, and the Socket.IO realtime contract.
- **Planned** — ride tracking/ETA, payment history/confirmation/cash
  acknowledgement/refunds, and administration. These endpoints are the
  implementation backlog.

Each endpoint lists its role, request/response contract, state transitions, and
any Prisma fields it needs. Schema gaps are collected in
[Required schema changes](#required-schema-changes).

- **Base URL:** `http://localhost:4000` (`PORT` overrides, default `4000`)
- **Content type:** `application/json`
- **CORS:** allows `WEB_ORIGIN` (default `http://localhost:3000`) with credentials
- **Database:** PostgreSQL, accessed through Prisma 7 (`@prisma/adapter-pg`)
- **OpenAPI:** [`openapi.yml`](openapi.yml) — import into Bruno, Postman, Insomnia, or Swagger UI

## Contents

- [Authentication](#authentication)
- [Errors](#errors)
- [Endpoint summary](#endpoint-summary)
- [Dispatch and presence](#dispatch-and-presence)
- [Implemented endpoints](#implemented-endpoints)
- [Data model (Prisma)](#data-model-prisma)
- [Target API contract](#target-api-contract)
  - [API conventions](#api-conventions)
  - [Shared response objects](#shared-response-objects)
  - [Endpoint catalogue](#endpoint-catalogue)
  - [Drivers](#drivers)
  - [Vehicles](#vehicles)
  - [Rides](#rides)
  - [Payments](#payments)
  - [Ratings](#ratings)
  - [Admin](#admin)
  - [Ride and payment state machines](#ride-and-payment-state-machines)
  - [Realtime contract](#realtime-contract)
- [Required schema changes](#required-schema-changes)
- [Open decisions](#open-decisions)
- [Implementation status](#implementation-status)
- [Configuration](#configuration)
- [Known caveats](#known-caveats)

---

## Authentication

The API uses a pair of JWTs:

| Token | Transport | Lifetime (default) | Secret |
| --- | --- | --- | --- |
| Access token | `Authorization: Bearer <token>` header | `15m` (`JWT_ACCESS_EXPIRES_IN`) | `JWT_SECRET` |
| Refresh token | `refreshToken` httpOnly cookie, or request body | `7d` (`JWT_REFRESH_EXPIRES_IN`) | `JWT_REFRESH_SECRET` |

Access-token payload:

```json
{
  "sub": "<user id>",
  "email": "rider@example.com",
  "role": "RIDER",
  "type": "access"
}
```

Refresh-token payload is the same plus `"type": "refresh"` and a unique `jti`.

### Refresh cookie

On register, login, and refresh the API sets:

```http
Set-Cookie: refreshToken=<jwt>; Max-Age=604800; Path=/auth; HttpOnly; SameSite=Lax
```

- `Secure` is added when `NODE_ENV=production`.
- `Path=/auth` means the cookie is only sent to `/auth/*` routes.
- `JWT_REFRESH_COOKIE_MAX_AGE_MS` overrides the cookie `Max-Age` (default 7 days).
- The cookie is read in preference to a body `refreshToken`, which supports
  native/mobile clients that cannot use cookies.

### Default protection

Every route requires a valid access token unless it is marked `@Public()`.
Missing, malformed, or expired access tokens return `401`.

### Refresh-token rotation and revocation

Each user stores an Argon2id hash of their single current refresh token.

- Refreshing issues a new access/refresh pair and replaces the stored hash, so
  the previous refresh token stops working.
- Presenting an old (already rotated) refresh token revokes the stored hash,
  invalidating the active session.
- Logging out, changing the password, and password changes clear the stored
  hash. Changing the password therefore signs the user out everywhere.

---

## Errors

NestJS's standard error envelope is used:

```json
{
  "statusCode": 401,
  "message": "Authentication required",
  "error": "Unauthorized"
}
```

Validation failures are produced by the Zod pipe and include field-level
details:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "errors": [
    { "path": "email", "message": "Enter a valid email address" },
    { "path": "password", "message": "Password must contain at least one number" }
  ]
}
```

| Status | Meaning in this API |
| --- | --- |
| `400 Bad Request` | Body/query failed Zod validation; incorrect current password; invalid UUID parameter |
| `401 Unauthorized` | Missing/invalid access token; invalid credentials; invalid, expired, or revoked refresh token |
| `403 Forbidden` | Authenticated but role is not allowed (roles guard) |
| `404 Not Found` | User, driver profile, ride, offer, or other addressed resource no longer exists |
| `409 Conflict` | Email/phone already registered; driver profile already exists; driver is offline/busy/has an active ride; ride or offer state changed; fare changed; invalid ride transition |
| `500 Internal Server Error` | Unexpected database/server failure |

---

## Endpoint summary

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Health check |
| `POST` | `/auth/register` | Public | Create an account and start a session |
| `POST` | `/auth/login` | Public | Authenticate and start a session |
| `POST` | `/auth/refresh` | Public | Rotate the token pair |
| `POST` | `/auth/logout` | Public | Revoke the session and clear the cookie |
| `GET` | `/auth/me` | Bearer | Get the current user's profile |
| `PATCH` | `/auth/me` | Bearer | Update the current user's profile |
| `POST` | `/auth/change-password` | Bearer | Change password and revoke all sessions |
| `POST` | `/drivers` | `DRIVER` | Create own driver profile |
| `GET` | `/drivers/me` | `DRIVER` | Get own driver profile |
| `PATCH` | `/drivers/me` | `DRIVER` | Update own driver profile |
| `PATCH` | `/drivers/me/status` | `DRIVER` | Go online/offline and available/unavailable (optionally with coordinates) |
| `PUT` | `/drivers/me/location` | `DRIVER` | Publish current location, refresh heartbeat, and update the global GEO index |
| `POST` | `/drivers/me/heartbeat` | `DRIVER` | Refresh `lastHeartbeatAt` |
| `GET` | `/drivers/me/offer` | `DRIVER` | Read the current 15-second offer |
| `GET` | `/drivers/me/ride-requests` | `DRIVER` | List nearby open ride requests |
| `GET` | `/drivers/me/rides` | `DRIVER` | Own ride history |
| `GET` | `/drivers/me/earnings` | `DRIVER` | Earnings summary |
| `GET` | `/drivers/me/ratings` | `DRIVER` | Ratings received |
| `POST` | `/drivers/me/vehicle` | `DRIVER` | Register a vehicle |
| `GET` | `/drivers/me/vehicle` | `DRIVER` | Get own vehicle |
| `PATCH` | `/drivers/me/vehicle` | `DRIVER` | Update own vehicle |
| `DELETE` | `/drivers/me/vehicle` | `DRIVER` | Remove own vehicle |
| `GET` | `/drivers/:driverId` | Bearer | Public driver profile |
| `GET` | `/drivers/:driverId/ratings` | Bearer | Public driver ratings |
| `POST` | `/rides/estimate` | `RIDER` | Estimate fare, distance, and duration |
| `POST` | `/rides` | `RIDER` | Request a ride |
| `GET` | `/rides` | `RIDER` | Paginated rider ride history |
| `GET` | `/rides/active` | `RIDER`/`DRIVER` | Get the current active ride |
| `GET` | `/rides/:rideId` | Bearer | Get ride details as a participant or admin |
| `POST` | `/rides/:rideId/rating` | `RIDER` | Rate the driver after completion |
| `GET` | `/rides/:rideId/rating` | Bearer | Get the ride rating as a participant or admin |
| `PATCH` | `/rides/:rideId/fare` | `RIDER` | Update the offered fare while searching |
| `POST` | `/rides/:rideId/cancel` | `RIDER` | Cancel an unstarted ride |
| `POST` | `/rides/:rideId/retry-dispatch` | `RIDER` | Force an immediate dispatch attempt |
| `POST` | `/rides/:rideId/decline` | `DRIVER` | Decline or expire the current ride offer |
| `POST` | `/rides/:rideId/accept` | `DRIVER` | Accept a ride |
| `POST` | `/rides/:rideId/arrive` | `DRIVER` | Mark arrival at pickup |
| `POST` | `/rides/:rideId/arrival-route` | `DRIVER` | Route from the driver's live location to pickup |
| `POST` | `/rides/:rideId/start` | `DRIVER` | Start the trip |
| `POST` | `/rides/:rideId/complete` | `DRIVER` | Complete the trip and settle payment |
| `GET` | `/rides/:rideId/driver-location` | `RIDER` | Poll the assigned driver's live location |
| `GET` | `/rides/:rideId/nearby-drivers` | `RIDER` | List available drivers near the pickup while searching |

> "Public" routes still accept and ignore an access token. "Bearer" routes
> require `Authorization: Bearer <accessToken>`.

---

## Dispatch and presence

### Global 3 km search

Dispatch is not city-scoped. Any valid pickup coordinate is accepted; the only
geographic rule is the 3 km radius. `DriverLocationService` maintains one
global Redis GEO set, `drivers:locations`.

- Candidates come from `GEOSEARCH drivers:locations FROMLONLAT ... BYRADIUS 3
  km ASC COUNT 25 WITHDIST`.
- Postgres filters candidates by `status = IDLE`, `isOnline = true`,
  `isAvailable = true`, `lastHeartbeatAt` within 30 seconds, an `APPROVED`
  vehicle, and no unresolved `RideOffer`.
- Drivers with any prior `RideOffer` for the ride are excluded, even if that
  offer was rejected or expired.
- Unrated drivers are eligible; there is no rating threshold.
- Vehicle-type filtering is deferred. The only vehicle gate is `APPROVED`.

### Driver status

Persisted `Driver.status` is `OFFLINE | IDLE | BUSY`. There is no `OFFERED`
status. A driver remains `IDLE` while holding a 15-second offer and becomes
`BUSY` only on accept.

| Status | Where | Meaning |
| --- | --- | --- |
| `OFFLINE` | Postgres | Not receiving dispatch; not in GEO |
| `IDLE` | Postgres + Redis | Online, available, in the global GEO set |
| `BUSY` | Postgres | On an active ride or unavailable; not in GEO |

`isOnline` and `isAvailable` remain in the database for backward compatibility.
They are projections of `status`: `isOnline = status !== "OFFLINE"` and
`isAvailable = status === "IDLE"` in API responses. A driver with an active
`ACCEPTED` or `IN_PROGRESS` ride is always `BUSY`.

### Heartbeat and freshness

The driver app sends `POST /drivers/me/heartbeat` every **10 seconds** while
online or on an active ride. The heartbeat updates `Driver.lastHeartbeatAt`.
A driver is stale when it is older than **30 seconds**.

`PUT /drivers/me/location` updates coordinates, `lastLocationUpdate`, and
`lastHeartbeatAt`; it is not a substitute for the heartbeat. The scheduler's
driver sweep (every 10 ticks, about every 10 seconds):

- marks a non-busy driver with a stale heartbeat or no coordinates `OFFLINE`,
  removes it from GEO, resolves any live offer, and retries that offer's ride;
- restores `BUSY` for a driver with an active ride;
- repairs an orphaned `BUSY` driver back to `IDLE` when it has a fresh
  heartbeat and no active ride;
- re-adds `IDLE` drivers with fresh heartbeats and coordinates to GEO.

### Redis keys

| Key | Type | TTL | Purpose |
| --- | --- | --- | --- |
| `drivers:locations` | GEO set | none | Global driver locations; used by `GEOSEARCH` |
| Socket.IO adapter keys | managed by Socket.IO | managed | Cross-instance realtime rooms |

Postgres is the final authority for driver status, offers, rides, acceptance,
and expiry. Redis is only the location index and realtime adapter.

### Sequential offer lifecycle

1. The rider creates a ride (`REQUESTED`). Initial dispatch runs after commit,
   and the scheduler recovers any interrupted `REQUESTED` ride within
   `RIDE_REQUEST_TTL_SECONDS`.
2. Dispatch requires the ride to be `REQUESTED` and unassigned; any active
   unexpired offer means the ride is already being offered.
3. Candidates are read from `drivers:locations` with
   `GEOSEARCH ... BYRADIUS 3 km ASC`, capped at 25. Postgres then verifies
   `IDLE`, `isOnline`, `isAvailable`, fresh `lastHeartbeatAt`, an `APPROVED`
   vehicle, and no live offer.
4. Drivers with a recent prior `RideOffer` at the same fare are skipped. A prior
   offer becomes eligible again after a 60-second cooldown, or immediately when
   the rider raises the fare; in that case the existing row is renewed with the
   new fare instead of inserting a duplicate. The first eligible candidate gets
   an offer, and concurrent inserts advance to the next candidate.
5. The dispatcher emits `ride:offer` after the insert or renewal. The offer is
   valid for 15 seconds (`OFFER_TTL_MS`).
6. Only one offer per ride is active. Accept, reject, timeout, fare change,
   ride cancellation, or driver offline resolves it; the scheduler then offers
   the ride to the next candidate on a later tick.
7. When no eligible candidate remains, `dispatchExhaustedAt` is refreshed as a
   5-second retry timestamp and the ride stays `REQUESTED`. No rider event is
   emitted; the scheduler keeps trying as drivers come online.

The former `POST /rides/:rideId/offer` route has been removed. Drivers no longer
open offers themselves; the dispatcher creates them and drivers read the current
offer through `GET /drivers/me/offer` or the `ride:offer` event.

### Atomic reservation and uniqueness

Accepting a ride is a single Prisma transaction with conditional updates for the
driver (`status = IDLE -> BUSY` and fresh heartbeat), the ride
(`REQUESTED, driverId = null -> ACCEPTED`), and the offer
(`resolution = null -> ACCEPTED`). If any conditional update affects zero rows,
the transaction rolls back. No Redis lock is used.

Postgres also enforces these partial unique indexes as a final backstop:

| Index | Guarantee |
| --- | --- |
| `RideOffer_one_active_per_ride` | At most one unresolved offer per ride |
| `RideOffer_one_active_per_driver` | At most one unresolved offer per driver |
| `Ride_one_active_per_driver` | At most one `ACCEPTED`/`IN_PROGRESS` ride per driver |

### Scheduler and recovery

`DispatchScheduler` runs about once per second. It expires overdue offers,
resolves offers for rides that stopped searching, recovers `REQUESTED` rides
within the request TTL, and reconciles driver status/heartbeat with the GEO
index every 10 ticks. Each step is best-effort and isolated; one failure does
not stop the other recovery steps. Postgres is authoritative after a Redis
failure, and the scheduler repairs stale GEO membership.

### Realtime summary

Socket.IO uses namespace `/realtime`, authenticated with the access token in
`auth.token` (or a Bearer handshake header). Sockets join `rider:<userId>` and,
for drivers, `driver:<driverId>`. The server emits `ride:offer`,
`offer:closed`, `ride:searching`, and `ride:updated`.
REST remains authoritative and polling fallbacks stay available. The full event
table is in [Realtime contract](#realtime-contract).

### Development-only controls

Non-production environments expose authenticated controls for movement-free
testing. They return `404` when `NODE_ENV=production`.

| Method | Path | Purpose |
| --- | --- | --- |
| `PUT` | `/dev/drivers/:driverId/location` | Set a driver's coordinates and heartbeat |
| `POST` | `/dev/drivers/:driverId/presence` | Set `IDLE` or `OFFLINE` |
| `POST` | `/dev/dispatch/reset` | Delete only `drivers:locations` |

Dev presence uses the normal **30-second** heartbeat freshness threshold. It is
not a persistent override: keep it alive with `POST /drivers/me/heartbeat` every
10 seconds (or re-POST presence) while testing. `reset` never flushes Redis and
never deletes unrelated keys.

---

## Implemented endpoints

### `GET /`

Health check. No authentication required.

**Response — `200 OK`**

```json
{ "status": "ok" }
```

---

### `POST /auth/register`

Create a rider or driver account, issue tokens, and set the refresh cookie.

Admins cannot be self-registered; `role` only accepts `RIDER` or `DRIVER`.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `fullName` | string | Yes | Trimmed, 2–100 characters |
| `email` | string | Yes | Valid email, trimmed, lowercased, max 255 |
| `phone` | string | Yes | Optional leading `+`, 8–15 digits, trimmed, unique |
| `password` | string | Yes | 8–128 characters, at least one letter and one number |
| `role` | `"RIDER" \| "DRIVER"` | No | Defaults to `RIDER` |

```json
{
  "fullName": "Mona Hassan",
  "email": "mona@example.com",
  "phone": "+201001234567",
  "password": "Ride1234",
  "role": "RIDER"
}
```

**Response — `201 Created`** (also sets the refresh cookie)

```json
{
  "accessToken": "<jwt>",
  "refreshToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresIn": "15m",
  "user": {
    "id": "0d6f0c1e-2f4a-4c1e-9a9e-2f6f5a4b8c11",
    "fullName": "Mona Hassan",
    "email": "mona@example.com",
    "phone": "+201001234567",
    "photoUrl": null,
    "role": "RIDER",
    "createdAt": "2026-10-31T10:15:00.000Z",
    "updatedAt": "2026-10-31T10:15:00.000Z"
  }
}
```

**Errors**

- `400` — validation failed
- `409` — `Email is already registered` or `Phone number is already registered`

---

### `POST /auth/login`

Authenticate with email and password.

All login failures (unknown email or wrong password) return the same `401`
message, and a dummy Argon2 hash is verified for unknown emails to avoid timing
leaks.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `email` | string | Yes | Valid email, trimmed, lowercased |
| `password` | string | Yes | 1–128 characters |

```json
{
  "email": "mona@example.com",
  "password": "Ride1234"
}
```

**Response — `200 OK`** — same `AuthResponse` shape as register, and sets the
refresh cookie.

**Errors**

- `400` — validation failed
- `401` — `Invalid email or password`

```bash
curl -i -X POST http://localhost:4000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"mona@example.com","password":"Ride1234"}'
```

---

### `POST /auth/refresh`

Exchange a valid refresh token for a new token pair. The token is read from the
`refreshToken` cookie first, then from the request body.

The body is optional, so a cookie-only client can send no body at all.

**Request body (optional)**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `refreshToken` | string | No | Non-empty JWT; cookie takes precedence |

```json
{ "refreshToken": "<refresh jwt>" }
```

**Response — `200 OK`** — `AuthResponse`, and sets a rotated refresh cookie.

**Errors**

- `401` — `Refresh token is missing`
- `401` — `Invalid or expired refresh token`
- `401` — `Invalid refresh token`
- `401` — `Refresh token has been revoked` (no session is stored)
- `401` — `Invalid refresh token` (reuse detected; stored hash is cleared)

---

### `POST /auth/logout`

Revoke the current session and clear the refresh cookie. This endpoint is public
because the refresh token itself is the credential; an invalid or missing token
still returns success.

**Request body (optional)**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `refreshToken` | string | No | Non-empty JWT; cookie takes precedence |

**Response — `200 OK`**

```json
{ "message": "Logged out successfully" }
```

The response clears the `refreshToken` cookie. The access token is stateless and
continues to work until it expires (15 minutes by default).

---

### `GET /auth/me`

Return the authenticated user's public profile.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response — `200 OK`**

```json
{
  "id": "0d6f0c1e-2f4a-4c1e-9a9e-2f6f5a4b8c11",
  "fullName": "Mona Hassan",
  "email": "mona@example.com",
  "phone": "+201001234567",
  "photoUrl": null,
  "role": "RIDER",
  "createdAt": "2026-10-31T10:15:00.000Z",
  "updatedAt": "2026-10-31T10:15:00.000Z"
}
```

**Errors**

- `401` — `Authentication required`
- `404` — `User not found`

Passwords and `hashedRefreshToken` are never returned. The public user shape is
defined by `apps/api/src/users/user.select.ts`.

---

### `PATCH /auth/me`

Update the authenticated user's profile. At least one field is required.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `fullName` | string | No | Trimmed, 2–100 characters |
| `phone` | string | No | Optional leading `+`, 8–15 digits, trimmed, unique |
| `photoUrl` | string \| null | No | Valid URL, max 2048 characters; `null` clears it |

```json
{
  "fullName": "Mona H.",
  "photoUrl": "https://cdn.example.com/avatars/mona.jpg"
}
```

**Response — `200 OK`** — updated public user (same shape as `GET /auth/me`).

**Errors**

- `400` — validation failed, or no fields provided
- `401` — `Authentication required`
- `409` — `Phone number is already registered`

Email and role cannot be changed through this endpoint.

---

### `POST /auth/change-password`

Change the password for the authenticated user. On success the stored refresh
token is cleared, so every session must sign in again.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `currentPassword` | string | Yes | Non-empty |
| `newPassword` | string | Yes | 8–128 chars, at least one letter and one number, different from the current password |

```json
{
  "currentPassword": "Ride1234",
  "newPassword": "Ride5678"
}
```

**Response — `200 OK`**

```json
{ "message": "Password changed successfully. Please sign in again." }
```

**Errors**

- `400` — validation failed, or `Current password is incorrect`
- `401` — `Authentication required`
- `404` — `User not found`

---

## Data model (Prisma)

Source of truth: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma).
The generated client lives in `apps/api/src/generated/prisma`.

### Entity relationships

```mermaid
erDiagram
  User ||--o| Driver : "has driver profile"
  User ||--o{ Ride : "requests as rider"
  Driver ||--o{ Ride : "fulfils"
  Ride ||--o{ RideOffer : "offered to"
  Driver ||--o{ RideOffer : "receives"
  User ||--o{ Payment : "pays as rider"
  Driver ||--o{ Payment : "earns"
  Ride ||--o{ Payment : "charged by"
  Ride ||--o{ ratings : "receives"
  User ||--o{ ratings : "gives as rider"
  Driver ||--o{ ratings : "receives"
  Driver ||--o| Vehicle : "drives"

  User {
    uuid id PK
    string fullName
    string email UK
    string phone UK
    string photoUrl
    string password
    UserRole role
    string hashedRefreshToken
  }
  Driver {
    uuid id PK
    uuid userId UK
    string licenseNumber
    DriverStatus status
    boolean isOnline
    boolean isAvailable
    decimal rating
    int totalRides
    datetime lastHeartbeatAt
  }
  Ride {
    uuid id PK
    uuid riderId FK
    uuid driverId FK
    RideStatus status
    decimal estimatedFare
    decimal finalFare
    datetime arrivedAt
    datetime dispatchExhaustedAt
  }
  RideOffer {
    uuid id PK
    uuid rideId FK
    uuid driverId FK
    decimal fareAtOffer
    datetime shownAt
    datetime expiresAt
    RideOfferResolution resolution
  }
  Payment {
    uuid id PK
    uuid rideId FK
    uuid riderId FK
    uuid driverId FK
    decimal amount
    PaymentMethod method
    PaymentStatus status
  }
  ratings {
    uuid id PK
    uuid rideId FK
    uuid riderId FK
    uuid driverId FK
    decimal rating
  }
  Vehicle {
    uuid id PK
    uuid driverId UK
    string plateNumber UK
    VehicleApprovalStatus approvalStatus
  }
```

### Enums

| Enum | Values |
| --- | --- |
| `UserRole` | `RIDER`, `DRIVER`, `ADMIN` |
| `RideStatus` | `REQUESTED`, `ACCEPTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` |
| `DriverStatus` | `OFFLINE`, `IDLE`, `BUSY` |
| `PaymentMethod` | `CASH`, `STRIPE` |
| `PaymentStatus` | `PENDING`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `REFUNDED`, `PARTIALLY_REFUNDED` |
| `VehicleApprovalStatus` | `PENDING`, `APPROVED`, `REJECTED` |
| `RideOfferResolution` | `ACCEPTED`, `REJECTED`, `EXPIRED` |

---

### `User`

Accounts for riders, drivers, and admins. Only riders and drivers can
self-register; admins must be created server-side.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `fullName` | `String` | Required | |
| `email` | `String` | `@unique` | Stored lowercase (normalized on register) |
| `phone` | `String` | `@unique` | |
| `photoUrl` | `String?` | Nullable | |
| `password` | `String` | Required | Argon2id hash; never exposed by the API |
| `role` | `UserRole` | `@default(RIDER)` | |
| `hashedRefreshToken` | `String?` | Nullable | Argon2id hash of the single active refresh token |
| `createdAt` | `DateTime` | `@default(now())` | |
| `updatedAt` | `DateTime` | `@updatedAt` | |

Relations: `driver Driver?`, `rides Ride[]`, `payments Payment[]`,
`ratings ratings[]`.

---

### `Driver`

Driver-specific profile, one-to-one with `User`.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `userId` | `String` | `@unique @db.Uuid` | FK → `User.id` |
| `licenseNumber` | `String` | Required | |
| `status` | `DriverStatus` | `@default(OFFLINE)` | `OFFLINE`, `IDLE`, or `BUSY` |
| `isOnline` | `Boolean` | `@default(false)` | Legacy projection of `status` |
| `isAvailable` | `Boolean` | `@default(false)` | Legacy projection of `status = IDLE` |
| `rating` | `Decimal` | `@default(0) @db.Decimal(3, 2)` | Aggregate driver rating |
| `totalRides` | `Int` | `@default(0)` | |
| `currentLatitude` | `Decimal?` | `@db.Decimal(10, 8)` | Last known location |
| `currentLongitude` | `Decimal?` | `@db.Decimal(11, 8)` | Last known location |
| `lastLocationUpdate` | `DateTime?` | Nullable | Last coordinate update |
| `lastHeartbeatAt` | `DateTime?` | Nullable | Freshness marker; stale after 30 seconds |

Relations: `user User`, `rides Ride[]`, `offers RideOffer[]`,
`payments Payment[]`, `ratings ratings[]`, `vehicle Vehicle?`.

Index: `(status, lastHeartbeatAt)`.

---

### `Ride`

A trip requested by a rider and fulfilled by an optional driver.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `riderId` | `String` | `@db.Uuid` | FK → `User.id` |
| `driverId` | `String?` | `@db.Uuid` | FK → `Driver.id`; null until matched |
| `status` | `RideStatus` | `@default(REQUESTED)` | |
| `dispatchExhaustedAt` | `DateTime?` | Nullable | Internal 5-second retry timestamp after no candidate; cleared on offer, retry, or fare change |
| `pickupLatitude` | `Decimal` | `@db.Decimal(10, 8)` | |
| `pickupLongitude` | `Decimal` | `@db.Decimal(11, 8)` | |
| `pickupAddress` | `String` | Required | |
| `dropoffLatitude` | `Decimal` | `@db.Decimal(10, 8)` | |
| `dropoffLongitude` | `Decimal` | `@db.Decimal(11, 8)` | |
| `dropoffAddress` | `String` | Required | |
| `routeGeometry` | `Json?` | JSONB | GeoJSON `LineString` persisted when the ride is requested |
| `estimatedDistance` | `Decimal` | `@db.Decimal(10, 2)` | |
| `estimatedDuration` | `Int` | Required | Minutes |
| `estimatedFare` | `Decimal` | `@db.Decimal(10, 2)` | |
| `actualDistance` | `Decimal?` | `@db.Decimal(10, 2)` | Set on completion |
| `actualDuration` | `Int?` | Nullable | Minutes |
| `finalFare` | `Decimal?` | `@db.Decimal(10, 2)` | Set on completion |
| `surgeMultiplier` | `Decimal` | `@default(1.00) @db.Decimal(3, 2)` | |
| `requestedAt` | `DateTime` | `@default(now())` | |
| `acceptedAt` | `DateTime?` | Nullable | |
| `arrivedAt` | `DateTime?` | Nullable | Set when the driver marks arrival at pickup |
| `startedAt` | `DateTime?` | Nullable | |
| `cancelledAt` | `DateTime?` | Nullable | |
| `cancellationReason` | `String?` | Nullable | |
| `rating` | `Int?` | Nullable | Denormalized rating (see caveats) |
| `feedback` | `String?` | Nullable | Denormalized feedback (see caveats) |
| `createdAt` | `DateTime` | `@default(now())` | |
| `updatedAt` | `DateTime` | `@updatedAt` | |

Relations: `rider User`, `driver Driver?`, `offers RideOffer[]`,
`payments Payment[]`, `ratings ratings[]`.

Indexes: `(status, pickupLatitude, pickupLongitude)`, `(driverId, status)`,
plus the partial unique active-ride index described below.

---

### `RideOffer`

A per-driver offer window for an open ride. The schema enforces one row per
`(rideId, driverId)`.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `rideId` | `String` | `@db.Uuid` | FK → `Ride.id` |
| `driverId` | `String` | `@db.Uuid` | FK → `Driver.id` |
| `fareAtOffer` | `Decimal` | `@db.Decimal(10, 2)` | Fare shown to the driver |
| `shownAt` | `DateTime` | `@default(now())` | Start of the offer window |
| `expiresAt` | `DateTime` | Required | 15 seconds after `shownAt` |
| `resolution` | `RideOfferResolution?` | Nullable | `ACCEPTED`, `REJECTED`, or `EXPIRED` |
| `resolvedAt` | `DateTime?` | Nullable | When the offer was resolved |

Relations: `ride Ride`, `driver Driver`.

Unique key: `@@unique([rideId, driverId])`. Indexes: `(driverId, rideId)` and
`rideId`. Partial unique indexes enforce at most one unresolved offer per ride
and per driver; a third partial index enforces one active ride per driver.

Offers are created only by the dispatcher. The API compares `fareAtOffer` with
`Ride.estimatedFare` at accept. If the rider changes the fare, any unresolved
offer is resolved `EXPIRED` and released, the ride is re-dispatched at the new
fare, and previously offered drivers remain excluded. A declined or expired
offer is not retried for that ride. Accepting a ride marks the current offer
`ACCEPTED` in the same Postgres transaction.

---

### `Payment`

One row per payment attempt. A retry keeps the failed rows and creates a new
`Payment` with `attempt + 1`; `@@unique([rideId, attempt])` prevents duplicate
attempts. Captures the platform commission and driver earnings.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `rideId` | `String` | `@db.Uuid` | FK → `Ride.id` |
| `riderId` | `String` | `@db.Uuid` | FK → `User.id` |
| `driverId` | `String` | `@db.Uuid` | FK → `Driver.id` |
| `attempt` | `Int` | `@default(1)` | Attempt number for this ride |
| `amount` | `Decimal` | `@db.Decimal(10, 2)` | Total charged |
| `currency` | `String` | `@default("EGP")` | |
| `commission` | `Decimal` | `@db.Decimal(10, 2)` | Platform cut |
| `driverEarnings` | `Decimal` | `@db.Decimal(10, 2)` | `amount - commission` |
| `method` | `PaymentMethod` | Required | `CASH` or `STRIPE` |
| `status` | `PaymentStatus` | `@default(PENDING)` | |
| `stripePaymentIntentId` | `String?` | `@unique` | Null for cash payments |
| `failureReason` | `String?` | Nullable | |
| `processedAt` | `DateTime?` | Nullable | |
| `createdAt` | `DateTime` | `@default(now())` | |
| `updatedAt` | `DateTime` | `@updatedAt` | |

Relations: `ride Ride`, `rider User`, `driver Driver`.

Supporting payment models: `StripeEvent` stores processed Stripe event IDs for
idempotency; `OutboxEvent` durably queues `payment.*` jobs; `DriverEarning`,
`PaymentReceipt`, and `Notification` are written by BullMQ workers after a
successful payment.

---

### `ratings` model

Rider-to-driver ratings for a ride. The model name is lowercase in Prisma, so
the client accessor is `prisma.ratings`.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `rideId` | `String` | `@db.Uuid` | FK → `Ride.id` |
| `riderId` | `String` | `@db.Uuid` | FK → `User.id` |
| `driverId` | `String` | `@db.Uuid` | FK → `Driver.id` |
| `rating` | `Decimal` | `@db.Decimal(10, 2)` | Value range is not enforced by the schema |
| `feedback` | `String?` | Nullable | |

Relations: `ride Ride`, `rider User`, `driver Driver`.

No timestamps and no unique constraint on `(rideId, riderId)` currently exist,
so duplicate ratings are possible at the database level.

---

### `Vehicle`

A driver's vehicle. One vehicle per driver.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `driverId` | `String` | `@unique @db.Uuid` | FK → `Driver.id` |
| `make` | `String` | Required | |
| `model` | `String` | Required | |
| `color` | `String` | Required | |
| `plateNumber` | `String` | `@unique` | |
| `approvalStatus` | `VehicleApprovalStatus` | `@default(PENDING)` | Admin review |
| `createdAt` | `DateTime` | `@default(now())` | |
| `updatedAt` | `DateTime` | `@updatedAt` | |

Relations: `driver Driver`.

### Data-model conventions

- All primary keys are UUIDs (`@db.Uuid`).
- Money is stored as `Decimal`, not floating point.
- Latitude/longitude use `Decimal(10, 8)` / `Decimal(11, 8)`.
- Timestamps are `DateTime` (PostgreSQL `TIMESTAMP(3)`), defaulted/updated by
  Prisma.
- Foreign keys use Prisma's defaults: required relations restrict deletion,
  optional relations (such as `Ride.driverId`) set `NULL`.
- The public API currently exposes only the `User` projection defined in
  `userPublicSelect`; passwords and refresh-token hashes are excluded.

---

## Target API contract

This section defines the API surface. Authentication, driver, vehicle, and rider
booking endpoints are implemented; the remaining **Planned** endpoints return
`404` until implemented, and the implemented contracts above do not change. The
design follows the existing NestJS/Zod/Prisma structure and the models in
[`schema.prisma`](../apps/api/prisma/schema.prisma).

### API conventions

| Topic | Decision |
| --- | --- |
| Paths | Plural, lower-case, kebab-case resources. No version prefix yet; a global `/v1` prefix can be added later without renaming resources. |
| Format | JSON, UTF-8. ISO-8601 UTC timestamps. UUIDs for ids. |
| Money | Decimal **strings** with 2 decimal places (for example `"42.50"`), never floats. Currency is ISO 4217, default `EGP`. |
| Coordinates | JSON numbers, latitude −90..90, longitude −180..180, max 8 decimal places. |
| Distance/duration | Kilometres (decimal string) and whole minutes. |
| Pagination | Query `page` (default `1`) and `limit` (default `20`, max `100`). Responses use `{ data, meta }`. |
| Sorting | `sort=field:asc\|desc` with a per-endpoint allowlist. Default is newest first. |
| Date filters | `from` and `to` are inclusive ISO-8601 timestamps. |
| Idempotency | Planned/deferred. The target contract uses an `Idempotency-Key` header on `POST /rides` and `POST /rides/:rideId/payment-intent`; it is not enforced yet. Replaying the same key will return the original result for 24 hours once implemented. |
| Ownership | The `@Roles` guard checks the role only. Services must also verify that the caller owns the ride/payment/driver resource. |
| Resource visibility | Return `404` rather than `403` when revealing existence would leak another user's data. |
| Concurrency | Ride transitions use a single conditional update (`WHERE id = ? AND status = ?`) and return `409` if zero rows matched. |
| Route ordering | Register static segments (`/drivers/me`, `/rides/active`, `/rides/estimate`) before parameterized ones (`/drivers/:driverId`, `/rides/:rideId`), otherwise Nest matches the wrong handler. |
| Rate limiting | Apply stricter limits to `/auth/*`, ride creation, location updates, and payment endpoints. Not implemented yet. |

#### Domain error codes

Domain errors use a machine-readable `code` alongside the standard envelope:

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "message": "You already have an active ride",
  "code": "RIDE_ALREADY_ACTIVE"
}
```

| Code | Status | Meaning |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | Zod validation failed |
| `AUTH_REQUIRED` | 401 | Missing/invalid access token |
| `FORBIDDEN` | 403 | Role or ownership check failed |
| `DRIVER_PROFILE_EXISTS` | 409 | Driver profile already created |
| `DRIVER_PROFILE_NOT_FOUND` | 404 | Caller has no driver profile |
| `VEHICLE_EXISTS` | 409 | Driver already has a vehicle |
| `VEHICLE_NOT_FOUND` | 404 | Caller has no vehicle |
| `PLATE_TAKEN` | 409 | Plate number already registered |
| `VEHICLE_NOT_APPROVED` | 409 | Driver cannot go online without an approved vehicle |
| `LOCATION_REQUIRED` | 409 | Driver has no coordinates for going online |
| `DRIVER_HAS_ACTIVE_RIDE` | 409 | Vehicle cannot change or driver cannot go offline during an active ride |
| `DRIVER_NOT_AVAILABLE` | 409 | Driver is offline, busy, or has no approved vehicle |
| `RIDE_NOT_FOUND` | 404 | Ride does not exist or is not owned by the caller |
| `RIDE_ALREADY_ACTIVE` | 409 | Rider already has a non-terminal ride |
| `RIDE_NOT_AVAILABLE` | 409 | Ride was already accepted/cancelled |
| `RIDE_OFFER_EXPIRED` | 409 | The 15-second acceptance window elapsed |
| `RIDE_OFFER_UNAVAILABLE` | 409 | The offer was already resolved |
| `RIDE_OFFER_CHANGED` | 409 | `expectedFare` does not match the current offer |
| `RIDE_OFFER_NOT_FOUND` | 409/404 | No offer row exists for the ride; accept returns 409, decline returns 404 |
| `ARRIVAL_REQUIRED` | 409 | Driver must mark arrival before starting |
| `INVALID_RIDE_STATUS` | 409 | Transition not allowed from the current status |
| `RIDE_NOT_ACTIVE` | 409 | Tracking requested for a terminal ride |
| `PAYMENT_NOT_PAYABLE` | 409 | Payment is missing, already settled, or wrong method |
| `PAYMENT_NOT_CONFIRMABLE` | 409 | Payment cannot be confirmed in its current state |
| `PAYMENT_NOT_REFUNDABLE` | 409 | Payment is not in a refundable state |
| `DUPLICATE_RATING` | 409 | Rider already rated this ride |
| `LAST_ADMIN` | 409 | Operation would remove the last admin |

### Shared response objects

All timestamps are ISO-8601 strings; all money/distance values are decimal
strings.

```ts
type Place = {
  latitude: number;
  longitude: number;
  address: string; // 1-500 chars
};

type RouteGeometry = {
  type: "LineString";
  coordinates: [number, number][]; // [longitude, latitude]
};

type PageMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type Paginated<T> = {
  data: T[];
  meta: PageMeta;
};

// Existing public projection. Never includes password or hashedRefreshToken.
type PublicUser = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  photoUrl: string | null;
  role: "RIDER" | "DRIVER" | "ADMIN";
  createdAt: string;
  updatedAt: string;
};

type Vehicle = {
  id: string;
  driverId: string;
  make: string;
  model: string;
  color: string;
  plateNumber: string;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  updatedAt: string;
};

type DriverProfile = {
  id: string;
  userId: string;
  licenseNumber: string;
  status: "OFFLINE" | "IDLE" | "BUSY";
  isOnline: boolean;
  isAvailable: boolean;
  rating: string;       // Decimal(3,2)
  totalRides: number;
  currentLocation: {
    latitude: number;
    longitude: number;
    updatedAt: string;
  } | null;
  vehicle: Vehicle | null;
  user: PublicUser;
};

// Safe projection for riders and other authenticated users.
type DriverPublicProfile = {
  id: string;
  fullName: string;
  photoUrl: string | null;
  rating: string;
  totalRides: number;
  vehicle: {
    make: string;
    model: string;
    color: string;
    plateNumber: string;
  } | null;
};

type Ride = {
  id: string;
  riderId: string;
  driverId: string | null;
  status: "REQUESTED" | "ACCEPTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  pickup: Place;
  dropoff: Place;
  route: RouteGeometry | null; // persisted at request time
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  actualDistance: string | null;
  actualDuration: number | null;
  finalFare: string | null;
  surgeMultiplier: string;
  currency: string;               // requires Ride.currency
  requestedAt: string;
  acceptedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;     // requires Ride.completedAt
  cancelledAt: string | null;
  cancellationReason: string | null;
  rating: number | null;          // denormalized cache of ratings
  feedback: string | null;        // denormalized cache of ratings
  rider: PublicUser;
  driver: DriverPublicProfile | null;
  payment: Payment | null;
  createdAt: string;
  updatedAt: string;
};

type RideOfferPayload = {
  rideId: string;
  fare: string;
  pickup: Place;
  dropoff: Place;
  estimatedDistance: string;
  estimatedDuration: number;
  distanceToPickupKm: number;
  requestedAt: string;
  shownAt: string;
  expiresAt: string;
};

type DriverOfferResponse = {
  offer: RideOfferPayload | null;
};

type DispatchState = "SEARCHING" | null;

type ActiveRideResponse = {
  ride: Ride | null;
  dispatchState: DispatchState;
};

type DriverLocationResponse = {
  location: {
    latitude: number;
    longitude: number;
    updatedAt: string;
  } | null;
};

type Payment = {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  attempt: number;
  amount: string;
  currency: string;
  commission: string;
  driverEarnings: string;
  method: "CASH" | "STRIPE";
  status:
    | "PENDING"
    | "PROCESSING"
    | "SUCCEEDED"
    | "FAILED"
    | "CANCELLED"
    | "REFUNDED"
    | "PARTIALLY_REFUNDED";
  stripePaymentIntentId: string | null;
  failureReason: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type Rating = {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  rating: string;       // 1.00-5.00
  feedback: string | null;
  createdAt: string;    // requires ratings.createdAt
};
```

### Endpoint catalogue

#### Implemented

| ID | Method | Path | Auth | Purpose |
| --- | --- | --- | --- | --- |
| — | `GET` | `/` | Public | Health check |
| — | `POST` | `/auth/register` | Public | Register and start a session |
| — | `POST` | `/auth/login` | Public | Log in |
| — | `POST` | `/auth/refresh` | Public | Rotate tokens |
| — | `POST` | `/auth/logout` | Public | Revoke session |
| — | `GET` | `/auth/me` | Bearer | Own profile |
| — | `PATCH` | `/auth/me` | Bearer | Update own profile |
| — | `POST` | `/auth/change-password` | Bearer | Change password |
| D1 | `POST` | `/drivers` | `DRIVER` | Create driver profile |
| D2 | `GET` | `/drivers/me` | `DRIVER` | Get own driver profile |
| D3 | `PATCH` | `/drivers/me` | `DRIVER` | Update own driver profile |
| D4 | `PATCH` | `/drivers/me/status` | `DRIVER` | Go online/offline and available/unavailable (optionally with coordinates) |
| D5 | `PUT` | `/drivers/me/location` | `DRIVER` | Publish current location, refresh heartbeat, and update GEO |
| D12 | `POST` | `/drivers/me/heartbeat` | `DRIVER` | Refresh `lastHeartbeatAt` |
| D13 | `GET` | `/drivers/me/offer` | `DRIVER` | Read the current 15-second offer |
| D6 | `GET` | `/drivers/me/ride-requests` | `DRIVER` | List nearby open ride requests |
| D7 | `GET` | `/drivers/me/rides` | `DRIVER` | Own ride history |
| D8 | `GET` | `/drivers/me/earnings` | `DRIVER` | Earnings summary |
| D9 | `GET` | `/drivers/me/ratings` | `DRIVER` | Ratings received |
| V1 | `POST` | `/drivers/me/vehicle` | `DRIVER` | Register a vehicle |
| V2 | `GET` | `/drivers/me/vehicle` | `DRIVER` | Get own vehicle |
| V3 | `PATCH` | `/drivers/me/vehicle` | `DRIVER` | Update own vehicle |
| V4 | `DELETE` | `/drivers/me/vehicle` | `DRIVER` | Remove own vehicle |
| D10 | `GET` | `/drivers/:driverId` | Bearer | Public driver profile |
| D11 | `GET` | `/drivers/:driverId/ratings` | Bearer | Public driver ratings |
| R1 | `POST` | `/rides/estimate` | `RIDER` | Fare/distance estimate |
| R2 | `POST` | `/rides` | `RIDER` | Request a ride |
| R3 | `GET` | `/rides/active` | `RIDER`/`DRIVER` | Current active ride, if any |
| R4 | `GET` | `/rides` | `RIDER` | Rider ride history |
| R5 | `GET` | `/rides/:rideId` | Participant | Ride details |
| R6 | `POST` | `/rides/:rideId/accept` | `DRIVER` | Accept a ride |
| R7 | `POST` | `/rides/:rideId/start` | `DRIVER` | Start the trip |
| R8 | `POST` | `/rides/:rideId/complete` | `DRIVER` | Complete the trip and settle payment |
| R9 | `POST` | `/rides/:rideId/cancel` | `RIDER` | Cancel an unstarted ride |
| R11 | `POST` | `/rides/:rideId/rating` | `RIDER` | Rate the driver |
| R12 | `GET` | `/rides/:rideId/rating` | Participant | Get the ride rating |
| R13 | `PATCH` | `/rides/:rideId/fare` | `RIDER` | Update the offered fare |
| R15 | `POST` | `/rides/:rideId/decline` | `DRIVER` | Decline or expire the current ride offer |
| R19 | `POST` | `/rides/:rideId/retry-dispatch` | `RIDER` | Force an immediate dispatch attempt |
| P2 | `GET` | `/payments/:paymentId` | `RIDER` | Poll the authoritative payment status |
| P3 | `POST` | `/payments` | `RIDER` | Create or reuse a Stripe PaymentIntent |
| P7 | `POST` | `/payments/webhook` | Public | Verify and apply signed Stripe events |
| P8 | `GET` | `/payments/pending` | `RIDER` | Find the rider's actionable Stripe payment |
| P11 | `POST` | `/payments/setup-intent` | `RIDER` | Start Stripe-hosted card setup from Profile |
| P12 | `GET` | `/payments/card` | `RIDER` | Read the rider's saved card summary |
| P13 | `POST` | `/payments/setup-intent/verify` | `RIDER` | Verify a completed SetupIntent with Stripe and save the card |
| P9 | `POST` | `/payments/payouts/account` | `DRIVER` | Create/reuse a Stripe Connect account and return an onboarding link |
| P10 | `GET` | `/payments/payouts/status` | `DRIVER` | Read connected-account and payout readiness |
| R16 | `POST` | `/rides/:rideId/arrive` | `DRIVER` | Mark arrival at pickup |
| R17 | `GET` | `/rides/:rideId/driver-location` | `RIDER` | Poll the assigned driver's live location |
| R18 | `GET` | `/rides/:rideId/nearby-drivers` | `RIDER` | List available drivers near the pickup while searching |
| R20 | `POST` | `/rides/:rideId/arrival-route` | `DRIVER` | Route from the driver's live location to pickup |

#### Planned

| ID | Method | Path | Role | Purpose |
| --- | --- | --- | --- | --- |
| R10 | `GET` | `/rides/:rideId/tracking` | Participant | Driver location and ETA |
| P1 | `GET` | `/payments` | Auth | Role-scoped payment history |
| P4 | `POST` | `/payments/:paymentId/confirm` | `RIDER` | Client-side confirmation helper |
| P5 | `POST` | `/payments/:paymentId/cash-received` | `DRIVER` | Mark cash as collected |
| P6 | `POST` | `/payments/:paymentId/refund` | `ADMIN` | Refund a payment |
| AD1 | `GET` | `/admin/users` | `ADMIN` | List/search users |
| AD2 | `GET` | `/admin/users/:userId` | `ADMIN` | User detail |
| AD3 | `POST` | `/admin/users` | `ADMIN` | Create a user |
| AD4 | `PATCH` | `/admin/users/:userId/role` | `ADMIN` | Change a user's role |
| AD5 | `GET` | `/admin/drivers` | `ADMIN` | List/search drivers |
| AD6 | `GET` | `/admin/drivers/:driverId` | `ADMIN` | Driver detail |
| AD7 | `GET` | `/admin/vehicles` | `ADMIN` | List/search vehicles |
| AD8 | `GET` | `/admin/vehicles/:vehicleId` | `ADMIN` | Vehicle detail |
| AD9 | `PATCH` | `/admin/vehicles/:vehicleId/approval` | `ADMIN` | Approve/reject a vehicle |
| AD10 | `GET` | `/admin/rides` | `ADMIN` | List/search rides |
| AD11 | `GET` | `/admin/rides/:rideId` | `ADMIN` | Ride detail |
| AD12 | `POST` | `/admin/rides/:rideId/cancel` | `ADMIN` | Force-cancel a ride |
| AD13 | `GET` | `/admin/payments` | `ADMIN` | List/search payments |
| AD14 | `GET` | `/admin/payments/:paymentId` | `ADMIN` | Payment detail |
| AD15 | `GET` | `/admin/stats/overview` | `ADMIN` | Dashboard totals |
| AD16 | `GET` | `/admin/stats/revenue` | `ADMIN` | Revenue time series |


**21 planned endpoints** across rides, payments, and admin.

---

### Drivers

A `User` with role `DRIVER` is not a driver until they create a `Driver` row
(D1). The profile is required for vehicles, going online, and accepting rides.
Unless noted, all `/drivers/me/*` routes return `404 DRIVER_PROFILE_NOT_FOUND`
when the caller has no driver profile.

#### D1 — `POST /drivers`

**Role:** `DRIVER` · **Status:** Implemented

Create the authenticated user's driver profile.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `licenseNumber` | string | Yes | Trimmed, 1–50 characters |

**Response — `201 Created`** — `DriverProfile` with `vehicle: null`, `isOnline:
false`, `isAvailable: false`, `rating: "0.00"`, `totalRides: 0`.

**Errors:** `403` role is not `DRIVER`; `409 DRIVER_PROFILE_EXISTS`.

---

#### D2 — `GET /drivers/me`

**Role:** `DRIVER` · **Status:** Implemented

Returns the caller's `DriverProfile`, including `vehicle` and `user`.

**Response — `200 OK`** — `DriverProfile`.

---

#### D3 — `PATCH /drivers/me`

**Role:** `DRIVER` · **Status:** Implemented

**Request body** (at least one field)

| Field | Type | Rules |
| --- | --- | --- |
| `licenseNumber` | string | Trimmed, 1–50 characters |

**Response — `200 OK`** — `DriverProfile`.

---

#### D4 — `PATCH /drivers/me/status`

**Role:** `DRIVER` · **Status:** Implemented

Toggle online/available state and optionally publish coordinates in the same
call.

**Request body** (at least one field)

| Field | Type | Rules |
| --- | --- | --- |
| `isOnline` | boolean | `true` requires a current or supplied coordinate and an `APPROVED` vehicle |
| `isAvailable` | boolean | Can only be `true` while online |
| `latitude` | number | −90..90; must be supplied together with `longitude` |
| `longitude` | number | −180..180; must be supplied together with `latitude` |

**Rules**

- Going online requires an `APPROVED` vehicle (`409 VEHICLE_NOT_APPROVED`) and
  a coordinate (`409 LOCATION_REQUIRED`). Any valid coordinate is accepted.
- Going online becomes `IDLE` when available and adds the driver to the global
  Redis GEO set. A driver with an active ride is forced `BUSY` and unavailable.
- Going offline forces `OFFLINE` and `isAvailable = false`; a driver with an
  active `ACCEPTED`/`IN_PROGRESS` ride receives `409 DRIVER_HAS_ACTIVE_RIDE`.
  Going offline resolves any open offer and re-dispatches that ride.
- `isOnline`/`isAvailable` are projections of `Driver.status`; drivers remain
  `IDLE` while holding a 15-second offer.
- Heartbeats are still required every 10 seconds; going online or updating
  status refreshes `lastHeartbeatAt`, but it is not a substitute for the
  heartbeat.

**Response — `200 OK`** — `DriverProfile` including `status`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `409 DRIVER_NOT_AVAILABLE`,
`409 VEHICLE_NOT_APPROVED`, `409 LOCATION_REQUIRED`, `409 DRIVER_HAS_ACTIVE_RIDE`.

---

#### D5 — `PUT /drivers/me/location`

**Role:** `DRIVER` · **Status:** Implemented

Publish the driver's current position. Called periodically by the driver app
while online; also used by the movement-free smoke test.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `latitude` | number | Yes | −90..90 |
| `longitude` | number | Yes | −180..180 |

**Response — `200 OK`**

```json
{
  "latitude": 30.0444196,
  "longitude": 31.2357116,
  "updatedAt": "2026-10-31T10:20:00.000Z"
}
```

Updates `currentLatitude`, `currentLongitude`, `lastLocationUpdate`, and
`lastHeartbeatAt`. It updates the global `drivers:locations` GEO entry for an
`IDLE` driver and removes a `BUSY` or on-trip driver from GEO. Any valid
coordinate is accepted; a coordinate update does not by itself take the driver
offline.

**Errors:** `400` validation; `404 DRIVER_PROFILE_NOT_FOUND`.

---

#### D6 — `GET /drivers/me/ride-requests`

**Role:** `DRIVER` · **Status:** Implemented

List open `REQUESTED` rides near the driver, nearest pickup first. This is the
polling fallback; the realtime `ride:offer` event pushes the same data.

**Query**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `latitude` | number | Yes | Driver's current latitude |
| `longitude` | number | Yes | Driver's current longitude |
| `radiusKm` | number | No | Default `5`, max `20` |
| `limit` | number | No | Default `20`, max `50` |

**Response — `200 OK`**

```json
{
  "data": [
    {
      "rideId": "…",
      "pickup": { "latitude": 30.05, "longitude": 31.24, "address": "…" },
      "dropoff": { "latitude": 30.10, "longitude": 31.30, "address": "…" },
      "estimatedDistance": "8.40",
      "estimatedDuration": 22,
      "estimatedFare": "96.00",
      "distanceToPickupKm": 1.20,
      "requestedAt": "2026-10-31T10:18:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

**Rules:** driver must be online, available, and have an approved vehicle,
otherwise `409 DRIVER_NOT_AVAILABLE`. Nearby search uses a bounding-box
prefilter and is not city-scoped. This endpoint is a polling/listing fallback;
it does **not** grant an offer or define dispatch eligibility. Dispatch itself
uses the global Redis GEO index within 3 km and offers one driver at a time (see
[Dispatch and presence](#dispatch-and-presence)).

---

#### D7 — `GET /drivers/me/rides`

**Role:** `DRIVER` · **Status:** Implemented

Ride history for the assigned driver.

**Query:** `status`, `from`, `to`, `page`, `limit`,
`sort=requestedAt|createdAt|status`.

**Response — `200 OK`** — `Paginated<Ride>`.

---

#### D8 — `GET /drivers/me/earnings`

**Role:** `DRIVER` · **Status:** Implemented

Earnings derived from `Payment.driverEarnings`, `commission`, and `amount`.

**Query:** `from`, `to`, `granularity=day|week|month` (default `day`),
`status=PENDING|PROCESSING|SUCCEEDED|…` (optional).

**Response — `200 OK`**

```json
{
  "currency": "EGP",
  "totals": {
    "gross": "1240.00",
    "commission": "248.00",
    "net": "992.00",
    "rides": 18
  },
  "series": [
    {
      "periodStart": "2026-10-30T00:00:00.000Z",
      "gross": "320.00",
      "commission": "64.00",
      "net": "256.00",
      "rides": 5
    }
  ]
}
```

Totals are computed from `SUCCEEDED` payments by default. Cash payments settle
as `SUCCEEDED` when the driver completes the trip, with `processedAt` set to the
completion time; Stripe payments count only after the signed P7 webhook sets
`SUCCEEDED`. Driver earnings rows are created asynchronously by the outbox
worker. Payouts are not part of this contract yet.

---

#### D9 — `GET /drivers/me/ratings`

**Role:** `DRIVER` · **Status:** Implemented

Ratings received, newest first.

**Query:** `page`, `limit`.

**Response — `200 OK`** — `Paginated<Rating>`.

---

#### D10 — `GET /drivers/:driverId`

**Role:** Any authenticated user · **Status:** Implemented

Safe public profile shown to a rider once a driver is assigned. Never returns
email, phone, license number, or refresh-token data.

**Response — `200 OK`** — `DriverPublicProfile`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`.

---

#### D11 — `GET /drivers/:driverId/ratings`

**Role:** Any authenticated user · **Status:** Implemented

**Query:** `page`, `limit`.

**Response — `200 OK`** — `Paginated<Rating>`, newest first.

---

#### D12 — `POST /drivers/me/heartbeat`

**Role:** `DRIVER` · **Status:** Implemented

Refresh `lastHeartbeatAt` without changing an active offer or busy state. The
web driver app calls this every 10 seconds while online or on an active ride.

**Request body:** none.

**Response — `200 OK`**

```json
{ "status": "IDLE" }
```

`status` is the persisted `Driver.status`. An `OFFLINE` driver gets
`{ "status": "OFFLINE" }` and no heartbeat is written. A heartbeat updates
`lastHeartbeatAt`; an `IDLE` driver is also refreshed in the global GEO set,
while a `BUSY` driver is removed from GEO.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`.

---

#### D13 — `GET /drivers/me/offer`

**Role:** `DRIVER` · **Status:** Implemented

Return the caller's current unexpired offer, if any. This is the polling
fallback and recovery path for the `ride:offer` push event.

**Response — `200 OK`**

```json
{
  "offer": {
    "rideId": "…",
    "fare": "96.00",
    "pickup": { "latitude": 30.05, "longitude": 31.24, "address": "…" },
    "dropoff": { "latitude": 30.10, "longitude": 31.30, "address": "…" },
    "estimatedDistance": "8.40",
    "estimatedDuration": 22,
    "distanceToPickupKm": 1.2,
    "requestedAt": "2026-11-12T10:18:00.000Z",
    "shownAt": "2026-11-12T10:18:00.000Z",
    "expiresAt": "2026-11-12T10:18:15.000Z"
  }
}
```

`offer` is `null` when the driver has no unresolved, unexpired offer on a
`REQUESTED`, unassigned ride. `distanceToPickupKm` is computed from the driver's
last stored coordinates.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`.

---

### Vehicles

A driver has at most one vehicle (`Driver.vehicle` is 1:1). Vehicle approval is
the only approval gate in the current schema; driver background checks are not
modeled.

> **Development bootstrap:** Admin endpoints are deferred. In non-production,
> `POST /drivers/me/vehicle/dev-approve` approves the caller's vehicle so D4/D6
> can be exercised. The route returns `404` when `NODE_ENV=production` and is
> not part of the stable contract.

#### V1 — `POST /drivers/me/vehicle`

**Role:** `DRIVER` · **Status:** Implemented

Register the driver's vehicle. New vehicles start as `PENDING`.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `make` | string | Yes | 1–50 characters |
| `model` | string | Yes | 1–50 characters |
| `color` | string | Yes | 1–30 characters |
| `plateNumber` | string | Yes | Trimmed, 1–20 characters, globally unique |

**Response — `201 Created`** — `Vehicle` with `approvalStatus: "PENDING"`.

**Errors:** `409 VEHICLE_EXISTS`; `409 PLATE_TAKEN`.

---

#### V2 — `GET /drivers/me/vehicle`

**Role:** `DRIVER` · **Status:** Implemented

**Response — `200 OK`** — `Vehicle`.

**Errors:** `404 VEHICLE_NOT_FOUND`.

---

#### V3 — `PATCH /drivers/me/vehicle`

**Role:** `DRIVER` · **Status:** Implemented

**Request body** (at least one field)

| Field | Type | Rules |
| --- | --- | --- |
| `make` | string | 1–50 characters |
| `model` | string | 1–50 characters |
| `color` | string | 1–30 characters |
| `plateNumber` | string | 1–20 characters, unique |

Changing any field resets `approvalStatus` to `PENDING`. The driver is forced
offline and unavailable until an admin re-approves.

**Response — `200 OK`** — `Vehicle`.

**Errors:** `404 VEHICLE_NOT_FOUND`; `409 PLATE_TAKEN`;
`409 DRIVER_HAS_ACTIVE_RIDE`.

---

#### V4 — `DELETE /drivers/me/vehicle`

**Role:** `DRIVER` · **Status:** Implemented

Remove the vehicle. The driver is forced offline and unavailable.

**Response — `204 No Content`.**

**Errors:** `404 VEHICLE_NOT_FOUND`; `409 DRIVER_HAS_ACTIVE_RIDE`.

---

### Rides

#### R1 — `POST /rides/estimate`

**Role:** `RIDER` · **Status:** Implemented

Stateless fare estimate. Distance, duration, and route geometry come from the
OpenStreetMap-based routing provider (OSRM). The server owns the suggested
pricing; R2 accepts an optional rider-supplied fare.

**Pricing**

Distance and duration come from OSRM's driving route. If routing is unavailable,
the server falls back to the straight-line haversine distance and a duration of
`ceil(distanceKm / AVERAGE_SPEED_KMH * 60)`, with a minimum of one minute. The
fare is:

```text
max(MINIMUM_FARE, BASE_FARE + distanceKm * PER_KM_RATE + durationMin * PER_MINUTE_RATE) * SURGE_MULTIPLIER
```

The defaults are `BASE_FARE=10.00`, `PER_KM_RATE=7.00`, `PER_MINUTE_RATE=1.00`,
`MINIMUM_FARE=20.00`, `SURGE_MULTIPLIER=1.00`, and `AVERAGE_SPEED_KMH=24`.
`AVERAGE_SPEED_KMH` is only used by the straight-line fallback. Currency is
`EGP`. The estimate is advisory; R2 accepts an optional whole-EGP rider fare and
falls back to its own estimate when no fare is supplied.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `pickup` | `Place` | Yes | |
| `dropoff` | `Place` | Yes | Must differ from pickup |

**Response — `200 OK`**

```json
{
  "estimatedDistance": "8.40",
  "estimatedDuration": 21,
  "estimatedFare": "89.80",
  "surgeMultiplier": "1.00",
  "currency": "EGP",
  "route": {
    "type": "LineString",
    "coordinates": [
      [31.235308, 30.044323],
      [31.23532, 30.044279]
    ]
  }
}
```

`estimatedDistance` is kilometres, `estimatedDuration` is minutes, and
`estimatedFare` is a decimal string. `route` is a GeoJSON `LineString` in
`[longitude, latitude]` order, or `null` when routing is unavailable. Estimates
are advisory; R2 recalculates distance and duration and accepts the rider's
optional fare.

---

#### R2 — `POST /rides`

**Role:** `RIDER` · **Status:** Implemented

Create a ride request. Initial status is `REQUESTED`.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `pickup` | `Place` | Yes | |
| `dropoff` | `Place` | Yes | Must differ from pickup |
| `paymentMethod` | `"CASH" \| "STRIPE"` | Yes | Stored on the ride; requires `Ride.paymentMethod` |
| `fare` | integer | No | Whole EGP from `1` to `1,000,000`; stored as the ride's `estimatedFare` |

**Response — `201 Created`** — `Ride`.

**Rules**

- A rider may have only one non-terminal ride (`REQUESTED`, `ACCEPTED`,
  `IN_PROGRESS`); otherwise `409 RIDE_ALREADY_ACTIVE`. Concurrent create
  attempts for the same rider are serialized with a transaction-scoped
  PostgreSQL advisory lock, so the losing request observes the active ride and
  receives `409` instead of creating a duplicate.
- The server recalculates distance, duration, and surge using the routing
  service. When `fare` is supplied, it is validated as a whole EGP amount and
  stored as the ride's `estimatedFare`; otherwise the server-computed estimate is
  stored. A rider-supplied fare is accepted as-is within `1..1,000,000`; the
  suggested estimate is not a floor.
- `Idempotency-Key` is deferred: the client locks duplicate submits, and a
  second active ride returns `409 RIDE_ALREADY_ACTIVE`.
- Any valid pickup coordinate is accepted; there is no service-area check.
  `requestedAt` is set and `driverId` is `null`.
- Initial dispatch runs after commit. The scheduler offers one driver at a time
  within 3 km of the pickup; see
  [Dispatch and presence](#dispatch-and-presence).
- Expiry is applied lazily when the rider creates a ride or checks the active
  ride. An untaken `REQUESTED` ride older than `RIDE_REQUEST_TTL_SECONDS`
  (default `300`) becomes `CANCELLED` with
  `cancellationReason: "NO_DRIVER_FOUND"`. The dispatch scheduler stops
  recovering rides past that TTL. See [Open decisions](#open-decisions).

---

#### R3 — `GET /rides/active`

**Role:** `RIDER`/`DRIVER` · **Status:** Implemented

Return the caller's current non-terminal ride, so a mobile app can resume after
a restart. Rider lookup expires stale `REQUESTED` rides first, using the same
lazy rule as R2. For a rider, a ride completed within the last 60 seconds is
also returned so the app can show the completed state and final fare; after
that window the lookup returns `null`. A driver without a driver profile gets
`{ "ride": null, "dispatchState": null }`.

**Response — `200 OK`**

```json
{ "ride": null, "dispatchState": null }
```

or:

```json
{
  "ride": { "...": "Ride" },
  "dispatchState": "SEARCHING"
}
```

`dispatchState` is `SEARCHING` for every `REQUESTED` ride and `null` for any
non-`REQUESTED` ride. `RIDER` is scoped by `riderId`; `DRIVER` by `driverId`.
`Ride.dispatchExhaustedAt` is an internal retry timestamp and is never exposed
as a rider-facing state. When no driver is online, dispatch is deferred for 5
seconds and retried automatically. After 60 seconds of searching the web client
offers **Raise fare**, **Keep searching**, or **Decline ride**; the request
keeps searching in the background.

---

#### R4 — `GET /rides`

**Role:** `RIDER` · **Status:** Implemented

Rider-only ride history, newest first. Drivers use D7 for their assigned rides.
Admins will use `GET /admin/rides` instead.

**Query**

| Parameter | Type | Required | Rules |
| --- | --- | --- | --- |
| `status` | `RideStatus` | No | Defaults to terminal rides: `COMPLETED` and `CANCELLED`. An explicit status widens the filter to any status. |
| `from` | ISO-8601 timestamp | No | Inclusive lower bound on `requestedAt` |
| `to` | ISO-8601 timestamp | No | Inclusive upper bound on `requestedAt` |
| `page` | integer | No | Default `1` |
| `limit` | integer | No | Default `20`; maximum `100` |
| `sort` | string | No | `requestedAt`, `createdAt`, or `status`, optionally suffixed with `:asc` or `:desc`; default `requestedAt:desc` |

**Response — `200 OK`** — `Paginated<Ride>`. Each ride includes its `rider`,
`driver`, and `payment` records when available.

---

#### R5 — `GET /rides/:rideId`

**Role:** Rider owner, assigned driver, or `ADMIN` · **Status:** Implemented

**Response — `200 OK`** — `Ride` with `rider`, `driver`, and `payment`.

**Errors:** `404` if the caller is not a participant.

---

#### R6 — `POST /rides/:rideId/accept`

**Role:** `DRIVER` · **Status:** Implemented

Claim an open ride.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `expectedFare` | number | Yes | Positive fare the driver saw; must match both `RideOffer.fareAtOffer` and the current `Ride.estimatedFare` |

`expectedFare` is required. Accepting without an offer row returns
`409 RIDE_OFFER_NOT_FOUND`; a missing or different fare returns
`409 RIDE_OFFER_CHANGED`.

**Rules**

- Driver must be `IDLE` and have an `APPROVED` vehicle.
- Driver must not already have an active ride; the offer itself was created by
  dispatch and is the only source of matching eligibility.
- Ride must be `REQUESTED` and unassigned.
- The offer must be unresolved, unexpired, and match both
  `RideOffer.fareAtOffer` and the current `Ride.estimatedFare`.
- Acceptance is one Postgres transaction with conditional updates:
  `Driver IDLE -> BUSY`, `Ride REQUESTED/driverId=null -> ACCEPTED`, and
  `RideOffer resolution=null -> ACCEPTED`. Any zero-row update rolls the whole
  transaction back. Partial unique indexes are the final race backstop.
- No Redis lock is held across the accept transaction. Postgres is
  authoritative; Redis cleanup is best-effort and reconciled by the scheduler.
- A lost race returns `409 RIDE_NOT_AVAILABLE` or `409 RIDE_OFFER_UNAVAILABLE`.

**Side effects:** sets `driverId`, `acceptedAt`, status `ACCEPTED`,
`Driver.status = BUSY`, `isOnline = true`, `isAvailable = false`, and clears
`dispatchExhaustedAt`. The offer is marked `ACCEPTED`; the driver is removed
from the Redis GEO set, then `ride:updated` is emitted to the rider and driver.

**Response — `200 OK`** — `Ride`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `404 RIDE_NOT_FOUND`,
`409 DRIVER_NOT_AVAILABLE`, `409 RIDE_NOT_AVAILABLE`,
`409 RIDE_OFFER_NOT_FOUND`, `409 RIDE_OFFER_CHANGED`,
`409 RIDE_OFFER_UNAVAILABLE`, `409 RIDE_OFFER_EXPIRED`.

---

#### R7 — `POST /rides/:rideId/start`

**Role:** Assigned `DRIVER` · **Status:** Implemented

Start the trip.

**Rules:** ride must be `ACCEPTED` and assigned to the caller. The driver must
have marked arrival at pickup first; otherwise the API returns
`409 ARRIVAL_REQUIRED`.

**Side effects:** status `IN_PROGRESS`, `startedAt` set. `arrivedAt` is retained.

**Response — `200 OK`** — `Ride`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `404 RIDE_NOT_FOUND`,
`409 ARRIVAL_REQUIRED`, `409 INVALID_RIDE_STATUS`.

---

#### R8 — `POST /rides/:rideId/complete`

**Role:** Assigned `DRIVER` · **Status:** Implemented

Complete the trip and create the payment record.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `actualDistance` | string | Yes | Positive decimal with two places, kilometres |
| `actualDuration` | number | Yes | Positive integer, minutes |

**Rules**

- Ride must be `IN_PROGRESS` and assigned to the caller.
- `finalFare` is the accepted offer stored in `estimatedFare`; the fare is
  locked when the driver accepts, so completion does not silently change the
  rider's price. Actual distance and duration are recorded for reporting.
- Creates one `Payment` with `method` from the ride, `amount = finalFare`,
  `commission = amount × COMMISSION_RATE`, and
  `driverEarnings = amount − commission`.
- Cash is collected at completion, so a `CASH` payment is created as
  `SUCCEEDED` with `processedAt` equal to `completedAt`. A `STRIPE` payment is
  created as attempt 1 with `status = PENDING`; the rider creates or reuses a
  PaymentIntent with P3, and the signed P7 webhook is the only source of truth
  for the final status.
- Increments `Driver.totalRides` and restores
  `Driver.isAvailable = Driver.isOnline`.
- Sets `completedAt`.

**Response — `200 OK`**

```json
{ "ride": { "...": "Ride" }, "payment": { "...": "Payment" } }
```

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `404 RIDE_NOT_FOUND`,
`409 INVALID_RIDE_STATUS` if the ride is not in progress or is not assigned to
the caller.

---

#### R9 — `POST /rides/:rideId/cancel`

**Role:** Rider owner · **Status:** Implemented

Cancel an unstarted ride. The request has no body.

**Rules**

| Current status | Result |
| --- | --- |
| `REQUESTED`, `ACCEPTED` | `CANCELLED`; set `cancelledAt` and `cancellationReason: "RIDER_CANCELLED"` |
| `IN_PROGRESS`, `COMPLETED`, `CANCELLED` | `409 INVALID_RIDE_STATUS` |

**Side effects:** when an assigned driver exists, the driver is released to
`IDLE` (or `OFFLINE`) and returned to GEO when possible. Any unresolved offer is
resolved `EXPIRED` and released with `offer:closed` reason `RIDE_CANCELLED`.
The rider and assigned driver receive `ride:updated`. Driver-initiated releases
and admin force-cancellation remain planned.

**Response — `200 OK`** — `Ride` with the new status.

**Errors:** `404 RIDE_NOT_FOUND` when the ride is not owned by the caller;
`409 INVALID_RIDE_STATUS`.

---

#### R13 — `PATCH /rides/:rideId/fare`

**Role:** Rider owner · **Status:** Implemented

Change the rider's fare offer while the ride is still searching for a driver.
The rider can use −/+ one-EGP steps in the web client or submit a typed amount.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `fare` | integer | Yes | Whole EGP from `1` to `1,000,000` |

**Rules**

- The ride must belong to the caller and have status `REQUESTED`.
- The exact submitted amount is stored as `estimatedFare`.
- Any unresolved offer is resolved `EXPIRED` and released; that driver receives
  `offer:closed` with reason `FARE_CHANGED`.
- `dispatchExhaustedAt` is cleared. Drivers who previously declined or timed out
  become eligible again immediately at the new fare; the existing `RideOffer`
  row is renewed instead of inserting a duplicate.
- The fare is locked once the ride becomes `ACCEPTED`, so the driver does not
  see a moving offer after accepting.

**Response — `200 OK`** — the updated `Ride`.

**Errors:** `404 RIDE_NOT_FOUND` when the ride is not owned by the caller;
`409 INVALID_RIDE_STATUS` when the fare is locked.

---

#### R14 — `POST /rides/:rideId/offer` (removed)

**Status:** Removed. The API returns `404`.

Drivers no longer open offers themselves. The dispatcher creates exactly one
15-second offer at a time using Redis GEO + Lua claims, and drivers read the
current offer with D13 or the `ride:offer` event. Use R15 to reject it. See
[Dispatch and presence](#dispatch-and-presence).

---

#### R15 — `POST /rides/:rideId/decline`

**Role:** `DRIVER` · **Status:** Implemented

Decline the caller's current offer, or record that its window expired. Works
while the driver is offline and does not change ride status or driver
availability.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `reason` | `"REJECTED" \| "EXPIRED"` | Yes | Resolution to store |

**Rules**

- The caller must have a driver profile and an offer row for the ride.
- The offer is resolved `REJECTED` or `EXPIRED` under a conditional update. An
  already-resolved offer is a no-op.
- Resolution releases the Redis offer/status atomically, emits `offer:closed`
  to the driver, and triggers dispatch of the next candidate.
- The ride stays `REQUESTED`; the same driver is excluded from future offers for
  that ride.

**Response — `200 OK`** — empty body.

**Errors:** `400` validation, `404 DRIVER_PROFILE_NOT_FOUND`,
`404 RIDE_OFFER_NOT_FOUND`.

---

#### R16 — `POST /rides/:rideId/arrive`

**Role:** Assigned `DRIVER` · **Status:** Implemented

Mark the driver as arrived at pickup. The request has no body.

**Rules**

- Ride must be `ACCEPTED` and assigned to the caller.
- The first call sets `arrivedAt`; repeated calls return the ride unchanged.
- `arrivedAt` is required before R7 can start the trip.

**Response — `200 OK`** — `Ride`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `404 RIDE_NOT_FOUND`,
`409 INVALID_RIDE_STATUS`.

---

#### R17 — `GET /rides/:rideId/driver-location`

**Role:** Rider owner · **Status:** Implemented

Poll the assigned driver's last published position while the ride is
`ACCEPTED` or `IN_PROGRESS`. The web rider view polls about every 5 seconds.

**Response — `200 OK`**

```json
{
  "location": {
    "latitude": 30.0512,
    "longitude": 31.2411,
    "updatedAt": "2026-11-05T10:25:00.000Z"
  }
}
```

`location` is `null` when the driver has no published position yet. A client
can show a stale warning when `updatedAt` is older than 30 seconds.

**Errors:** `404 RIDE_NOT_FOUND` when the ride is not owned by the caller, is
still `REQUESTED`, or is terminal.

---

#### R18 — `GET /rides/:rideId/nearby-drivers`

**Role:** Rider owner · **Status:** Implemented

Returns up to 20 online, available drivers within 3 km of the ride's pickup
while the ride is `REQUESTED`. Drivers with a location older than 2 minutes are
ignored. The rider home view polls about every 10 seconds while searching.

Only anonymous location data is returned; driver names, contact details, and
vehicle information are not exposed.

**Response — `200 OK`**

```json
{
  "drivers": [
    {
      "driverId": "…",
      "latitude": 30.0512,
      "longitude": 31.2411,
      "updatedAt": "2026-11-08T10:25:00.000Z"
    }
  ]
}
```

**Errors:** `404 RIDE_NOT_FOUND` when the ride is not owned by the caller or is
no longer `REQUESTED`.

---

#### R20 — `POST /rides/:rideId/arrival-route`

**Role:** Assigned driver · **Status:** Implemented

Returns a road route from a driver-supplied live coordinate to the ride's pickup
while the ride is `ACCEPTED` and the driver has not marked arrival. The driver
web view calls this only after the driver moves at least 50 metres, and keeps
the last good geometry when routing is unavailable.

**Request body**

```json
{
  "latitude": 30.0512,
  "longitude": 31.2411
}
```

**Response — `200 OK`**

```json
{
  "route": {
    "type": "LineString",
    "coordinates": [
      [31.2411, 30.0512],
      [31.2357, 30.0444]
    ]
  }
}
```

`route` is `null` once the ride is no longer in the arrival phase, or when
routing fails. A ride assigned to another driver is rejected rather than
returning `null`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `404 RIDE_NOT_FOUND`.

---

#### R19 — `POST /rides/:rideId/retry-dispatch`

**Role:** Rider owner · **Status:** Implemented

Force an immediate dispatch attempt for a `REQUESTED` ride. The request has no
body. This endpoint is retained for API compatibility; the rider UI no longer
needs it because search retries automatically.

**Rules**

- The ride must belong to the caller and still be `REQUESTED`.
- `dispatchExhaustedAt` is cleared so the scheduler tries again on its next tick,
  and dispatch starts immediately in this request.
- Existing resolved offers follow the normal re-offer rules (60-second cooldown
  or a higher fare).
- The rider receives `ride:searching` and the response returns
  `dispatchState: "SEARCHING"`. No `ride:no-drivers` event is emitted; if no
  candidate is available, dispatch is simply deferred again.

**Response — `200 OK`** — `ActiveRideResponse` with the same ride and
`dispatchState: "SEARCHING"`.

**Errors:** `409 INVALID_RIDE_STATUS` when the ride does not exist, is not owned
by the caller, or is no longer `REQUESTED`.

---

#### R10 — `GET /rides/:rideId/tracking`

**Role:** Rider owner, assigned driver, or `ADMIN` · **Status:** Planned

Current driver position and ETA for an active ride. Prefer the realtime channel;
this endpoint is the polling fallback.

**Response — `200 OK`**

```json
{
  "rideId": "…",
  "status": "IN_PROGRESS",
  "driver": {
    "id": "…",
    "fullName": "Karim Ali",
    "photoUrl": null,
    "rating": "4.92",
    "vehicle": { "make": "Toyota", "model": "Corolla", "color": "White", "plateNumber": "ABC-123" }
  },
  "location": {
    "latitude": 30.0512,
    "longitude": 31.2411,
    "updatedAt": "2026-10-31T10:25:00.000Z"
  },
  "etaMinutes": 4
}
```

**Errors:** `409 RIDE_NOT_ACTIVE` for `COMPLETED`/`CANCELLED`; `404` if the
driver has not published a location yet.

---

#### R11 — `POST /rides/:rideId/rating`

**Role:** Rider owner · **Status:** Implemented

Rate the driver after completion.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `rating` | integer | Yes | `1`–`5` |
| `feedback` | string | No | Max 1000 characters |

**Rules**

- Ride must be `COMPLETED` and belong to the caller.
- One rating per `(rideId, riderId)`; duplicates return `409 DUPLICATE_RATING`.
- Inserts the authoritative `ratings` row, recomputes `Driver.rating` as the
  average of all ratings, and mirrors the values into `Ride.rating` /
  `Ride.feedback` for list-view performance.

**Response — `201 Created`** — `Rating`.

**Errors:** `404 RIDE_NOT_FOUND` when the ride is missing or not owned by the
caller; `409 INVALID_RIDE_STATUS` when the ride is not `COMPLETED`;
`409 DUPLICATE_RATING` when the rider has already rated the ride.

---

#### R12 — `GET /rides/:rideId/rating`

**Role:** Participant or `ADMIN` · **Status:** Implemented

**Response — `200 OK`** — `Rating`.

**Errors:** `404 RATING_NOT_FOUND` when the ride has not been rated or is not
visible to the caller.

---

### Payments

Stripe payments are automatic and backend-owned. R8 creates attempt 1 as
`PENDING` and enqueues a `payment.charge` outbox job. The job confirms a
PaymentIntent off-session with the rider's saved Stripe card; no post-ride
payment form is shown. A successful confirmation never marks a payment
`SUCCEEDED` locally — only the signed P7 webhook may apply terminal payment
transitions.

Every verified webhook records its Stripe event ID in `StripeEvent` and is
processed idempotently. State changes and outbox rows are written in one
Postgres transaction, so a Redis/BullMQ outage cannot lose post-payment work.
The dispatcher polls `OutboxEvent` and enqueues retryable jobs with BullMQ.

#### P2 — `GET /payments/:paymentId`

**Role:** Rider owner · **Status:** Implemented

Poll the authoritative payment state.

**Response — `200 OK`**

```json
{
  "payment": {
    "id": "…",
    "rideId": "…",
    "riderId": "…",
    "driverId": "…",
    "attempt": 1,
    "amount": "120.00",
    "currency": "EGP",
    "commission": "24.00",
    "driverEarnings": "96.00",
    "method": "STRIPE",
    "status": "PROCESSING",
    "stripePaymentIntentId": "pi_…",
    "failureReason": null,
    "processedAt": null,
    "createdAt": "…",
    "updatedAt": "…"
  }
}
```

**Errors:** `400` for a malformed UUID; `404 PAYMENT_NOT_FOUND` when the caller
does not own the payment.

---

#### P3 — `POST /payments`

**Role:** Rider owner · **Status:** Implemented

Create or reuse the Stripe PaymentIntent for a completed, unpaid STRIPE ride.
The ride ID is sent in the body; the rider comes from the access token.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `rideId` | string | Yes | UUID of a `COMPLETED` ride owned by the caller with `paymentMethod = STRIPE` |

**Rules**

- A missing payment creates attempt 1. A `FAILED` or `CANCELLED` latest payment
  creates a new row with `attempt + 1`; previous attempts are preserved.
- A `PENDING` or `PROCESSING` payment reuses its existing PaymentIntent. Stripe
  calls use the idempotency key `<rideId>:<attempt>`.
- Paid/refunded payments are rejected. All state transitions remain backend-only.
- Ride completion no longer invokes P3. It enqueues a `payment.charge` job that
  charges the saved card off-session; P3 remains only for compatibility and is
  not used by rider-facing flows.
- When the rider has a saved card from P11, the PaymentIntent is created with
  the Stripe Customer, PaymentMethod, `confirm: true`, and `off_session: true`.
  Without a saved card, or when Stripe rejects the off-session charge, the job
  retries with backoff instead of asking the rider to pay.
- When the assigned driver has an onboarded Connect account, the PaymentIntent
  uses a destination charge to that account and sets `application_fee_amount`
  from `commission` in minor units. Without an onboarded account, the intent is
  created normally and no payout is attempted.

**Response — `201 Created`**

```json
{
  "paymentId": "…",
  "rideId": "…",
  "attempt": 1,
  "amount": "120.00",
  "currency": "EGP",
  "status": "PENDING",
  "clientSecret": "pi_…_secret_…",
  "publishableKey": "pk_test_…"
}
```

**Errors:** `400` for an invalid body; `403` without the `RIDER` role;
`409 PAYMENT_NOT_ALLOWED`; `500 STRIPE_NOT_CONFIGURED` when the publishable key
is missing; `502 STRIPE_CLIENT_SECRET_MISSING` if Stripe omits the secret.

---

#### P7 — `POST /payments/webhook`

**Role:** Public · **Status:** Implemented

Signed Stripe webhook receiver. There is no Bearer token; the raw request body is
verified with `stripe.webhooks.constructEvent` using `Stripe-Signature` and
`STRIPE_WEBHOOK_SECRET`. Nest is bootstrapped with `rawBody: true` for this route.

**Handled events**

- `payment_intent.processing` → `PROCESSING`
- `payment_intent.succeeded` → `SUCCEEDED` plus `processedAt`
- `payment_intent.payment_failed` → `FAILED` plus `failureReason`
- `payment_intent.canceled` → `CANCELLED`
- `charge.refunded` → `REFUNDED` or `PARTIALLY_REFUNDED`
- `setup_intent.succeeded` → store the rider's saved PaymentMethod, brand, and
  last4 from Stripe (no raw card data)
- `account.updated` → sync `chargesEnabled`, `payoutsEnabled`, and
  `detailsSubmitted` for the matching Connect account

An out-of-order `charge.refunded` delivered while the local payment is still
`PENDING` or `PROCESSING` returns `503 PAYMENT_REFUND_NOT_READY` without
recording the event, so Stripe retries after `payment_intent.succeeded` has
applied. This prevents skipped success side effects for refunded rides.

**Side effects**

- `SUCCEEDED` enqueues `payment.earnings`, `payment.receipt`,
  `payment.notify.rider`, and `payment.notify.driver`.
- Failure/cancellation enqueues `payment.notify.rider-failed`.
- Each job is idempotent and retried by BullMQ; outbox events are marked
  `PUBLISHED`, `PENDING` with backoff, or `FAILED` after
  `PAYMENTS_JOB_ATTEMPTS` attempts.

**Response — `200 OK`** — empty body. Repeated deliveries of the same Stripe
event ID return `200` without reapplying side effects.

**Errors:** `400` for a missing/invalid signature or malformed event payload.

---

#### P8 — `GET /payments/pending`

**Role:** Rider owner · **Status:** Implemented

Return the caller's newest actionable Stripe payment (`PENDING`, `PROCESSING`,
`FAILED`, or `CANCELLED`) with its ride, or `{ "payment": null, "ride": null }`.

**Response — `200 OK`** — `PendingPaymentResponse`.

---

#### P11 — `POST /payments/setup-intent`

**Role:** `RIDER` · **Status:** Implemented

Creates or reuses a Stripe Customer for the caller and returns a SetupIntent for
the Stripe-hosted Payment Element in Profile. The SetupIntent uses
`usage: "off_session"` and carries `metadata.userId`; the app never receives raw
card details.

**Response — `201 Created`**

```json
{
  "clientSecret": "seti_…_secret_…",
  "publishableKey": "pk_test_…"
}
```

**Errors:** `403` without the `RIDER` role; `404 USER_NOT_FOUND`;
`500 STRIPE_NOT_CONFIGURED`.

---

#### P12 — `GET /payments/card`

**Role:** `RIDER` · **Status:** Implemented

Returns the rider's saved card summary. The card is recorded by the signed
`setup_intent.succeeded` webhook or by P13 after Stripe confirms the setup.

**Response — `200 OK`**

```json
{
  "card": { "brand": "visa", "last4": "4242" }
}
```

`card` is `null` until a card has been saved.

---

#### P13 — `POST /payments/setup-intent/verify`

**Role:** `RIDER` · **Status:** Implemented

Verifies a completed SetupIntent directly with Stripe and records the saved
card through the same path as the webhook. The SetupIntent must be `succeeded`,
carry the caller's `metadata.userId`, and match the rider's Stripe Customer.
The browser is never trusted as the source of card data.

**Request**

```json
{ "setupIntentId": "seti_…" }
```

**Response — `200 OK`** — `SavedCardResponse`.

**Errors:** `400` for a malformed request; `403 SETUP_INTENT_OWNER_MISMATCH`;
`409 SETUP_INTENT_NOT_SUCCEEDED`; `500 STRIPE_NOT_CONFIGURED`.

---

#### P9 — `POST /payments/payouts/account`

**Role:** `DRIVER` · **Status:** Implemented

Creates or reuses a Stripe Accounts v2 connected account with an Express
dashboard for the authenticated driver, then returns a short-lived Stripe-hosted
onboarding link. The account uses the `recipient` configuration with the
`stripe_balance.stripe_transfers` capability for destination charges, and sets
fee and loss responsibility to the platform. `STRIPE_CONNECT_COUNTRY` supplies
the account country and defaults to `US`. Bank details are entered only in
Stripe's hosted form; this API never receives them. The link uses the configured
return and refresh URLs.

**Response — `200 OK`**

```json
{
  "url": "https://connect.stripe.com/..."
}
```

**Errors:** `401` without a token; `403` without the `DRIVER` role;
`404 DRIVER_PROFILE_NOT_FOUND`; `500 STRIPE_CONNECT_NOT_CONFIGURED` when either
Connect redirect URL is missing.

---

#### P10 — `GET /payments/payouts/status`

**Role:** `DRIVER` · **Status:** Implemented

Returns the driver's connected-account state. `onboarded` is true only when
`chargesEnabled`, `payoutsEnabled`, and `detailsSubmitted` are all true. Stripe
is queried when an account exists; a transient Stripe read failure falls back to
the last flags synced by the `account.updated` event in P7.

**Response — `200 OK`**

```json
{
  "accountId": "acct_1AbC",
  "onboarded": true,
  "chargesEnabled": true,
  "payoutsEnabled": true,
  "detailsSubmitted": true
}
```

`accountId` is `null` before the first onboarding link is created.

**Errors:** `401` without a token; `403` without the `DRIVER` role;
`404 DRIVER_PROFILE_NOT_FOUND`.

---

#### P1 — `GET /payments`

**Role:** Any authenticated user · **Status:** Planned

Role-scoped history: riders see payments they made; drivers see payments they
earned; admins see all.

**Query:** `status`, `method`, `from`, `to`, `page`, `limit`,
`sort=createdAt|amount`.

**Response — `200 OK`** — `Paginated<Payment>`.

---

#### P4 — `POST /payments/:paymentId/confirm`

**Role:** Rider owner · **Status:** Planned

Optional client-side verification helper. It must not bypass P7: webhook events
remain the only authoritative source for terminal payment state.

**Response — `200 OK`** — `Payment`.

---

#### P5 — `POST /payments/:paymentId/cash-received`

**Role:** Assigned driver · **Status:** Planned

Explicit cash acknowledgement. Cash is currently marked `SUCCEEDED` at R8.

**Rules:** method must be `CASH`; payment must be `PENDING`/`PROCESSING`; ride
must be `COMPLETED`; caller must be the assigned driver.

**Side effects:** status `SUCCEEDED`, `processedAt` set.

**Response — `200 OK`** — `Payment`.

---

#### P6 — `POST /payments/:paymentId/refund`

**Role:** `ADMIN` · **Status:** Planned

Refund a successful payment, in full or in part. P7 already handles Stripe
`charge.refunded` events when refunds are initiated outside this API.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `amount` | string | No | Positive decimal, ≤ original amount; omitted means full refund |
| `reason` | string | No | Max 500 characters |

**Rules:** only `SUCCEEDED` payments are refundable. Stripe payments are
refunded through Stripe; cash refunds are recorded locally. A partial refund
sets `PARTIALLY_REFUNDED`; a full refund sets `REFUNDED`. Requires a
`refundedAmount` field to track partials accurately.

**Response — `200 OK`** — `Payment`.

---

### Ratings

There are no separate rating resources beyond the ride endpoints:

- `POST /rides/:rideId/rating` (R11) — rider rates the driver.
- `GET /rides/:rideId/rating` (R12) — read a ride's rating.
- `GET /drivers/me/ratings` (D9) — driver's received ratings.
- `GET /drivers/:driverId/ratings` (D11) — public ratings list.

**Policy**

- Scale is integer `1`–`5`.
- Only the rider rates the driver; the model has no driver→rider direction.
- Ratings are immutable once created.
- One rating per ride per rider.
- `Driver.rating` is derived; recompute it transactionally after each insert.
- The `Ride.rating` / `Ride.feedback` columns are a denormalized cache; the
  `ratings` table is authoritative.

---

### Admin

All admin routes require role `ADMIN`. Admin mutations should be logged with the
acting admin id; no audit model exists yet.

#### AD1 — `GET /admin/users`

**Query:** `role`, `search` (name/email/phone), `page`, `limit`,
`sort=createdAt|fullName`.

**Response — `200 OK`** — `Paginated<PublicUser>`.

---

#### AD2 — `GET /admin/users/:userId`

**Response — `200 OK`**

```json
{
  "user": { "...": "PublicUser" },
  "driver": { "...": "DriverProfile" }
}
```

`driver` is `null` for non-drivers. **Errors:** `404`.

---

#### AD3 — `POST /admin/users`

Create an admin or driver account without self-registration.

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `fullName` | string | Yes | 2–100 characters |
| `email` | string | Yes | Valid, unique, normalized |
| `phone` | string | Yes | 8–15 digits, unique |
| `password` | string | Yes | Same policy as registration |
| `role` | `"RIDER" \| "DRIVER" \| "ADMIN"` | Yes | |

**Response — `201 Created`** — `PublicUser`.

**Errors:** `409` email/phone already registered.

Creating a `DRIVER` user does **not** create the `Driver` row; the driver must
complete D1.

---

#### AD4 — `PATCH /admin/users/:userId/role`

**Request body:** `{ "role": "RIDER" | "DRIVER" | "ADMIN" }`.

**Rules**

- Cannot demote the last remaining `ADMIN` (`409 LAST_ADMIN`).
- Cannot change `DRIVER` → `RIDER` while the driver has an active ride or a
  registered vehicle (`409 INVALID_RIDE_STATUS` or a dedicated conflict).
- Changing `RIDER` → `DRIVER` only changes the role; D1 is still required.
- Changing to `ADMIN` does not remove an existing driver profile.

**Response — `200 OK`** — `PublicUser`.

---

#### AD5 — `GET /admin/drivers`

**Query:** `isOnline`, `isAvailable`, `approvalStatus`, `search`, `page`,
`limit`, `sort=rating|totalRides|createdAt`.

**Response — `200 OK`** — `Paginated<DriverProfile>`.

---

#### AD6 — `GET /admin/drivers/:driverId`

**Response — `200 OK`** — `DriverProfile`.

---

#### AD7 — `GET /admin/vehicles`

**Query:** `approvalStatus`, `search` (plate/make/model), `page`, `limit`.

**Response — `200 OK`** — `Paginated<Vehicle>`.

---

#### AD8 — `GET /admin/vehicles/:vehicleId`

**Response — `200 OK`** — `Vehicle`.

---

#### AD9 — `PATCH /admin/vehicles/:vehicleId/approval`

**Request body**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `approvalStatus` | `"APPROVED" \| "REJECTED" \| "PENDING"` | Yes | |
| `reason` | string | No | Max 500 characters; shown to the driver |

**Rules:** rejecting or resetting to `PENDING` forces the driver offline and
unavailable. `reason` requires a new `Vehicle.rejectionReason` field.

**Response — `200 OK`** — `Vehicle`.

---

#### AD10 — `GET /admin/rides`

**Query:** `status`, `riderId`, `driverId`, `from`, `to`, `page`, `limit`,
`sort=requestedAt|createdAt|status`.

**Response — `200 OK`** — `Paginated<Ride>`.

---

#### AD11 — `GET /admin/rides/:rideId`

**Response — `200 OK`** — `Ride`.

---

#### AD12 — `POST /admin/rides/:rideId/cancel`

**Request body:** `{ "reason": "string" }` (1–500 characters).

**Rules:** any non-terminal ride can be force-cancelled. Sets `CANCELLED`,
`cancelledAt`, and `cancellationReason`; releases the driver.

**Response — `200 OK`** — `Ride`.

**Errors:** `409 INVALID_RIDE_STATUS`.

---

#### AD13 — `GET /admin/payments`

**Query:** `status`, `method`, `from`, `to`, `page`, `limit`,
`sort=createdAt|amount`.

**Response — `200 OK`** — `Paginated<Payment>`.

---

#### AD14 — `GET /admin/payments/:paymentId`

**Response — `200 OK`** — `Payment`.

---

#### AD15 — `GET /admin/stats/overview`

**Response — `200 OK`**

```json
{
  "users": { "total": 1200, "riders": 1100, "drivers": 95, "admins": 5, "newToday": 12 },
  "drivers": { "online": 40, "available": 18, "pendingVehicleApproval": 6 },
  "rides": { "active": 9, "requested": 3, "inProgress": 6, "completedToday": 84, "cancelledToday": 7 },
  "revenue": { "today": "8420.00", "commissionToday": "1684.00", "currency": "EGP" },
  "ratings": { "average": "4.81", "count": 932 }
}
```

Definitions: "active" means `ACCEPTED` or `IN_PROGRESS`; "revenue" counts
`SUCCEEDED` payments with `processedAt` today. All "today" calculations use UTC.

---

#### AD16 — `GET /admin/stats/revenue`

**Query:** `from`, `to`, `granularity=day|week|month`.

**Response — `200 OK`**

```json
{
  "currency": "EGP",
  "totals": {
    "gross": "120000.00",
    "commission": "24000.00",
    "driverEarnings": "96000.00",
    "refunds": "1200.00",
    "net": "118800.00"
  },
  "series": [
    {
      "periodStart": "2026-10-01T00:00:00.000Z",
      "gross": "4000.00",
      "commission": "800.00",
      "driverEarnings": "3200.00",
      "refunds": "0.00",
      "net": "4000.00"
    }
  ]
}
```

`net = gross − refunds`. `gross` counts `SUCCEEDED` payments; `refunds` counts
the refunded portion of those payments.

---

### Ride and payment state machines

#### Ride lifecycle

```mermaid
stateDiagram-v2
  [*] --> REQUESTED: R2 create
  REQUESTED --> REQUESTED: dispatcher offers / R15 decline / R13 fare
  REQUESTED --> REQUESTED: automatic retry after deferral / R19 force search
  REQUESTED --> ACCEPTED: R6 driver accepts
  REQUESTED --> CANCELLED: R9 rider/admin cancels
  REQUESTED --> CANCELLED: lazy expiry (NO_DRIVER_FOUND)
  ACCEPTED --> ACCEPTED: R16 driver arrives
  ACCEPTED --> IN_PROGRESS: R7 driver starts (arrival required)
  ACCEPTED --> REQUESTED: R9 driver releases (re-dispatch)
  ACCEPTED --> CANCELLED: R9 rider/admin cancels
  IN_PROGRESS --> COMPLETED: R8 driver completes
  IN_PROGRESS --> CANCELLED: AD12 admin force-cancels
  COMPLETED --> [*]
  CANCELLED --> [*]
```

Terminal states are `COMPLETED` and `CANCELLED`. Every transition is a
conditional update; a lost race returns `409`.

#### Payment lifecycle

```mermaid
stateDiagram-v2
  [*] --> PENDING: R8 STRIPE ride completed
  [*] --> SUCCEEDED: R8 CASH ride completed
  PENDING --> PROCESSING: P7 payment_intent.processing
  PENDING --> SUCCEEDED: P7 payment_intent.succeeded
  PENDING --> FAILED: P7 payment_intent.payment_failed
  PENDING --> CANCELLED: P7 payment_intent.canceled
  PROCESSING --> SUCCEEDED: P7 payment_intent.succeeded
  PROCESSING --> FAILED: P7 payment_intent.payment_failed
  PROCESSING --> CANCELLED: P7 payment_intent.canceled
  FAILED --> SUCCEEDED: late P7 success
  FAILED --> CANCELLED: late P7 cancellation
  CANCELLED --> SUCCEEDED: late P7 success
  SUCCEEDED --> PARTIALLY_REFUNDED: P6 / P7 partial charge.refunded
  SUCCEEDED --> REFUNDED: P6 / P7 full charge.refunded
  PARTIALLY_REFUNDED --> REFUNDED: P6 / P7 remaining charge.refunded
  REFUNDED --> [*]
```

A client-side success from Stripe.js only triggers a refetch through P2/P8. Retry
from `FAILED` or `CANCELLED` creates a new `Payment` row via P3; the old attempt
is kept as history.

#### Cross-resource side effects

| Event | Side effects |
| --- | --- |
| Dispatcher offer | Create or renew one unresolved `RideOffer`; driver stays `IDLE`; emit `ride:offer` |
| R15 decline/expire | Set `RideOffer.resolution`/`resolvedAt`; emit `offer:closed`; dispatch next candidate |
| R6 accept | `Ride.driverId`, `acceptedAt`; `Driver BUSY`, unavailable; matching offer `ACCEPTED`; remove from GEO; emit `ride:updated` |
| R16 arrive | Set `Ride.arrivedAt` once; no driver state change |
| R7 start | `startedAt`; requires `arrivedAt`; no driver state change |
| R8 complete | `actualDistance`, `actualDuration`, `finalFare`, `completedAt`; `Driver.totalRides += 1`; restore `IDLE`/`OFFLINE` status; create `Payment` |
| P3 intent | Create or reuse a Stripe PaymentIntent; store `stripePaymentIntentId`; return `clientSecret` and `publishableKey` |
| P7 webhook | Record `StripeEvent`, apply the guarded status transition, write matching `OutboxEvent` rows in the same transaction, emit `paymentUpdated` |
| Outbox worker | Create `DriverEarning`, `PaymentReceipt`, and `Notification` rows; retry failures with exponential backoff |
| R9 cancel/release | `cancelledAt`/`cancellationReason` or re-dispatch; resolve open offer; re-idle the driver |
| R19 force search | Clear `dispatchExhaustedAt`; emit `ride:searching`; dispatch again |
| R11 rating | Insert `ratings`; recompute `Driver.rating`; mirror `Ride.rating`/`feedback` |
| V1/V3/V4 vehicle change | Reset or remove approval; force driver offline/unavailable |
| AD9 vehicle decision | Rejection/pending forces driver offline/unavailable |

---

### Realtime contract

Socket.IO provides push delivery for dispatch and ride state. REST remains the
source of truth; sockets are advisory and must never make a committed dispatch
or lifecycle transition fail.

**Connection**

- Namespace: `/realtime`
- URL: `http://localhost:4000/realtime` (same API host)
- Auth: access token in `auth.token` **or**
  `Authorization: Bearer <accessToken>` in the handshake headers
- On success the socket automatically joins `rider:<userId>` and, for a
  `DRIVER` with a profile, `driver:<driverId>`.
- Auth failures emit `auth:error` with `{ message }` and disconnect.
- The API uses `@socket.io/redis-adapter`, so rooms work across API instances.
- CORS uses `WEB_ORIGIN` with credentials.

**Server → client events**

| Event | Room | Payload | When |
| --- | --- | --- | --- |
| `ride:offer` | `driver:<driverId>` | `RideOfferPayload` | The dispatcher claims this driver for a ride |
| `offer:closed` | `driver:<driverId>` | `{ rideId, reason }` | The offer is rejected, expired, fare-changed, ride-cancelled, or the driver went offline |
| `ride:searching` | `rider:<userId>` | `{ rideId }` | R19 force-search starts (initial dispatch emits no event) |
| `ride:updated` | `rider:<userId>` and assigned `driver:<driverId>` | `{ rideId, status }` | Ride status changes (accept/cancel/complete) |
| `payment:updated` | `rider:<riderId>` and assigned `driver:<driverId>` | `{ paymentId, rideId, status }` | P7 applies a payment status transition |

`offer:closed.reason` is one of `REJECTED`, `EXPIRED`, `FARE_CHANGED`,
`RIDE_CANCELLED`, or `DRIVER_OFFLINE`. `ride:updated.status` is one of the five
`RideStatus` values.

**`RideOfferPayload`**

```json
{
  "rideId": "…",
  "fare": "96.00",
  "pickup": { "latitude": 30.05, "longitude": 31.24, "address": "…" },
  "dropoff": { "latitude": 30.10, "longitude": 31.30, "address": "…" },
  "estimatedDistance": "8.40",
  "estimatedDuration": 22,
  "distanceToPickupKm": 1.2,
  "requestedAt": "2026-11-12T10:18:00.000Z",
  "shownAt": "2026-11-12T10:18:00.000Z",
  "expiresAt": "2026-11-12T10:18:15.000Z"
}
```

**Reliability and fallback**

- The publisher catches socket errors and logs a warning; the database/API
  transition still succeeds.
- `GET /drivers/me/offer` recovers a missed `ride:offer` or a reconnecting
  driver.
- `GET /rides/active` recovers missed `ride:updated` and `ride:searching`
  events and exposes `dispatchState`.
- `GET /payments/pending` and `GET /payments/:id` recover missed
  `payment:updated` events; the web app also polls P2 while status is
  `PENDING`/`PROCESSING`.
- R18 and the driver ride-request list remain polling fallbacks. R10 live
  tracking is still planned; use R17 for the assigned driver's location.

---

## Required schema changes

The driver support migration (`20261101000000_add_driver_support`) implements
`Ride.completedAt`, `Ride.paymentMethod`, `Ride.currency`, `ratings.createdAt`,
the `ratings (rideId, riderId)` and `Payment.rideId` unique keys, and a
bounding-box B-tree index on ride pickup coordinates. The driver offer
migration (`20261105000000_add_driver_offers_and_arrival`) adds
`Ride.arrivedAt`, `RideOffer`, `RideOfferResolution`, the
`(rideId, driverId)` unique key, and the supporting indexes. The simplify
dispatch migration (`20261116000000_simplify_dispatch`) removes the `City`
table and all `cityId` columns, adds `Driver.lastHeartbeatAt`, keeps the
partial unique indexes, and changes the driver index to
`(status, lastHeartbeatAt)`. The Stripe payments migration
(`20261118000000_add_stripe_payments`) adds `Payment.attempt`,
`StripeEvent`, `OutboxEvent`, `DriverEarning`, `PaymentReceipt`, and
`Notification`. The Stripe Connect migration
(`20261119000000_add_stripe_connect`) adds `Driver.stripeAccountId` plus
`chargesEnabled`, `payoutsEnabled`, and `detailsSubmitted` readiness flags, and a
nullable `Payment.stripeTransferId` column reserved for future transfer
references; destination charges do not create a separate Transfer object.

The remaining gaps below are target-contract work, not current dispatch
requirements. D6 and R18 still use a bounding-box prefilter; dispatch itself
uses the global Redis GEO index and a 3 km radius.

| Change | Why | Endpoints | Priority |
| --- | --- | --- | --- |
| PostGIS `geography(Point)` + GiST on ride pickup/driver location | True-distance indexing for D6/R18 and future tracking; current bounding boxes are approximate | D6, R18 | Recommended |
| `Payment.refundedAmount Decimal?` | `PARTIALLY_REFUNDED` cannot record how much was returned | P6 | Required |
| `Vehicle.rejectionReason String?` | Admin rejection feedback has nowhere to live | AD9 | Recommended |
| `Ride.cancelledBy` enum (`RIDER`, `DRIVER`, `ADMIN`, `SYSTEM`) | Distinguish cancellation actors | R9, AD12 | Recommended |
| `Ride.cancellationFee Decimal?` | Supports cancellation fees if the policy includes them | R9 | Recommended |
| `RideEvent` / status-history table | Audit re-dispatch, force-cancel, and state changes | R9, AD12 | Recommended |
| `PasswordResetToken`, `EmailVerificationToken` | Password reset and verified email are not modeled | Deferred auth endpoints | Deferred |
| Internal `DriverPayout`, `LedgerEntry` | Stripe Connect handles driver payouts; an internal ledger is only needed for non-Stripe accounting | Optional | Deferred |
| `User.deletedAt` / `isActive` | Soft-delete/deactivate accounts instead of destroying ride history | Deferred admin | Deferred |
| `PushDevice` | Push notification registration | Deferred | Deferred |

---

## Open decisions

These choices change the contract and need a product decision before
implementation. The current document makes the assumption noted in each row.

| Topic | Assumption in this contract | Decision needed |
| --- | --- | --- |
| Versioning | Unprefixed paths; `/v1` can be added globally later | Adopt `/v1` before external clients? |
| Fare calculation | Suggested fare is server-side and formula/config-driven; R2 accepts a whole-EGP rider fare from `1` to `1,000,000` | Base fare, per-km/per-minute rates, minimum fare, surge rules, and whether rider offers should be bounded around the estimate |
| Commission | Configurable percentage; `driverEarnings = amount − commission` | Exact rate and rounding |
| Payment capture | Payment created on completion; cash succeeds immediately; Stripe is charged automatically on completion via P3 and finalized only by the signed P7 webhook | Charge before or after the ride? Pre-authorization? |
| Cancellation | Riders can cancel before start; drivers release for re-dispatch; admins force-cancel | Fees, grace periods, driver penalties |
| Request expiry | `CANCELLED` with `NO_DRIVER_FOUND` after 300 seconds | Use `EXPIRED` status instead? (The DB enum already contains it.) |
| Driver approval | Only vehicle approval is modeled | Add driver background-check/approval status? |
| Ratings | Rider → driver only, integer 1–5, immutable | Driver → rider ratings? Editable window? |
| Currency | Single currency, default `EGP` | Multi-currency support? |
| Scheduled rides | Not supported | Add `scheduledFor` and scheduling endpoints? |
| Payouts | Not supported; earnings are reporting only | When do drivers get paid, and through what provider? |
| Realtime | Socket.IO `/realtime` with Redis adapter, plus REST polling fallbacks | Add more event types or move tracking to sockets? |
| Admin scope | Users, drivers, vehicles, rides, payments, stats | Add promo codes, audit logs, support tools? |

---

## Implementation status

| Resource | Prisma model | Implemented routes | Planned routes |
| --- | --- | --- | --- |
| Health | — | `GET /` | — |
| User / auth | `User` | 7 — `/auth/*` | — |
| Driver | `Driver` | 13 — D1–D13 | — |
| Vehicle | `Vehicle` | 4 — V1–V4 | — |
| Ride | `Ride`, `RideOffer` | 17 — R1–R9, R11–R13, R15–R19 | 1 — R10 |
| Payment | `Payment`, `StripeEvent`, `OutboxEvent`, `DriverEarning`, `PaymentReceipt`, `Notification` | 4 — P2, P3, P7, P8 | 4 — P1, P4–P6 |
| Rating | `ratings` | D9, D11, R11, R12 | — |
| Admin | all | No | 16 — AD1–AD16 |

**46 endpoints are implemented and 21 are planned.** The non-production `/dev/*`
controls described in [Dispatch and presence](#dispatch-and-presence) are not
counted in the stable contract.

Supporting pieces that already exist for future routes:

- Global `JwtAuthGuard` — every route is protected unless marked `@Public()`.
- `RolesGuard` and `@Roles(...)` — used by the driver routes.
- `DomainException` — adds documented machine-readable error codes.
- `ZodValidationPipe` — reusable body/query/param validation with structured
  `400` responses.
- `PrismaService` — global module, connects with the `pg` adapter.
- `@CurrentUser()` — injects `{ id, email, role }` from the access token.
- Stripe webhook verification + transactional outbox — verified events become
  guarded payment transitions and retryable BullMQ jobs.
- Jest + ts-jest — driver, dispatch, and payment service unit tests with mocked
  Prisma/Stripe clients.

When adding routes for the remaining resources, keep the existing conventions:
`@Controller("<resource>")`, Zod schemas per DTO, `PublicUser`-style explicit
selects, and role checks with `@Roles`. Add per-resource ownership checks in the
service layer, and use conditional updates for every status transition.

---

## Configuration

Loaded from `apps/api/.env` (see [`apps/api/.env.example`](../apps/api/.env.example)).

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | PostgreSQL + PostGIS connection string; the server must have the `postgis` extension enabled |
| `REDIS_URL` | No | `redis://localhost:6379` | Redis connection string for the global driver GEO index and the Socket.IO adapter |
| `JWT_SECRET` | Yes | — | Access-token signing secret |
| `JWT_REFRESH_SECRET` | Yes | — | Refresh-token signing secret (must differ) |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Access-token lifetime |
| `JWT_REFRESH_EXPIRES_IN` | No | `7d` | Refresh-token lifetime |
| `JWT_REFRESH_COOKIE_MAX_AGE_MS` | No | `604800000` | Refresh-cookie `Max-Age` |
| `WEB_ORIGIN` | No | `http://localhost:3000` | Allowed CORS origin |
| `NODE_ENV` | No | — | `production` enables the `Secure` cookie flag and disables `/dev/*` controls |
| `PORT` | No | `4000` | HTTP port |

Prisma CLI configuration lives in `apps/api/prisma7.config.ts`; it reads
`DATABASE_URL` via `dotenv/config`.

Additional configuration (ride pricing, routing, and Stripe rows are live; the
remaining rows are future settings):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | For Stripe rides | — | Stripe server key for PaymentIntents, Connect accounts, and destination charges |
| `STRIPE_WEBHOOK_SECRET` | For Stripe rides | — | Verifies `Stripe-Signature` on P7 |
| `STRIPE_PUBLISHABLE_KEY` | For Stripe rides | — | Returned by P11/P3 for Stripe.js card setup; post-ride charges are off-session |
| `STRIPE_CONNECT_COUNTRY` | For driver payouts | `US` | Two-letter country for Accounts v2 connected accounts; use your Stripe platform country |
| `STRIPE_CONNECT_REFRESH_URL` | For driver payouts | — | Absolute URL Stripe uses when an onboarding link expires |
| `STRIPE_CONNECT_RETURN_URL` | For driver payouts | — | Absolute URL Stripe redirects to after onboarding |
| `PAYMENTS_OUTBOX_POLL_MS` | No | `1000` | Interval between outbox dispatcher batches |
| `PAYMENTS_JOB_ATTEMPTS` | No | `5` | Maximum BullMQ attempts for post-payment jobs |
| `COMMISSION_RATE` | No | `0.20` | Platform share of each fare |
| `BASE_FARE` | No | `10.00` | Pricing: fixed pickup fee |
| `PER_KM_RATE` | No | `7.00` | Pricing: distance component |
| `PER_MINUTE_RATE` | No | `1.00` | Pricing: time component |
| `MINIMUM_FARE` | No | `20.00` | Pricing: floor |
| `SURGE_MULTIPLIER` | No | `1.00` | Default surge multiplier |
| `AVERAGE_SPEED_KMH` | No | `24` | Pricing: fallback duration estimate speed |
| `RIDE_REQUEST_TTL_SECONDS` | No | `300` | Untaken request expiry |
| `ROUTING_BASE_URL` | No | `https://router.project-osrm.org` | OSRM-compatible routing base URL |
| `ROUTING_TIMEOUT_MS` | No | `4000` | Routing request timeout |
| `ROUTING_MIN_INTERVAL_MS` | No | `1000` | Minimum spacing between upstream routing requests |
| `ROUTING_USER_AGENT` | No | `relay-uber-clone/1.0 (contact: support@relay.example)` | User-Agent sent to the routing provider |
| `RIDE_SEARCH_RADIUS_KM` | No | `5` | Default nearby-driver search radius |
| `IDEMPOTENCY_TTL_SECONDS` | No | `86400` | Idempotency-key retention (not enforced yet) |
| `RATE_LIMIT_*` | No | — | Per-route limits once rate limiting is added |

The default `ROUTING_BASE_URL` is the public OSRM demo service. Set a
self-hosted or commercial OSRM endpoint for production use.

For Stripe, point the webhook endpoint at `POST https://<api-host>/payments/webhook`
and subscribe to `payment_intent.processing`, `payment_intent.succeeded`,
`payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`,
`setup_intent.succeeded`, and `account.updated`. Stripe must be able to reach the endpoint publicly; the
raw body is required for signature verification. BullMQ uses `REDIS_URL` and the
`post-payment` queue. Set `STRIPE_CONNECT_REFRESH_URL` and
`STRIPE_CONNECT_RETURN_URL` before calling P9; both must be absolute URLs.

#### Stripe Dashboard setup

Do this once in test mode, then repeat in live mode when you are ready:

1. Open **Connect** in the Stripe Dashboard
   (`https://dashboard.stripe.com/test/connect`) and finish Connect platform
   onboarding if Stripe prompts you. Set `STRIPE_CONNECT_COUNTRY` to the same
   two-letter country as your Stripe platform account (the default is `US`).
2. If Stripe shows the **Accounts v2** recommendation or opt-in, accept it. If
   you do not see it under Connect settings, open **Settings → Previews**
   (`https://dashboard.stripe.com/test/settings/previews`) and enable the
   Accounts v2 preview / **Reusable payment methods for Global Payouts** toggle.
   The app already creates accounts with `POST /v2/core/accounts`; disabling the
   `POST /v1/accounts` support policy does not break onboarding, status reads,
   or `account.updated` webhooks.
3. Open **Developers → Webhooks → Add endpoint**, use the public API URL
   `POST https://<api-host>/payments/webhook`, and select the seven events listed
   above. Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Keep `STRIPE_CONNECT_RETURN_URL` and `STRIPE_CONNECT_REFRESH_URL` as absolute
   URLs to your driver earnings page. P9 sends them to Stripe on each onboarding
   call; they do not need to be configured elsewhere in the Dashboard.
5. Restart the API, open the driver payment setup page, and click **Set up
   payouts**. The Stripe-hosted onboarding page should open without the Accounts
   v1 recommendation. Use test data only in test mode (for example card
   `4242 4242 4242 4242` for a rider payment).

Dispatch radius (3 km), candidate cap (25), offer TTL (15 s), heartbeat
freshness (30 s), heartbeat interval (10 s), scheduler tick (1 s), and heartbeat
sweep interval (10 ticks) are code constants in
[`apps/api/src/dispatch/dispatch.constants.ts`](../apps/api/src/dispatch/dispatch.constants.ts),
not environment variables. `RIDE_SEARCH_RADIUS_KM` remains the default radius
for the driver ride-request listing, not the dispatch offer rule.

---

## Known caveats

- **Ride estimates use routing with a straight-line fallback.** R1 calls an
  OSRM-compatible provider for distance, duration, and route geometry. If the
  provider is unavailable, it falls back to haversine distance and
  `AVERAGE_SPEED_KMH`, and returns `route: null`. R2 persists the same
  successful geometry on the ride so later reads do not call the provider
  again. Ride-request TTL expiry is still applied lazily on read/create; the
  scheduler handles offer expiry and dispatch recovery, not ride expiry.
  `Idempotency-Key` is not enforced yet.
- **Migrations contain drift.** Migration
  `20261025005940_init` added `MATCHING`, `DRIVER_ARRIVING`, `ARRIVED`, and
  `EXPIRED` to the PostgreSQL `RideStatus` enum, but the current
  `schema.prisma` (and generated client) only defines the five values listed
  above. PostgreSQL cannot easily remove enum values, so the database may
  accept values the client does not know about. Reconcile this before building
  ride status transitions.
- **Some target-contract schema gaps remain.** The driver migration added ride
  completion/payment/currency fields, rating timestamps and uniqueness, payment
  uniqueness, and a bounding-box ride index. The simplify dispatch migration
  removes `City`/`cityId`, adds `Driver.lastHeartbeatAt`, and keeps the partial
  unique offer/ride indexes. Refund amounts, vehicle rejection reasons, and
  cancellation metadata are still missing. See
  [Required schema changes](#required-schema-changes).
- **Duplicated rating fields.** `Ride` has denormalized `rating`/`feedback`
  columns while the `ratings` table stores the same information. The target
  contract treats `ratings` as authoritative and the ride columns as a cache.
- **Rating range is application-only.** `ratings` now has a unique
  `(rideId, riderId)` key and `createdAt`, but the database does not enforce the
  1–5 range.
- **Idempotency is not implemented.** There is no idempotency-key store for
  R2/P3. Realtime dispatch and ride updates use Socket.IO, but R10 live
  tracking/ETA remains planned; R17 and polling remain available.
- **Redis is a required runtime dependency.** Redis stores the global driver GEO
  index and backs the Socket.IO adapter. Postgres remains authoritative for
  status, offers, and rides; a Redis outage pauses location-based matching until
  Redis returns, and the scheduler rebuilds GEO membership from Postgres.
- **Logout is not instantaneous for access tokens.** Only the refresh token is
  revoked; an access token remains valid until it expires.
- **Stripe credentials and webhook delivery are deployment concerns.** The code
  is implemented, but test keys, a webhook signing secret, and a publicly
  reachable `/payments/webhook` endpoint must be configured before live card
  payments can complete. Until P7 delivers a terminal event, payments stay
  `PENDING`/`PROCESSING`.
- **No rate limiting or CSRF protection** is configured. The refresh cookie is
  `SameSite=Lax`, which mitigates cross-site POSTs but does not replace CSRF
  protection if the API is served cross-site.
