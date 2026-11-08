# Driver Web Experience — Design

Date: 2026-11-04
Status: Draft for review

## Intent

Give drivers a focused web console for the full shift: go online, see nearby ride requests, accept one within a 15-second offer window, manage the active ride through arrival and completion, share live location with the rider, and keep their profile and vehicle approved. The rider gets a live driver marker while the ride is active.

This stays inside the existing Relay web app. It reuses the current Next.js App Router structure, Tailwind/shadcn visual language, auth store, API client, and React Query conventions. It is a responsive, mobile-first web experience, not a separate native app.

## What is already decided

- Documents are deferred. There is no document upload, storage, review, or document approval UI in this pass.
- Rider-side live driver viewing is in scope now, not deferred.
- The 15-second offer is a per-driver display window, not a global reservation. The request remains available to other eligible drivers.
- If a driver rejects an offer, or lets its 15 seconds expire, that driver does not see the request again unless the rider changes the fare.
- The suppression is persisted server-side so a refresh or another device does not bring the request back.
- The accepted fare remains the agreed fare. Completion settles cash payments as `SUCCEEDED` with `processedAt`; Stripe payments remain `PENDING` until card processing is implemented. Commission stays at the existing 20%.
- Mark-as-arrived is real state, not local UI. It is visible to the rider.
- Driver accounts are routed away from the rider booking home.

## Goals

- A driver can go online only with an approved vehicle and a usable location.
- Requests appear one at a time with pickup, destination, distance to pickup, trip distance, fare, and a visible 15-second window.
- Accepting is atomic and first-accept-wins.
- Rejecting or timing out suppresses the request for that driver until the fare changes.
- The driver can navigate to pickup, mark arrival, start the trip, complete it, and see the resulting earnings.
- The driver keeps a fresh location while online and shares live location during an active ride; the assigned rider sees it on the active ride map.
- The driver profile shows account details, license number, vehicle details, and approval status. License number and vehicle details are editable; vehicle edits carry the existing approval reset and offline consequences.
- The experience is usable on a phone browser and expands cleanly to desktop.

## Non-goals

- Document uploads or document approval.
- True offer reservation, exclusive dispatch, or global offer expiry. Other drivers can still accept a request this driver rejected.
- Turn-by-turn in-app navigation. Navigate opens an external maps link.
- Driver cancellation of an accepted ride.
- In-app chat, calling, or rider-to-driver location sharing.
- Background location tracking after the browser tab is closed.
- Admin/support review screens for vehicles.
- Account profile editing beyond the driver license and vehicle data the API already supports.
- Changes to fare calculation, commission, or payment processing.
- Multi-stop rides.

## Anti-goals

- A second app shell or a separate design system.
- Fake success states for core actions. If arrival or location sharing cannot be persisted, the UI says so.
- Exposing a driver's location outside an active ride or to anyone other than the assigned rider.
- Showing a stale location as live.
- Blocking the driver console because the map tiles fail, geolocation is denied, or a single poll fails.
- Letting a driver keep seeing or accept an offer after its window has closed.

## Roles and routing

### Driver routes

- `/driver` — Driver Home and offer surface.
- `/driver/onboarding` — First-run driver profile and vehicle setup.
- `/driver/profile` — Driver Profile & Vehicle.
- `/driver/ride` — Active Ride.

### Rider routes

- `/` — Rider home and active ride.
- `/rides/new` — Rider booking flow.
- `/profile` — Existing account profile.

### Shell behaviour

- `AppHeader` becomes role-aware. The logo and home link point to `/driver` for drivers and `/` for riders.
- Driver navigation uses "Drive" and "Profile".
- On narrow screens, driver routes get a fixed bottom nav with Drive and Profile. The top header keeps the logo, theme toggle, and sign out. The driver page content gets enough bottom padding to clear the nav.
- On wider screens, the driver nav sits in the header like the current rider nav.
- A driver shell layout owns the driver profile/status queries and the incoming-offer surface. While the driver is online and available, an offer can appear over any driver route. The active ride route suppresses offers because the driver is unavailable.
- A driver profile gate handles first-run onboarding. `GET /drivers/me` returning `404 DRIVER_PROFILE_NOT_FOUND` sends the driver to `/driver/onboarding`; an existing profile sends them back to the requested driver route. The shell does not poll for offers until a driver profile exists.
- Sign-in and registration send drivers to `/driver` and riders to `/`.
- Route groups are guarded, not just the two home pages. Drivers are redirected out of the rider booking routes (`/` and `/rides/new`); riders are redirected out of `/driver/*`. Direct links to `/driver/ride`, `/driver/profile`, and `/driver/onboarding` follow the same guard. `/profile` remains a shared account page.
- The existing unauthenticated guard remains. Role checks happen after auth resolves, with the existing loading treatment rather than a flash of the wrong screen.

