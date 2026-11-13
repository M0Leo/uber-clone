# API Reference

This is the API-first contract for the NestJS API in [`apps/api`](../apps/api).
It has two parts:

- **Implemented** — authentication, profile management, PostGIS service areas,
  the driver workspace (profile, status, heartbeat, location, current offer,
  nearby requests, ride history, earnings, and ratings), vehicle
  registration/management, rider fare estimates, ride requests, fare updates,
  cancellation, active-ride lookup with dispatch state, rider ride history,
  Redis GEO sequential dispatch, the driver accept/arrive/start/complete
  lifecycle, cash settlement on completion, rider polling of the assigned
  driver's live location, nearby-driver visibility while matching, and the
  Socket.IO realtime contract.
- **Planned** — ride details and tracking, card payment processing, ratings, and
  administration. These endpoints are the implementation backlog.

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
| `422 Unprocessable Entity` | A coordinate is outside every PostGIS service area (`CITY_NOT_SUPPORTED`) |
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
| `PUT` | `/drivers/me/location` | `DRIVER` | Publish current location and refresh city/GEO membership |
| `POST` | `/drivers/me/heartbeat` | `DRIVER` | Refresh the 30-second presence TTL |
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
| `PATCH` | `/rides/:rideId/fare` | `RIDER` | Update the offered fare while searching |
| `POST` | `/rides/:rideId/cancel` | `RIDER` | Cancel an unstarted ride |
| `POST` | `/rides/:rideId/retry-dispatch` | `RIDER` | Clear no-driver exhaustion and search again |
| `POST` | `/rides/:rideId/decline` | `DRIVER` | Decline or expire the current ride offer |
| `POST` | `/rides/:rideId/accept` | `DRIVER` | Accept a ride |
| `POST` | `/rides/:rideId/arrive` | `DRIVER` | Mark arrival at pickup |
| `POST` | `/rides/:rideId/start` | `DRIVER` | Start the trip |
| `POST` | `/rides/:rideId/complete` | `DRIVER` | Complete the trip and settle payment |
| `GET` | `/rides/:rideId/driver-location` | `RIDER` | Poll the assigned driver's live location |
| `GET` | `/rides/:rideId/nearby-drivers` | `RIDER` | List available drivers near the pickup while searching |

> "Public" routes still accept and ignore an access token. "Bearer" routes
> require `Authorization: Bearer <accessToken>`.

---

## Dispatch and presence

### Service areas and city matching

PostGIS is the authority for service areas. The `City` table stores a
`geography(MultiPolygon, 4326)` boundary with a GiST index. `CityService.resolve`
uses `ST_Covers` and chooses the smallest containing polygon. Every ride is
created only when its pickup lies inside a city (`422 CITY_NOT_SUPPORTED`
otherwise), and a driver must have a city before going online.

Dispatch is **strictly same-city and within 3 km** of the ride pickup:

- drivers are never matched across city boundaries;
- candidates come from the rider's `City.id` GEO index, not the driver's
  self-reported address;
- the match radius is `DISPATCH_RADIUS_KM = 3`;
- at most 25 candidates are considered per dispatch attempt;
- drivers with any prior `RideOffer` for the ride are excluded, even if that
  offer was rejected or expired;
- unrated drivers are eligible; there is no rating threshold;
- vehicle-type filtering is deferred. The only vehicle gate is `APPROVED`.

The seeded `cairo` and `alexandria` polygons are development service areas, not
production boundaries. Replace them with real polygons before deploying.

### Driver status

Persisted `Driver.status` is `OFFLINE | IDLE | BUSY`. `OFFERED` exists only in
Redis while a driver has an active 15-second offer.

| Status | Where | Meaning |
| --- | --- | --- |
| `OFFLINE` | Postgres (and no Redis status) | Not receiving dispatch; not in GEO |
| `IDLE` | Postgres + Redis | Online, available, in the city GEO index |
| `OFFERED` | Redis only | Holding one active offer; removed from GEO by the Lua claim |
| `BUSY` | Postgres + Redis | On an active ride or unavailable; removed from GEO |

`isOnline` and `isAvailable` remain in the database for backward compatibility.
They are projections of `status`: `isOnline = status !== "OFFLINE"` and
`isAvailable = status === "IDLE"` in API responses. A driver with an active
`ACCEPTED` or `IN_PROGRESS` ride is always `BUSY`.

