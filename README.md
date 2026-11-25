# Uber Clone

A full-stack ride-hailing monorepo built with NestJS, Next.js, PostgreSQL, Redis, and Socket.IO. The project supports rider and driver flows, realtime ride updates, dispatch matching, and Stripe-based payment flows.

## Overview

This project simulates the core experience of a ride-hailing platform:

- **Riders** can register, request rides, see ride status updates, and handle payment-related actions.
- **Drivers** can onboard, go online, share location/heartbeat, receive offers, accept or decline rides, and complete trips.
- **The backend** coordinates dispatch, stores authoritative state in Postgres, uses Redis for fast geo lookup/realtime infrastructure, and emits Socket.IO events for live UI updates.

## Main Features

### Rider
- Authentication and rider profile
- Pickup/dropoff selection and ride estimate/request
- Active ride tracking
- Realtime ride status updates
- Payment method/setup and payment status handling
- Ride history/rating flows (as implemented in the app)

### Driver
- Driver profile and vehicle onboarding
- Online/offline/availability presence
- Location updates and heartbeat
- Realtime offer delivery
- Accept/decline ride offers
- Active ride progression and payout-related flows

### Platform / Backend
- Dispatch matching with Redis GEO + Postgres eligibility checks
- Offer expiry, retry, and stale-driver reconciliation
- Socket.IO realtime namespace with room-based events
- Stripe integration for payment/setup/webhook flows
- Structured HTTP request logging with request IDs

## Tech Stack

| Area | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS, TanStack Query, Zustand, MapLibre GL, Stripe.js |
| Backend | NestJS 11, TypeScript, Prisma, Passport/JWT, Socket.IO, Stripe SDK |
| Shared | `@repo/shared` workspace package for shared types/contracts/constants |
| Database | PostgreSQL (PostGIS-enabled Docker image used locally) |
| Cache / Realtime infra | Redis 7, Redis GEO, `@socket.io/redis-adapter` |
| Jobs / Queues | BullMQ (present in API dependencies) |
| Validation | Zod |
| Testing | Jest (API), Vitest + Testing Library (web) |
| Monorepo | Turborepo + npm workspaces |

## Repository Structure

```text
.
├── apps/
│   ├── api/                  # NestJS backend
│   │   ├── prisma/           # Prisma schema and migrations
│   │   ├── src/              # API modules (auth, rides, dispatch, payments, realtime, etc.)
│   │   └── test/             # Jest tests
│   └── web/                  # Next.js frontend
│       ├── app/              # App Router pages/layouts
│       ├── components/       # UI and feature components
│       ├── hooks/            # React Query/realtime/hooks
│       └── lib/              # API clients, types, utilities
├── packages/
│   └── shared/               # Shared types/constants/contracts
├── docs/
│   ├── API.md                # Detailed API and domain documentation
│   └── openapi.yml           # OpenAPI specification
├── docker-compose.yml        # Local Postgres + Redis
├── turbo.json                # Turborepo pipeline
└── README.md
```

## System Architecture

```mermaid
flowchart LR
  Rider[Rider web app]
  Driver[Driver web app]
  API[NestJS API]
  DB[(Postgres)]
  Redis[(Redis)]
  Stripe[Stripe]

  Rider <-->|HTTP / REST| API
  Driver <-->|HTTP / REST| API
  Rider <-->|Socket.IO /realtime| API
  Driver <-->|Socket.IO /realtime| API

  API <--> DB
  API <--> Redis
  API <--> Stripe
```

### Architecture notes

- **HTTP/REST** is used for normal commands and queries: auth, ride requests, driver actions, payments, etc.
- **Postgres** is the source of truth for users, drivers, vehicles, rides, offers, payments, ratings, and related records.
- **Redis** is used for fast driver proximity lookup (`GEOSEARCH`) and Socket.IO adapter/pub-sub support.
- **Socket.IO** provides realtime updates. Clients still treat REST/DB state as authoritative and refetch when needed.
- **Stripe** is used for payment setup/intents/webhook-driven payment processing flows.

## Ride Dispatch Flow