## First-run onboarding

A newly registered `DRIVER` starts with a `User` but no `Driver` profile. `/driver/onboarding` is the required first step.

- **Step 1 — License:** full name, email, and phone are shown read-only from the account. The driver enters a license number and submits `POST /drivers`.
- **Step 2 — Vehicle:** make, model, color, and plate number, submitted with `POST /drivers/me/vehicle`. This step can be completed now or skipped and finished later from the profile; the home blocks going online until a vehicle exists and is approved.
- **Completion:** the profile query is invalidated and the driver is sent to `/driver`. If the vehicle is `PENDING`, the home explains that approval is required before going online.
- If the driver already has a profile, `/driver/onboarding` redirects to `/driver` (or to `/driver/profile` when they arrived from a profile prompt). If a driver has a profile but no vehicle, the home and profile page link to the vehicle form rather than sending them back through license setup.
- Onboarding is a one-time setup flow, not a recurring settings screen.

## Driver Home

`/driver` is the operating console.

### Status card

The top of the page answers three questions: am I online, can I receive requests, and where am I?

- **Offline:** an obvious "Go online" switch and a short line explaining that going online makes the driver available for nearby requests.
- **Blocked:** if there is no vehicle, the vehicle is not approved, or there is no usable location, the switch is disabled and the card explains exactly what is missing. The vehicle case links to `/driver/profile`; a driver with no vehicle at all is offered the vehicle setup from there.
- **Online and available:** "You're online" with a live signal indicator, "Waiting for nearby requests", and the ability to go offline.
- **Online with an active ride:** the driver is not available for new requests. The card shows "On a ride" and a link to `/driver/ride`. Going offline is disabled until the active ride is finished.
- **Location:** show the latest known location as an address when reverse geocoding succeeds, with coordinates and a relative "updated X ago" line as fallback. Include an "Update location" action and a clear permission-denied state.

Going online requires an approved vehicle. It also requires a location in the web UI because the nearby-request query needs coordinates. The backend remains the source of truth for availability and active-ride restrictions.

### Map and wait state

- A map shows the driver's current position with a distinct driver marker and the existing geolocate control.
- When online and available, show a quiet waiting state: animated signal dot, "Waiting for nearby requests", and a short explanation that the nearest request will open automatically.
- When an active ride exists, show a "Ride in progress" card with a resume action instead of the waiting state. The home must not offer new requests while a ride is active.
- If the map fails, the status panels and offer flow still work.

### Data and polling

- Driver profile: `GET /drivers/me`.
- Active ride: `GET /rides/active`.
- Nearby requests: `GET /drivers/me/ride-requests` using the latest location and a 5 km radius.
- The requests query is enabled only when online, available, no offer is open, and no active ride exists. It polls roughly every 4–5 seconds.
- Location updates: request a fix when going online, refresh at most every 30 seconds while online, and every 10 seconds during an active ride. Pause while the tab is hidden and refresh when it becomes visible again. Online-only updates keep dispatch distances fresh; they are not exposed to the rider outside an active ride.
- The driver profile is refreshed after status, location, vehicle, and ride-state changes.

## Incoming Ride Offer

The offer is a modal/sheet in the driver shell, not a separate tab. It normally appears over Driver Home, but can also appear over `/driver/profile` so an online driver does not miss a request. It never appears while a ride is active. It should feel urgent but readable.

### Content

- Pickup address and destination address, using the same route-point language as the rider card.
- Distance to pickup.
- Trip distance and estimated duration.
- Estimated fare with currency.
- A 15-second countdown with a numeric timer and a progress bar/ring.
- Primary Accept action and secondary Reject action.
- A clear error area for accept failures or a request that disappeared.