### Heartbeat and presence TTL

The driver app sends `POST /drivers/me/heartbeat` every **10 seconds** while
online or on an active ride. The Redis status key has a **30-second TTL**.
The heartbeat Lua script refreshes the existing status and never replaces
`OFFERED` or `BUSY` with `IDLE`. After the script, `DriversService.heartbeat`
re-adds an `IDLE` driver to GEO or removes a non-idle driver from GEO.

If heartbeats stop, the status key expires. The scheduler's presence sweep
(every 10 ticks, about every 10 seconds) then:

- marks a driver with no active ride `OFFLINE` and removes presence/offer keys;
- restores `BUSY` for a driver with an active ride, so an abandoned socket
  cannot disrupt a live trip;
- repairs an `OFFERED` key with no unresolved offer and vice versa.

`PATCH /drivers/me/status` with `latitude`/`longitude` is the other way to
refresh presence when going online. `PUT /drivers/me/location` updates the
driver's city and GEO location; it does not replace heartbeats.

### Redis keys and TTLs

| Key | Type | TTL | Purpose |
| --- | --- | --- | --- |
| `geo:<cityId>` | GEO set | none | Driver locations inside one city; used by `GEOSEARCH` |
| `driver:<driverId>:status` | string | 30 s | `IDLE`, `OFFERED`, or `BUSY` |
| `driver:<driverId>:offer` | string | 15 s | Ride ID of the current offer |
| `lock:driver:<driverId>` | string token | 5 s | Serializes claim/release/accept cleanup per driver |
| `lock:ride:<rideId>` | string token | 5 s | Serializes dispatch attempts per ride |

Releases and claims use Lua scripts so the status transition, offer key, and GEO
membership are atomic. Postgres is the final authority; Redis is the presence and
dispatch cache.

### Sequential offer lifecycle

1. The rider creates a ride (`REQUESTED`). Initial dispatch runs after commit,
   and the scheduler recovers any interrupted `REQUESTED` ride within
   `RIDE_REQUEST_TTL_SECONDS`.
2. Dispatch requires the ride to be `REQUESTED`, unassigned, and not marked
   `dispatchExhaustedAt`; any active unexpired offer means the ride is already
   being offered.
3. Candidates are read from `geo:<cityId>` with `GEOSEARCH ... BYRADIUS 3 km
   ASC`, capped at 25. Redis filters `IDLE` and no offer key; Postgres then
   verifies `IDLE`, `isAvailable`, same `cityId`, and an `APPROVED` vehicle.
4. Drivers with a prior `RideOffer` row for the ride are removed. The first
   eligible candidate is claimed under `lock:driver:<id>` by a Lua script that
   atomically changes `IDLE -> OFFERED`, writes `driver:<id>:offer`, and removes
   the driver from GEO.
5. Creating the `RideOffer` row and emitting `ride:offer` happens only after the
   claim succeeds. The offer is valid for 15 seconds (`OFFER_TTL_MS`).
6. Only one offer per ride is active. Accept, reject, timeout, fare change,
   ride cancellation, or driver offline resolves it; the scheduler then offers
   the ride to the next candidate on a later tick.
7. When no eligible candidate remains, the ride is marked
   `dispatchExhaustedAt` and the rider receives `ride:no-drivers`. The rider can
   call `POST /rides/:rideId/retry-dispatch` to clear the marker and search
   again. The ride itself stays `REQUESTED`.

The former `POST /rides/:rideId/offer` route has been removed. Drivers no longer
open offers themselves; the dispatcher creates them and drivers read the current
offer through `GET /drivers/me/offer` or the `ride:offer` event.

### Atomic reservation and uniqueness

Accepting a ride is a single Prisma transaction with conditional updates for the
driver (`status = IDLE -> BUSY`), the ride (`REQUESTED, driverId = null ->
ACCEPTED`), and the offer (`resolution = null -> ACCEPTED`). If any conditional
update affects zero rows, the transaction rolls back. No Redis lock is held
across the accept transaction.

Postgres also enforces these partial unique indexes as a final backstop:

| Index | Guarantee |
| --- | --- |
| `RideOffer_one_active_per_ride` | At most one unresolved offer per ride |
| `RideOffer_one_active_per_driver` | At most one unresolved offer per driver |
| `Ride_one_active_per_driver` | At most one `ACCEPTED`/`IN_PROGRESS` ride per driver |