```mermaid
flowchart TD
  A[Rider requests a ride] --> B[API creates a REQUESTED ride]
  B --> C[Dispatch finds nearby drivers in Redis GEO]
  C --> D[API filters eligible drivers in Postgres]
  D --> E[Send an offer to one driver via Socket.IO]
  E --> F{Driver responds?}
  F -->|Accept| G[Ride becomes ACCEPTED]
  F -->|Reject / timeout| H[Try next eligible driver]
  H --> E
  B -->|Rider cancels| X[Ride becomes CANCELLED]
  G -->|Rider or driver cancels| X
  G --> I[Driver arrives and starts ride]
  I --> J[Ride becomes IN_PROGRESS]
  J --> K[Ride becomes COMPLETED]
  K --> L[Payment is processed / recorded]
  L --> M[Rider and driver see final status]
  X --> M
```

### Dispatch behavior (high level)

The dispatch module lives in `apps/api/src/dispatch`.

- **Driver location index:** `DriverLocationService` stores driver coordinates in Redis GEO key `drivers:locations`.
- **Candidate search:** dispatch queries nearby drivers within **3 km** (`DISPATCH_RADIUS_KM`), up to **25** candidates.
- **Eligibility checks:** candidates are filtered in Postgres by driver status/availability, fresh heartbeat, approved vehicle, no live offer, and no conflicting active ride.
- **One offer at a time:** offers last **15 seconds** (`OFFER_TTL_MS`). Reject/timeout/offline/fare-change paths resolve the offer and move to the next eligible driver.
- **Retries/recovery:** if no driver is currently eligible, dispatch is deferred and retried. The scheduler runs every **1s**, expires overdue offers, recovers interrupted dispatch, and periodically reconciles stale drivers.
- **Reoffer rules:** drivers can be re-offered after cooldown, or sooner when fare changes make them eligible again.

Key constants are defined in `apps/api/src/dispatch/dispatch.constants.ts`.

## Realtime

Realtime is implemented with Socket.IO in `apps/api/src/realtime`.

- **Namespace:** `/realtime`
- **Auth:** socket handshake uses `auth.token` or `Authorization: Bearer <accessToken>`
- **Rooms:** clients are joined to user/driver-specific rooms (e.g. rider/driver rooms) so events can be targeted
- **Adapter:** Redis adapter enables cross-instance room delivery

Typical events include:

| Event | Purpose |
|---|---|
| `ride:offer` | Send a ride offer to a driver |
| `offer:closed` | Tell driver an offer is no longer active |
| `ride:searching` | Signal rider-side searching/dispatch state changes |
| `ride:updated` | Notify rider/driver that ride state changed |
| `payment:updated` | Notify client that payment state changed |

The frontend uses realtime hooks/providers to invalidate/refetch relevant queries and keep screens up to date.

## Core Data Model

```mermaid
erDiagram
  USER ||--o| DRIVER : "can be"
  USER ||--o{ RIDE : "requests as rider"
  DRIVER ||--o| VEHICLE : "has"
  DRIVER ||--o{ RIDE : "drives"
  DRIVER ||--o{ RIDE_OFFER : "receives"
  RIDE ||--o{ RIDE_OFFER : "creates"
  RIDE ||--o{ PAYMENT : "has"
  USER ||--o{ PAYMENT : "pays"
  DRIVER ||--o{ PAYMENT : "earns from"
  RIDE ||--o{ RATINGS : "gets"
  USER ||--o{ RATINGS : "gives"
  DRIVER ||--o{ RATINGS : "receives"

  USER {
    uuid id
    string fullName
    string email
    string role
  }

  DRIVER {
    uuid id
    uuid userId
    string status
    boolean isOnline
    decimal currentLatitude
    decimal currentLongitude
  }

  VEHICLE {
    uuid id
    uuid driverId
    string make
    string model
    string plateNumber
    string approvalStatus
  }

  RIDE {
    uuid id
    uuid riderId
    uuid driverId
    string status
    string paymentMethod
    decimal pickupLatitude
    decimal pickupLongitude
    decimal dropoffLatitude
    decimal dropoffLongitude
    decimal estimatedFare
  }

  RIDE_OFFER {
    uuid id
    uuid rideId
    uuid driverId
    decimal fareAtOffer
    datetime expiresAt
    string resolution
  }

  PAYMENT {
    uuid id
    uuid rideId
    uuid riderId
    uuid driverId
    decimal amount
    string status
    string method
  }

  RATINGS {
    uuid id
    uuid rideId
    uuid riderId
    uuid driverId
    decimal rating
  }
```

> This ERD is a simplified view for documentation. The Prisma schema also includes supporting tables such as outbox events, Stripe events, receipts, earnings, and notifications.

## Backend Modules

The NestJS API is organized by domain modules under `apps/api/src`:

- **`auth`** — registration/login, JWT auth, guards/decorators, current user/roles.
- **`users`** — user profile/data access.
- **`drivers`** — driver profile, status, location, heartbeat, vehicle/onboarding related behavior.
- **`vehicles`** — vehicle management.
- **`rides`** — ride request lifecycle, estimates/pricing, status transitions, rider/driver ride actions.
- **`dispatch`** — nearby driver matching, offers, retries, scheduler reconciliation.
- **`realtime`** — Socket.IO gateway, auth, room emits.
- **`payments`** — Stripe setup/payment flows, webhooks, payout-related endpoints/services.
- **`prisma`** — Prisma service/module.
- **`redis`** — Redis client/service.
- **`common`** — shared guards/pipes/logger/utilities.
- **`dev`** — dev-only endpoints/helpers (non-production).

## Logging and Observability

The API includes basic structured HTTP logging:

- Request ID is taken from `x-request-id` or generated.
- Request ID is returned in the `x-request-id` response header.
- HTTP requests are logged with time, request ID, method, path, status, duration, IP, and user-agent.
- Logging is built on Nest’s built-in logger/`ConsoleLogger` with JSON-friendly structured output.
- Request/response bodies are not logged by this middleware.

Implementation lives in `apps/api/src/common/logger`.

## Getting Started

### Option A: Run with Docker (full stack)

This is the easiest way to run the whole app.

#### Prerequisites

- Docker with Docker Compose

#### Run

```bash
docker compose up --build
```

This starts:
- **Postgres** on `localhost:5432`
- **Redis** on `localhost:6379`
- **API** on `localhost:4000`
- **Web** on `localhost:3000`

The API container runs Prisma migrations on startup before launching the server.

> The default compose file includes local development environment values. For real Stripe/payment flows, set the Stripe-related environment variables in `docker-compose.yml` or through your own compose override/env setup.

### Option B: Run locally (Node.js dev mode)

#### Prerequisites

- Node.js 20+
- npm
- Docker with Docker Compose

#### 1. Install dependencies

```bash
npm install
```

#### 2. Configure environment

Copy the API env example and fill required values:

```bash
cp apps/api/.env.example apps/api/.env
```

Typical local variables include:

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/uber_clone?schema=public"
REDIS_URL="redis://localhost:6379"

JWT_SECRET="replace-with-a-long-random-secret"
JWT_REFRESH_SECRET="replace-with-a-different-long-random-secret"
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"
JWT_REFRESH_COOKIE_MAX_AGE_MS="604800000"

WEB_ORIGIN="http://localhost:3000"
NODE_ENV="development"
```

Depending on the features you use, you may also need Stripe/routing/pricing-related environment variables. Check `apps/api/.env.example` and `docs/API.md`.

#### 3. Start infrastructure

```bash
docker compose up -d postgres redis
```

#### 4. Run migrations

```bash
npx prisma migrate deploy --config apps/api/prisma7.config.ts
```

#### 5. Start the app

```bash
npm run dev
```

Default local URLs:
- Web: http://localhost:3000
- API: http://localhost:4000

## Development Commands

From the repo root:

```bash
npm run dev          # Run workspaces in dev mode via Turbo
npm run build        # Build all workspaces
npm run lint         # Lint workspaces
npm run typecheck    # Typecheck workspaces
npm run test         # Run tests across workspaces
npm run clean        # Clean build artifacts
```

Targeted commands:

```bash
npm run test -w api
npm run test -w web
npm run typecheck -w api
npm run typecheck -w web
```

## Testing Notes

- **API tests:** Jest (`apps/api/test`)
- **Web tests:** Vitest + Testing Library (`apps/web/**/*.test.*`)
- Some realtime/dispatch flows are covered by targeted unit/integration-style tests; runtime/manual smoke testing is still useful for full Socket.IO + Redis + DB behavior.

## Additional Documentation

- [docs/API.md](docs/API.md) — detailed API/domain documentation
- [docs/openapi.yml](docs/openapi.yml) — OpenAPI 3.0 spec
- [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma) — source-of-truth data model

## Notes

- This README is a high-level full-project guide. For exact request/response contracts, use the API reference/OpenAPI spec.
- Local Docker uses a PostGIS-enabled Postgres image; the current dispatch design primarily uses latitude/longitude fields and Redis GEO for nearby-driver lookup.
- Realtime events improve UX, but clients should treat API/database state as authoritative.