### Behaviour

- The home selects the first visible request and asks the server to open its offer window: `POST /rides/:rideId/offer`.
- The server returns `expiresAt`; the client uses that server time for the countdown, not a fresh local 15 seconds.
- Accept calls `POST /rides/:rideId/accept`, sending the fare the driver saw. On success, navigate to `/driver/ride` and refresh profile, active ride, and requests.
- If the rider changed the fare before Accept, the API rejects with a clear "fare changed" error. The sheet closes, the new fare is eligible again, and the next poll can show it as a fresh offer.
- If another driver accepted first, the API returns the existing "no longer available" error. The sheet closes and the driver returns to the waiting state.
- Reject calls `POST /rides/:rideId/decline` with reason `REJECTED`.
- When the timer reaches zero, the client calls the same decline endpoint with reason `EXPIRED`, closes the sheet, and returns to the waiting state. Accept is disabled at zero.
- The sheet is not dismissed by clicking the backdrop. Accept and Reject are explicit. Escape and a visible close control both act as Reject.
- While the sheet is open, incoming poll results are ignored. After it closes, the next poll can surface the next request.
- If the offer-window request fails, the client does not start a countdown and does not show an accept action. It shows a small retryable error and returns to waiting.

### Why the request comes back only on a fare change

The server stores a per-ride, per-driver offer record with the fare at the time the offer was shown. The ride-request query excludes any ride where that driver already has an offer record at the ride's current fare. A fare change makes the stored fare different from the ride's new fare, so the ride becomes eligible again. Other drivers have no such record and are unaffected.

This survives refresh, new tabs, and different devices. It also means a driver who rejects a request will not be re-nagged by the same price.

## Active Ride

`/driver/ride` is driven by `GET /rides/active` for the driver. It is the single place for the current ride.

### States

- **No active ride:** a calm empty state with a link back to Driver Home.
- **Accepted:** "Heading to pickup" with pickup details, Navigate, Mark as arrived, and a live-location status.
- **Arrived:** `arrivedAt` is set. Show "At pickup" and make Start ride the primary action.
- **In progress:** "On the way" with destination details and Complete ride as the primary action.
- **Completed just now:** the completion response is held locally long enough to show a summary: final fare, commission, driver earnings, payment status (`SUCCEEDED` for cash, `PENDING` for Stripe), and a button back to Driver Home. A reload after completion returns to the empty state because the driver's active-ride endpoint excludes completed rides.
- **Cancelled by rider:** the active ride disappears on the next poll. The screen returns to the empty state and shows a short "This ride was cancelled" notice.

### Actions

- **Navigate to pickup:** opens an external maps directions URL for the pickup coordinates in a new tab. No in-app routing.
- **Mark as arrived:** `POST /rides/:rideId/arrive`. Enabled only for the assigned driver and an `ACCEPTED` ride. Idempotent if already arrived. The rider immediately sees the arrived state.
- **Start ride:** `POST /rides/:rideId/start`. The UI enables it only after arrival, and the API enforces the same rule. This is a deliberate tightening of the current lifecycle: a driver cannot start before marking arrival.
- **Complete ride:** opens a confirmation sheet. The API requires actual distance (two decimals) and actual duration (integer minutes). The sheet prefills distance from the ride estimate and duration from elapsed time since `startedAt` (minimum 1 minute), and lets the driver correct both. On success, show the completion summary.
- **Live location sharing:** active while the ride is accepted or in progress. A visible status says sharing is on, with the last update time. If permission is denied or the browser cannot provide a fix, the driver sees "Rider can't see your live location" with a retry; the ride remains usable. Stop sharing on completion, cancellation, or unmount.

### Layout

- A map shows pickup, destination, and the driver's own live position.
- A vertical progress indicator communicates Heading to pickup → Arrived → In progress → Complete.
- On mobile, the current primary action sits in a sticky bottom action area. On desktop, actions live in the ride card.
- Errors are inline and actionable: location denied, API failure, rider cancelled, ride no longer startable/completable.

## Driver Profile & Vehicle

