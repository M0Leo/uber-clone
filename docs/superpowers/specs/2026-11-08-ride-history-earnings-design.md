# Ride History and Driver Earnings — Design

Date: 2026-11-08
Status: Approved for implementation
Owner: Product decision delegated to the implementing engineer

## Intent

Finish the history loop that the API already hints at. Riders should be able to
see past trips and recent activity. Drivers should be able to review their
assigned rides and understand what they earned. The work stays inside the
existing Next.js app and NestJS API, reusing the current auth, role guards,
React Query, Tailwind, and MapLibre foundations.

## In scope

- Rider ride history API: `GET /rides`.
- Rider history page at `/history`.
- Live "Recent rides" on the rider home instead of the placeholder.
- A profile-page entry point to history instead of the static "No trips yet"
  placeholder.
- Driver ride history page at `/driver/history` using the existing
  `GET /drivers/me/rides`.
- Driver earnings page at `/driver/earnings` using the existing
  `GET /drivers/me/earnings`.
- Driver navigation entries for Earnings and History on desktop and mobile.
- Cash payment settlement semantics so completed cash rides appear in earnings.
- API/web types, tests, docs, and OpenAPI updates.

## Out of scope

- Stripe checkout or payment-intent UI. Card remains disabled.
- Refunds, payouts, ratings, ride detail pages, or PDF receipts.
- New pricing, routing, distance, or duration logic.
- Changes to driver map markers or the nearby-driver feature.
- Admin screens.
- A new rider mobile bottom navigation.

## Product decisions

### Rider history endpoint

`GET /rides` is rider-only. Drivers already have
`GET /drivers/me/rides`; adding a second driver path would duplicate an
implemented contract. The endpoint returns terminal rides only by default:
`COMPLETED` and `CANCELLED`. An explicit `status` filter may narrow the result
to one status. Active rides stay on `GET /rides/active`.

Query parameters mirror the driver history contract where practical:

- `status`: optional `RideStatus`
- `from`, `to`: optional ISO date-times
- `page`, `limit`: pagination, defaults `1` and `20`, max `100`
- `sort`: `requestedAt`, `createdAt`, or `status`, optionally with `:asc` or
  `:desc`; default `requestedAt:desc`

Response: `Paginated<Ride>` with the existing mapped `Ride` shape.

### Cash payments settle on completion

`POST /rides/:rideId/complete` currently creates every payment as `PENDING`.
The earnings endpoint defaults to `SUCCEEDED`, and card payment is disabled, so
a completed cash trip would never appear in driver earnings. That is not useful.

Decision:

- Cash rides create a `SUCCEEDED` payment with `processedAt` set to the
  completion time. The driver collected cash when the trip ended.
- Stripe rides continue to create a `PENDING` payment with no `processedAt`.
  They will become `SUCCEEDED` when card processing exists.
- A data migration settles existing cash payments that are still `PENDING`, so
  local and deployed test data does not silently disappear from earnings.

### Routes and navigation

- Rider history: `/history`.
- Driver history: `/driver/history`.
- Driver earnings: `/driver/earnings`.
- Rider top navigation gains `History`. There is still no rider bottom nav.
- Driver top and bottom navigation gain `Earnings` and `History`. The mobile
  bottom nav becomes: Drive, Earnings, History, Profile.

### Ride history content

Rider rows show:

- status badge and trip date
- pickup and destination addresses
- driver name/rating when assigned
- final fare when completed; no charge for cancelled trips
- distance when available

Driver rows show:

- status badge and trip date
- rider name, pickup, and destination
- rider fare and the driver's net earnings when a payment exists
- payment status when available

Both pages use simple status filters and pagination. There is no separate ride
detail page in this pass.

### Earnings page

The earnings page uses `GET /drivers/me/earnings` with the default `SUCCEEDED`
status. It shows:

- all-time net, gross, commission, and ride count
- a daily/weekly/monthly grouping toggle
- a compact bar list of recent periods
- a link to full ride history

Cash earnings appear immediately after completion. The page explains that card
payments are not available yet.

## API contract changes

- `GET /rides` (R4) becomes implemented for `RIDER` and returns rider history.
- `GET /drivers/me/rides` (D7) remains the driver history contract.
- `GET /drivers/me/earnings` (D8) keeps its default `SUCCEEDED` behavior.
- `POST /rides/:rideId/complete` (R8) creates `SUCCEEDED` cash payments and
  keeps Stripe `PENDING`.
- Add `20261108000000_settle_cash_payments` to backfill existing pending cash
  payments.

## Error and empty states

- History pages: loading skeleton, retryable error, no-ride empty state, and
  pagination states.
- Home recent rides: loading skeleton, retryable error, empty state, and a
  "View all" link when there is data.
- Earnings: loading skeleton, retryable error, and an empty state that points
  back to driving.
- Riders with no rides see the same friendly empty copy as today, not an error.
- Drivers with no earnings see "No earnings yet" with a link to Drive.

## Testing

- API unit tests for rider scoping, default terminal statuses, filters,
  pagination metadata, cash `SUCCEEDED`, and Stripe `PENDING`.
- Web API tests for the new URL construction.
- Format helper tests for money, trip dates, and earnings periods.
- Presentational component tests for rider/driver history rows, pagination, and
  the earnings summary.
- Navigation tests updated for the new links.
- Full API/web tests, typechecks, builds, and Prettier.

## Risks

- Changing cash payment status affects the completion receipt and any code that
  assumed `PENDING`. The UI already renders the status string, so it will show
  `SUCCEEDED`; tests and docs need updating.
- The rider history response uses the existing `Ride` mapper, which includes
  payment commission and driver earnings. That exposure already exists in the
  active ride payload and is not expanded in the UI. It remains a known
  security follow-up, not part of this feature.
- The backfill migration must only touch cash payments that are still pending.
  Stripe and failed payments are untouched.