### Scheduler and recovery

`DispatchScheduler` runs about once per second. It expires overdue offers,
resolves offers for rides that stopped searching, repairs orphaned offer keys,
recovers `REQUESTED` rides within the request TTL, and reconciles presence every
10 ticks. Each step is best-effort and isolated; one failure does not stop the
other recovery steps. Postgres is authoritative after a Redis failure, and the
scheduler reconciles stale Redis state.

### Realtime summary

Socket.IO uses namespace `/realtime`, authenticated with the access token in
`auth.token` (or a Bearer handshake header). Sockets join `rider:<userId>` and,
for drivers, `driver:<driverId>`. The server emits `ride:offer`,
`offer:closed`, `ride:no-drivers`, `ride:searching`, and `ride:updated`.
REST remains authoritative and polling fallbacks stay available. The full event
table is in [Realtime contract](#realtime-contract).

### Development-only controls

Non-production environments expose authenticated controls for movement-free
testing. They return `404` when `NODE_ENV=production`.

| Method | Path | Purpose |
| --- | --- | --- |
| `PUT` | `/dev/drivers/:driverId/location` | Set a driver's city and coordinates without a browser |
| `POST` | `/dev/drivers/:driverId/presence` | Set `IDLE` or `OFFLINE` |
| `POST` | `/dev/dispatch/reset` | Delete only `geo:*`, `driver:*:status`, and `driver:*:offer` keys |

Dev presence uses the normal **30-second** status TTL. It is not a persistent
override: keep it alive with `POST /drivers/me/heartbeat` every 10 seconds (or
re-POST presence) while testing. `reset` never flushes Redis and never deletes
locks or unrelated keys.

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
  City ||--o{ Driver : "service area"
  City ||--o{ Ride : "pickup city"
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
  City {
    uuid id PK
    string slug UK
    string name
    geography boundary
  }
  Driver {
    uuid id PK
    uuid userId UK
    uuid cityId FK
    string licenseNumber
    DriverStatus status
    boolean isOnline
    boolean isAvailable
    decimal rating
    int totalRides
  }
  Ride {
    uuid id PK
    uuid riderId FK
    uuid driverId FK
    uuid cityId FK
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
| `DriverStatus` | `OFFLINE`, `IDLE`, `BUSY` (Redis-only `OFFERED` is not persisted) |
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

### `City`

A PostGIS service area. Boundaries are `geography(MultiPolygon, 4326)` and are
indexed with GiST. The migration seeds development polygons for Cairo and
Alexandria; production deployments must replace them.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `slug` | `String` | `@unique` | Stable city identifier |
| `name` | `String` | Required | Display name |
| `boundary` | `Unsupported("geography(MultiPolygon, 4326)")` | Required | PostGIS service area |
| `createdAt` | `DateTime` | `@default(now())` | |
| `updatedAt` | `DateTime` | `@updatedAt` | |

Relations: `drivers Driver[]`, `rides Ride[]`.

---

### `Driver`

Driver-specific profile, one-to-one with `User`.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `userId` | `String` | `@unique @db.Uuid` | FK → `User.id` |
| `cityId` | `String?` | `@db.Uuid` | FK → `City.id`; null outside every service area |
| `licenseNumber` | `String` | Required | |
| `status` | `DriverStatus` | `@default(OFFLINE)` | `OFFLINE`, `IDLE`, or `BUSY`; `OFFERED` is Redis-only |
| `isOnline` | `Boolean` | `@default(false)` | Legacy projection of `status` |
| `isAvailable` | `Boolean` | `@default(false)` | Legacy projection of `status = IDLE` |
| `rating` | `Decimal` | `@default(0) @db.Decimal(3, 2)` | Aggregate driver rating |
| `totalRides` | `Int` | `@default(0)` | |
| `currentLatitude` | `Decimal?` | `@db.Decimal(10, 8)` | Last known location |
| `currentLongitude` | `Decimal?` | `@db.Decimal(11, 8)` | Last known location |
| `lastLocationUpdate` | `DateTime?` | Nullable | |

Relations: `user User`, `city City?`, `rides Ride[]`, `offers RideOffer[]`,
`payments Payment[]`, `ratings ratings[]`, `vehicle Vehicle?`.

Index: `(status, cityId)`.

---

### `Ride`

A trip requested by a rider and fulfilled by an optional driver.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `riderId` | `String` | `@db.Uuid` | FK → `User.id` |
| `driverId` | `String?` | `@db.Uuid` | FK → `Driver.id`; null until matched |
| `cityId` | `String?` | `@db.Uuid` | FK → `City.id`; pickup service area |
| `status` | `RideStatus` | `@default(REQUESTED)` | |
| `dispatchExhaustedAt` | `DateTime?` | Nullable | Set when no candidate remains; cleared by retry or fare change |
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

Relations: `rider User`, `driver Driver?`, `city City?`, `offers RideOffer[]`,
`payments Payment[]`, `ratings ratings[]`.

Indexes: `(status, pickupLatitude, pickupLongitude)`, `(driverId, status)`,
`(cityId, status)`, plus the partial unique active-ride index described below.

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

One payment record per ride (the schema does not enforce uniqueness on
`rideId`). Captures the platform commission and driver earnings.

| Field | Prisma type | Constraints / default | Notes |
| --- | --- | --- | --- |
| `id` | `String` | `@id @default(uuid()) @db.Uuid` | Primary key |
| `rideId` | `String` | `@db.Uuid` | FK → `Ride.id` |
| `riderId` | `String` | `@db.Uuid` | FK → `User.id` |
| `driverId` | `String` | `@db.Uuid` | FK → `Driver.id` |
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
| `CITY_NOT_SUPPORTED` | 422 | Coordinate is outside every PostGIS service area |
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

type DispatchState = "SEARCHING" | "NO_DRIVERS" | null;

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
| D5 | `PUT` | `/drivers/me/location` | `DRIVER` | Publish current location and city/GEO membership |
| D12 | `POST` | `/drivers/me/heartbeat` | `DRIVER` | Refresh the 30-second presence TTL |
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
| R6 | `POST` | `/rides/:rideId/accept` | `DRIVER` | Accept a ride |
| R7 | `POST` | `/rides/:rideId/start` | `DRIVER` | Start the trip |
| R8 | `POST` | `/rides/:rideId/complete` | `DRIVER` | Complete the trip and settle payment |
| R9 | `POST` | `/rides/:rideId/cancel` | `RIDER` | Cancel an unstarted ride |
| R13 | `PATCH` | `/rides/:rideId/fare` | `RIDER` | Update the offered fare |
| R15 | `POST` | `/rides/:rideId/decline` | `DRIVER` | Decline or expire the current ride offer |
| R19 | `POST` | `/rides/:rideId/retry-dispatch` | `RIDER` | Clear no-driver exhaustion and search again |
| R16 | `POST` | `/rides/:rideId/arrive` | `DRIVER` | Mark arrival at pickup |
| R17 | `GET` | `/rides/:rideId/driver-location` | `RIDER` | Poll the assigned driver's live location |
| R18 | `GET` | `/rides/:rideId/nearby-drivers` | `RIDER` | List available drivers near the pickup while searching |

#### Planned

| ID | Method | Path | Role | Purpose |
| --- | --- | --- | --- | --- |
| R5 | `GET` | `/rides/:rideId` | Participant | Ride details |
| R10 | `GET` | `/rides/:rideId/tracking` | Participant | Driver location and ETA |
| R11 | `POST` | `/rides/:rideId/rating` | `RIDER` | Rate the driver |
| R12 | `GET` | `/rides/:rideId/rating` | Participant | Get the ride rating |
| P1 | `GET` | `/payments` | Auth | Role-scoped payment history |
| P2 | `GET` | `/payments/:paymentId` | Participant | Payment details |
| P3 | `POST` | `/rides/:rideId/payment-intent` | `RIDER` | Create/reuse a Stripe PaymentIntent |
| P4 | `POST` | `/payments/:paymentId/confirm` | `RIDER` | Confirm a Stripe payment |
| P5 | `POST` | `/payments/:paymentId/cash-received` | `DRIVER` | Mark cash as collected |
| P6 | `POST` | `/payments/:paymentId/refund` | `ADMIN` | Refund a payment |
| P7 | `POST` | `/webhooks/stripe` | Public | Stripe webhook receiver |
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


**27 planned endpoints** across rides, payments, ratings, and admin.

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
| `isOnline` | boolean | `true` requires a current or supplied location inside a service area and an `APPROVED` vehicle |
| `isAvailable` | boolean | Can only be `true` while online |
| `latitude` | number | −90..90; must be supplied together with `longitude` |
| `longitude` | number | −180..180; must be supplied together with `latitude` |

**Rules**

- Going online requires an `APPROVED` vehicle (`409 VEHICLE_NOT_APPROVED`), a
  location (`409 LOCATION_REQUIRED`), and a PostGIS service area
  (`422 CITY_NOT_SUPPORTED`).
- Going online stores the containing `City.id`, becomes `IDLE` when available,
  and starts/refreshes Redis presence. A driver with an active ride is forced
  `BUSY` and unavailable.
- Going offline forces `OFFLINE` and `isAvailable = false`; a driver with an
  active `ACCEPTED`/`IN_PROGRESS` ride receives `409 DRIVER_HAS_ACTIVE_RIDE`.
  Going offline resolves any open offer and re-dispatches that ride.
- `isOnline`/`isAvailable` are projections of `Driver.status`; `OFFERED` is
  never persisted.
- Heartbeats are still required every 10 seconds; this endpoint is not a
  substitute for the presence TTL.

**Response — `200 OK`** — `DriverProfile` including `status`.

**Errors:** `404 DRIVER_PROFILE_NOT_FOUND`, `409 DRIVER_NOT_AVAILABLE`,
`409 VEHICLE_NOT_APPROVED`, `409 LOCATION_REQUIRED`, `409 DRIVER_HAS_ACTIVE_RIDE`,
`422 CITY_NOT_SUPPORTED`.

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

Updates `currentLatitude`, `currentLongitude`, `lastLocationUpdate`, and the
containing `cityId`. It moves an `IDLE` driver between city GEO indexes and
removes an `OFFERED`, `BUSY`, or on-trip driver from GEO; it does not by itself
refresh the 30-second presence TTL. A coordinate outside every service area sets
`cityId = null` and takes the driver offline unless an active ride keeps them
`BUSY`. The response does not include `cityId`.

**Errors:** `400` validation; `404 DRIVER_PROFILE_NOT_FOUND`. An outside-city
coordinate is not a 422 here: it sets `cityId = null` and takes the driver
offline.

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
otherwise `409 DRIVER_NOT_AVAILABLE`. Nearby search uses a bounding-box index;
PostGIS is still recommended at larger scale. See
[Required schema changes](#required-schema-changes). This endpoint is a
polling/listing fallback; it does **not** grant an offer or define dispatch
eligibility. Dispatch itself is strict city + 3 km and offers one driver at a
time (see [Dispatch and presence](#dispatch-and-presence)).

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
completion time; Stripe payments remain `PENDING` until card processing is
implemented. Payouts are not part of this contract yet.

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

Refresh the driver's Redis presence TTL without changing an active offer or
busy state. The web driver app calls this every 10 seconds while online or on an
active ride.

**Request body:** none.

**Response — `200 OK`**

```json
{ "status": "IDLE" }
```

`status` is the current Redis status (`IDLE`, `OFFERED`, `BUSY`) or the
persisted status when Redis has no key. An `OFFLINE` driver gets
`{ "status": "OFFLINE" }` and no presence is created. The Lua heartbeat script
sets `PEXPIRE` only on an existing key and falls back to the persisted `IDLE` or
`BUSY` status; it never overwrites `OFFERED`/`BUSY` with `IDLE`. An `IDLE`
heartbeat refreshes the driver's GEO coordinate; non-idle heartbeats remove it
from GEO.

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
- The pickup coordinate must lie inside a PostGIS service area; otherwise R2
  returns `422 CITY_NOT_SUPPORTED` before creating the ride.
- `Ride.cityId` is stored from the pickup polygon and is the only city used for
  dispatch. `requestedAt` is set; `driverId` is `null`.
- Initial dispatch runs after commit. The scheduler offers one driver at a time
  within 3 km in the same city; see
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

`dispatchState` is `SEARCHING` for a `REQUESTED` ride that still has candidates
to try, `NO_DRIVERS` when `Ride.dispatchExhaustedAt` is set, and `null` for any
non-`REQUESTED` ride. `RIDER` is scoped by `riderId`; `DRIVER` by `driverId`.
When `NO_DRIVERS` is returned, the rider can call
`POST /rides/:rideId/retry-dispatch`; the web client shows “No drivers
available” plus Retry and keeps cancellation available. The 60-second
completed-ride prompt is suppressed in that state.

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

**Role:** Rider owner, assigned driver, or `ADMIN` · **Status:** Planned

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
- Driver must not already have an active ride; `Driver.cityId` is not trusted
  for matching—the offer itself was created by strict same-city dispatch.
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
`dispatchExhaustedAt`. The offer is marked `ACCEPTED`; the Lua accept cleanup
removes the offer key and GEO membership, then `ride:updated` is emitted to the
rider and driver.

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
  created as `PENDING`; card processing and webhook capture remain planned.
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
- `dispatchExhaustedAt` is cleared, so a `NO_DRIVERS` ride searches again at the
  new fare. Previously offered drivers remain excluded.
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

#### R19 — `POST /rides/:rideId/retry-dispatch`

**Role:** Rider owner · **Status:** Implemented

Clear the no-driver exhaustion marker and search again. The request has no
body. This is the Retry action shown when `GET /rides/active` returns
`dispatchState: "NO_DRIVERS"`.

**Rules**

- The ride must belong to the caller and still be `REQUESTED`.
- `dispatchExhaustedAt` is cleared; already-offered drivers remain excluded.
- The rider receives `ride:searching`, dispatch starts immediately, and the
  response returns `dispatchState: "SEARCHING"`.
- If no candidates remain, the scheduler/dispatcher sets
  `dispatchExhaustedAt` again and emits `ride:no-drivers`.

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

**Role:** Rider owner · **Status:** Planned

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

---

#### R12 — `GET /rides/:rideId/rating`

**Role:** Participant or `ADMIN` · **Status:** Planned

**Response — `200 OK`** — `Rating`.

**Errors:** `404` when the ride has not been rated.

---

### Payments

Payment lifecycle is driven by R8 (creation) and then by the chosen method:
cash is acknowledged by the driver (P5); Stripe is confirmed by the client (P4)
and reconciled by the webhook (P7).

#### P1 — `GET /payments`

**Role:** Any authenticated user · **Status:** Planned

Role-scoped history: riders see payments they made; drivers see payments they
earned; admins see all.

**Query:** `status`, `method`, `from`, `to`, `page`, `limit`,
`sort=createdAt|amount`.

**Response — `200 OK`** — `Paginated<Payment>`.

---

#### P2 — `GET /payments/:paymentId`

**Role:** Participant or `ADMIN` · **Status:** Planned

**Response — `200 OK`** — `Payment`.

**Errors:** `404` if the caller is not a participant.

---

#### P3 — `POST /rides/:rideId/payment-intent`

**Role:** Rider owner · **Status:** Planned

Create or reuse the Stripe PaymentIntent for a completed, unpaid ride.

**Rules**

- Ride must be `COMPLETED`, belong to the caller, and use `method = STRIPE`.
- Payment must not already be `SUCCEEDED`, `REFUNDED`, or
  `PARTIALLY_REFUNDED`.
- If a `PENDING`/`PROCESSING` intent already exists, return it instead of
  creating a duplicate (and honour `Idempotency-Key`).

**Response — `200 OK`**

```json
{
  "paymentId": "…",
  "stripePaymentIntentId": "pi_…",
  "clientSecret": "pi_…_secret_…",
  "amount": "96.00",
  "currency": "EGP",
  "status": "PROCESSING"
}
```

**Errors:** `409 PAYMENT_NOT_PAYABLE`; `503` if Stripe is unavailable.

---

#### P4 — `POST /payments/:paymentId/confirm`

**Role:** Rider owner · **Status:** Planned

Verify the PaymentIntent with Stripe and update local state. The webhook remains
authoritative; this endpoint makes the client feel immediate.

**Response — `200 OK`** — `Payment`.

**Errors:** `409 PAYMENT_NOT_CONFIRMABLE`; `502` if Stripe cannot be reached.

---

#### P5 — `POST /payments/:paymentId/cash-received`

**Role:** Assigned driver · **Status:** Planned

Mark a cash payment as collected.

**Rules:** method must be `CASH`; payment must be `PENDING`/`PROCESSING`; ride
must be `COMPLETED`; caller must be the assigned driver.

**Side effects:** status `SUCCEEDED`, `processedAt` set.

**Response — `200 OK`** — `Payment`.

**Errors:** `409 PAYMENT_NOT_PAYABLE`, `409 PAYMENT_NOT_CONFIRMABLE`.

---

#### P6 — `POST /payments/:paymentId/refund`

**Role:** `ADMIN` · **Status:** Planned

Refund a successful payment, in full or in part.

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

**Errors:** `409 PAYMENT_NOT_REFUNDABLE`; `502` if Stripe fails.

---

#### P7 — `POST /webhooks/stripe`

**Role:** Public · **Status:** Planned

Stripe webhook receiver. Not authenticated with a Bearer token; instead the
`Stripe-Signature` header is verified against `STRIPE_WEBHOOK_SECRET`.

**Handled events**

- `payment_intent.processing` → `PROCESSING`
- `payment_intent.succeeded` → `SUCCEEDED`, `processedAt`
- `payment_intent.payment_failed` → `FAILED`, `failureReason`
- `payment_intent.canceled` → `CANCELLED`
- `charge.refunded` → `REFUNDED` or `PARTIALLY_REFUNDED`

**Response — `200 OK`** — `{ "received": true }`. Handlers must be idempotent by
Stripe event id.

**Implementation note:** Nest must be created with `rawBody: true`, and this
route must be `@Public()` and excluded from JSON body parsing for signature
verification.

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
  REQUESTED --> REQUESTED: R19 retry when NO_DRIVERS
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
  [*] --> PENDING: R8 ride completed
  PENDING --> PROCESSING: P3 Stripe intent
  PROCESSING --> SUCCEEDED: P4/P7 confirmed
  PROCESSING --> FAILED: P7 failure
  PENDING --> SUCCEEDED: P5 cash received
  PENDING --> CANCELLED: ride/payment cancelled
  PROCESSING --> CANCELLED: intent cancelled
  SUCCEEDED --> PARTIALLY_REFUNDED: P6 partial refund
  SUCCEEDED --> REFUNDED: P6 full refund
  PARTIALLY_REFUNDED --> REFUNDED: P6 remaining refund
  FAILED --> PROCESSING: retry intent
```

#### Cross-resource side effects

| Event | Side effects |
| --- | --- |
| Dispatcher offer | Create one unresolved `RideOffer`; Redis `IDLE -> OFFERED` + offer key + GEO remove; emit `ride:offer` |
| R15 decline/expire | Set `RideOffer.resolution`/`resolvedAt`; release Redis status/offer; emit `offer:closed`; dispatch next candidate |
| R6 accept | `Ride.driverId`, `acceptedAt`; `Driver BUSY`, unavailable; matching offer `ACCEPTED`; Redis cleanup; emit `ride:updated` |
| R16 arrive | Set `Ride.arrivedAt` once; no driver state change |
| R7 start | `startedAt`; requires `arrivedAt`; no driver state change |
| R8 complete | `actualDistance`, `actualDuration`, `finalFare`, `completedAt`; `Driver.totalRides += 1`; restore `IDLE`/`OFFLINE` presence; create `Payment` |
| R9 cancel/release | `cancelledAt`/`cancellationReason` or re-dispatch; resolve open offer; release driver presence |
| R19 retry | Clear `dispatchExhaustedAt`; emit `ride:searching`; dispatch again |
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
| `ride:no-drivers` | `rider:<userId>` | `{ rideId }` | No eligible candidate remains; `dispatchState` becomes `NO_DRIVERS` |
| `ride:searching` | `rider:<userId>` | `{ rideId }` | R19 retry starts (initial dispatch emits no event) |
| `ride:updated` | `rider:<userId>` and assigned `driver:<driverId>` | `{ rideId, status }` | Ride status changes (accept/cancel/complete) |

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
- `GET /rides/active` recovers missed `ride:updated`, `ride:no-drivers`, and
  `ride:searching` events and exposes `dispatchState`.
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
`(rideId, driverId)` unique key, and the supporting indexes. The city dispatch
migration (`20261112000000_add_city_dispatch`) enables PostGIS, adds the `City`
table and seed polygons, `Driver.status`/`cityId`, `Ride.cityId`/
`dispatchExhaustedAt`, the partial unique indexes, and supporting indexes.

The remaining gaps below are target-contract work, not current dispatch
requirements. D6 and R18 still use a bounding-box prefilter; city dispatch
itself uses the PostGIS city boundary and the Redis GEO index.

| Change | Why | Endpoints | Priority |
| --- | --- | --- | --- |
| PostGIS `geography(Point)` + GiST on ride pickup/driver location | True-distance indexing for D6/R18 and future tracking; current bounding boxes are approximate | D6, R18 | Recommended |
| `Payment.refundedAmount Decimal?` | `PARTIALLY_REFUNDED` cannot record how much was returned | P6 | Required |
| `Vehicle.rejectionReason String?` | Admin rejection feedback has nowhere to live | AD9 | Recommended |
| `Ride.cancelledBy` enum (`RIDER`, `DRIVER`, `ADMIN`, `SYSTEM`) | Distinguish cancellation actors | R9, AD12 | Recommended |
| `Ride.cancellationFee Decimal?` | Supports cancellation fees if the policy includes them | R9 | Recommended |
| `RideEvent` / status-history table | Audit re-dispatch, force-cancel, and state changes | R9, AD12 | Recommended |
| `StripeWebhookEvent` (`id`, `type`, `processedAt`) | Idempotent webhook processing by Stripe event id | P7 | Recommended |
| `PasswordResetToken`, `EmailVerificationToken` | Password reset and verified email are not modeled | Deferred auth endpoints | Deferred |
| `DriverPayout`, `LedgerEntry` | Driver payouts and settlement are out of scope for now | Deferred | Deferred |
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
| Payment capture | Payment created on completion; cash acknowledged by driver; Stripe via intent + webhook | Charge before or after the ride? Pre-authorization? |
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
| Driver | `Driver`, `City` | 13 — D1–D13 | — |
| Vehicle | `Vehicle` | 4 — V1–V4 | — |
| Ride | `Ride`, `RideOffer` | 14 — R1–R4, R6–R9, R13, R15–R19 | 4 — R5, R10–R12 |
| Payment | `Payment` | No | 7 — P1–P7 |
| Rating | `ratings` | D9, D11 | R11, R12 |
| Admin | all | No | 16 — AD1–AD16 |

**39 endpoints are implemented and 27 are planned.** The non-production `/dev/*`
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
- Jest + ts-jest — driver and vehicle service unit tests with a mocked Prisma
  client.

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
| `REDIS_URL` | No | `redis://localhost:6379` | Redis connection string used by presence, dispatch, locks, and the Socket.IO adapter |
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

Additional configuration for the target contract (the ride-pricing and routing
rows are live; the rest remain future settings):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | For card payments | — | Stripe server key |
| `STRIPE_WEBHOOK_SECRET` | For card payments | — | Verifies `Stripe-Signature` on P7 |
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

Dispatch radius (3 km), candidate cap (25), offer TTL (15 s), status TTL (30 s),
heartbeat interval (10 s), scheduler tick (1 s), presence sweep interval (10
ticks), and lock TTL (5 s) are code constants in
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
  uniqueness, and a bounding-box ride index. The city dispatch migration adds
  PostGIS, `City`, driver status/city, ride city/exhaustion, and partial unique
  indexes. Refund amounts, vehicle rejection reasons, and cancellation metadata
  are still missing. See [Required schema changes](#required-schema-changes).
- **Duplicated rating fields.** `Ride` has denormalized `rating`/`feedback`
  columns while the `ratings` table stores the same information. The target
  contract treats `ratings` as authoritative and the ride columns as a cache.
- **Rating range is application-only.** `ratings` now has a unique
  `(rideId, riderId)` key and `createdAt`, but the database does not enforce the
  1–5 range.
- **Idempotency is not implemented.** There is no idempotency-key store for
  R2/P3. Realtime dispatch and ride updates use Socket.IO, but R10 live
  tracking/ETA remains planned; R17 and polling remain available.
- **Redis is a required runtime dependency.** Presence, GEO dispatch, offer
  keys, and locks live in Redis. Postgres remains authoritative, but a Redis
  outage pauses new dispatch until Redis returns and the scheduler reconciles
  presence.
- **Logout is not instantaneous for access tokens.** Only the refresh token is
  revoked; an access token remains valid until it expires.
- **No rate limiting or CSRF protection** is configured. The refresh cookie is
  `SameSite=Lax`, which mitigates cross-site POSTs but does not replace CSRF
  protection if the API is served cross-site.