`/driver/profile` uses the existing card language from the account profile. A driver without a `Driver` profile is sent through onboarding first; a driver with a profile but no vehicle sees the vehicle empty state here.

### Personal information

- Full name, email, phone, and photo/initials.
- Read-only in this pass. The driver API only supports license-number updates; account editing is out of scope.

### Driver license

- License number with an inline edit/save/cancel flow.
- Saving calls `PATCH /drivers/me` and refreshes the profile.
- Show validation and server errors in place.

### Vehicle

- No vehicle: an empty state and an add-vehicle form for make, model, color, and plate number.
- Existing vehicle: show make/model, color, plate, and approval badge.
- Edit calls the existing vehicle update endpoint.
- Before saving an edit, warn that changing the vehicle resets approval to `PENDING`, forces the driver offline/unavailable, and cannot happen during an active ride. If the API rejects because of an active ride, show that reason.
- No delete-vehicle UI in this pass.
- No dev-approve button in the driver UI. Vehicle approval remains out of band; the existing development endpoint stays a developer/testing tool.

### Approval status

- `APPROVED`: "Approved" in the positive/signal treatment.
- `PENDING`: "Under review" with an explanation that the driver cannot go online yet.
- `REJECTED`: "Needs attention" with a prompt to update the vehicle details or contact support.
- The status is vehicle approval. There is no separate driver-document approval in this pass.

## Rider live view

The rider's existing active ride experience gains live driver location.

- When the rider has an active ride with an assigned driver and status `ACCEPTED` or `IN_PROGRESS`, query `GET /rides/:rideId/driver-location` about every 5 seconds.
- Pass the location to the existing `RideMap` as a distinct driver marker. Do not re-fit the map on every update; fit once when the ride becomes active and move the marker afterward.
- Show a small live indicator with "Updated Xs ago". If the last update is older than roughly 30 seconds, say the location may be stale. If there is no location yet, say "Waiting for driver location."
- Stop the query on completion, cancellation, or when the ride is no longer active. The backend refuses location for non-active rides and non-participants.
- If the ride is `ACCEPTED` and `arrivedAt` is set, the status copy becomes "Your driver has arrived" while the live marker remains.
- The rider does not gain driver location during `REQUESTED` (there is no driver) or after completion.

## Backend contract

### Data changes

1. `Ride.arrivedAt DateTime?`
   - Set by the new arrival endpoint.
   - Mapped into the existing ride response as `arrivedAt: string | null`.
   - Added to the web ride type.

2. `RideOffer`
   - `id`
   - `rideId`
   - `driverId`
   - `fareAtOffer Decimal(10,2)`
   - `shownAt DateTime`
   - `expiresAt DateTime`
   - `resolution RideOfferResolution?` where the enum is `ACCEPTED | REJECTED | EXPIRED`
   - `resolvedAt DateTime?`
   - Relations to `Ride` and `Driver`.
   - Unique on `[rideId, driverId]`.
   - Index on `[driverId, rideId]` (the unique key covers most lookups) and `[rideId]`.
   - One row represents the latest offer window for that driver/ride. Re-showing after a fare change updates the row with the new fare, new timestamps, and a cleared resolution.

No document tables, storage, or upload endpoints are added.

### Endpoints

| Method | Path | Role | Behaviour |
| --- | --- | --- | --- |
| `POST` | `/drivers` | DRIVER | Existing first-run profile creation with `{ licenseNumber }`. Used only by onboarding. |
| `GET` | `/drivers/me` | DRIVER | Existing profile; now includes the vehicle approval and current location used by the UI. A 404 `DRIVER_PROFILE_NOT_FOUND` is the onboarding signal. |
| `PATCH` | `/drivers/me` | DRIVER | Existing license update. |
| `PATCH` | `/drivers/me/status` | DRIVER | Existing online/available update and approved-vehicle guard. |
| `PUT` | `/drivers/me/location` | DRIVER | Existing location update. |
| `GET` | `/drivers/me/ride-requests` | DRIVER | Existing nearby list, now filtering out rides this driver has an offer record for at the current fare. |
| `POST` | `/rides/:rideId/offer` | DRIVER | Re-checks that the ride is still `REQUESTED`, unassigned, and the driver is eligible; otherwise returns `RIDE_NOT_AVAILABLE`. Records that the driver was shown the offer and returns `{ rideId, fare, shownAt, expiresAt }`. Idempotent for the same fare; updates the window on a fare change. |
| `POST` | `/rides/:rideId/decline` | DRIVER | Body `{ reason: "REJECTED" \| "EXPIRED" }`. Resolves the offer row for the driver. Uses the stored offered fare, so a newer rider fare remains eligible. |
| `POST` | `/rides/:rideId/accept` | DRIVER | Existing accept, extended with the driver's expected fare. Rejects with a clear error if the fare changed, the offer expired, or the offer was already resolved. |
| `POST` | `/rides/:rideId/arrive` | DRIVER | Sets `arrivedAt` for own `ACCEPTED` ride. Idempotent. |
| `POST` | `/rides/:rideId/start` | DRIVER | Existing start; now requires `arrivedAt`. |
| `POST` | `/rides/:rideId/complete` | DRIVER | Unchanged. |
| `GET` | `/rides/active` | RIDER, DRIVER | Existing active-ride lookup; includes `arrivedAt` in the ride payload. |
| `GET` | `/rides/:rideId/driver-location` | RIDER | Returns `{ location: { latitude, longitude, updatedAt } \| null }` only when the rider owns the ride and the ride is `ACCEPTED` or `IN_PROGRESS`. Otherwise 404. |

Vehicle CRUD, rider fare updates, cancellation, earnings, history, and ratings remain as they are.

### Offer lifecycle

1. Driver Home fetches nearby requests. The server excludes rides with an offer record for this driver at the ride's current fare.
2. The client shows the first request and calls `POST /rides/:rideId/offer`.
3. The server re-checks that the ride is still `REQUESTED`, unassigned, and the driver is still eligible. It then creates or refreshes the offer row with the current fare and a 15-second `expiresAt`, and returns that deadline.
4. The client counts down from the server deadline.
5. **Accept:** the server checks the expected fare, the row's resolution, and `expiresAt`, then runs the existing atomic accept. On success, marks the row `ACCEPTED`.
6. **Reject:** the server marks the row `REJECTED`.
7. **Expiry:** the client calls decline with `EXPIRED`; the server marks the row `EXPIRED`. If the tab closes first, the row remains unresolved but `expiresAt` has passed; it is still hidden because the fare matches. A stale accept is rejected by the deadline check.
8. **Fare change:** the ride's fare differs from `fareAtOffer`, so the next nearby query returns it. The next `POST /offer` updates the row to the new fare and a fresh window.

Accept without a prior offer remains allowed for existing API clients. The offer checks apply when a row exists for that driver and fare.

### Helper rules

- The nearby-request filter must run before the result limit so hidden requests do not reduce the visible count incorrectly.
- The offer window is a server constant of 15 seconds. The client must not extend it.
- The rider location endpoint returns the last known location even if it is a little stale; the client labels staleness. It returns `null` when no location has ever been shared.
- The driver location is never added to the public driver profile or the general ride payload.
- Online-only location updates are for dispatch. The rider endpoint only serves them while the ride is `ACCEPTED` or `IN_PROGRESS`.
- The rider location endpoint checks ownership and active status before returning anything. Non-participants receive the same 404 as a missing ride.

### Errors

- `RIDE_OFFER_EXPIRED` — accept after the window.
- `RIDE_OFFER_UNAVAILABLE` — offer was rejected, expired, or already resolved.
- `RIDE_OFFER_CHANGED` — fare changed between display and accept.
- `ARRIVAL_REQUIRED` — start attempted before `arrivedAt`.
- Existing `RIDE_NOT_AVAILABLE`, `DRIVER_NOT_AVAILABLE`, `INVALID_RIDE_STATUS`, and vehicle approval errors remain.

## Edge cases

- **Fare changes while the offer is open:** accept fails with `RIDE_OFFER_CHANGED`; the client closes and re-offers the new fare on the next poll. Reject/expiry resolves the old fare and does not hide the new fare.
- **Driver refreshes during an offer:** the server already has the offer row at the current fare, so the ride is not returned again. The driver returns to waiting until the fare changes.
- **Two tabs show the same request:** `POST /offer` is idempotent for an active same-fare window; it returns the existing deadline rather than extending it. The second tab cannot reset the timer.
- **Another driver accepts first:** the current accept path returns `RIDE_NOT_AVAILABLE`; the sheet closes.
- **Request disappears before the offer is recorded:** `POST /offer` returns `RIDE_NOT_AVAILABLE`; the client does not start a countdown and returns to waiting.
- **Driver goes offline during an offer:** the request query stops. The sheet can still be resolved; the offer row remains suppressed at that fare.
- **Rider cancels during `ACCEPTED`:** the driver location query stops, the active ride disappears on the next poll, and the driver returns home.
- **Geolocation denied:** the driver sees a retry/permission message and cannot go online from the web UI until a location is available. During an active ride, the ride remains usable but the rider is told location is unavailable.
- **Stale driver location:** the rider sees the last known point with a stale label, not a confidently live marker.
- **Vehicle edit during an active ride:** the API rejects; the profile form surfaces the error and does not silently reset approval.
- **Completion fields:** prefilled distance and duration are editable, but the API's two-decimal distance and integer-minute validation remains authoritative.
- **Network failure while polling:** keep the last known status, show a quiet retry state, and do not invent a driver location or offer.
- **Map failure:** the offer sheet, status, and ride actions still work without the map.

## Accessibility

- The offer sheet is a proper modal: labelled, focus-managed, keyboard operable, and announced when it opens.
- The countdown uses `role="timer"` and text. Avoid announcing every second; announce meaningful thresholds and expiry.
- Accept, Reject, online toggle, and ride actions are real buttons with clear labels and visible focus.
- Status is never conveyed by color alone. Online, approval, arrival, and location freshness all have text.
- The bottom nav uses `aria-current`.
- Forms keep the existing label/error patterns; server errors are announced.
- Motion respects reduced-motion preferences; the countdown remains understandable without animation.

## Visual direction

- Reuse the existing tokens, typography, rounded cards, and signal accent. No new design system.
- Driver Home feels like a console: a strong online control, map, and a calm waiting state. The offer is the one loud moment.
- The offer uses a prominent countdown and a clear fare/distance hierarchy. Accept is the signal action; Reject stays secondary.
- Active Ride uses a progress timeline and a single obvious next action. The completed state is a receipt, not another control panel.
- Driver Profile uses the same section/card rhythm as the existing account profile, with approval badges.
- Desktop gets more map and side-by-side information; mobile stays single-column with sticky primary actions.

## Driver profile onboarding decision

A newly registered `DRIVER` starts without a `Driver` row. Registration creates only a `User`, and `POST /drivers` exists but no web flow calls it, so every `/drivers/me/*` request returns 404 until a profile exists. This pass adds the first-run onboarding flow described above. Driver profiles are not assumed to be pre-provisioned, and the UI has a clear recovery path if the profile is missing.

## Left to the builder

- Exact component breakdown and file naming.
- Accessible modal implementation details, including focus trap and Escape handling.
- Driver marker styling and map recentering details.
- Reverse-geocoding treatment for the driver's current location.
- Exact copy, empty-state illustrations, and badge treatments.
- Test organization and fixture details.
- Migration name and any repository-specific documentation updates.

## Verification

- Backend tests cover offer creation/filtering, same-fare suppression, fare-change re-offer, expiry, reject, accept guard, arrival, start-before-arrival, rider location authorization, and active-ride restrictions.
- Web tests cover role routing, first-run onboarding, online gating, offer countdown/accept/reject, hidden-after-expiry, profile edits, active-ride transitions, and rider live-location rendering.
- Manual two-session check: a new driver completes onboarding, gets a vehicle approved, goes online; rider creates a ride; driver sees the offer, accepts, shares location; rider sees the marker; driver marks arrived, starts, completes; rider sees completion; a cash payment is `SUCCEEDED` and a Stripe payment is `PENDING`.
- Manual rejection check: reject a ride, refresh the driver, confirm it stays hidden; change the rider fare, confirm it reappears with a fresh window.
- Existing rider and driver API tests still pass.
- The driver flow works with the browser geolocation permission denied and with map tiles unavailable.
