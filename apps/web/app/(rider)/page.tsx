"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, MapPin, Navigation } from "lucide-react"

import { ActiveRideCard } from "@/components/app/active-ride-card"
import { DriverLocationStatus } from "@/components/app/driver-location-status"
import { PlaceSearch } from "@/components/app/place-search"
import { RecentRidesCard } from "@/components/rider/recent-rides-card"
import { RideMap } from "@/components/app/ride-map"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useMapPlacePicker } from "@/hooks/use-map-place-picker"
import { usePaymentReturnNotice } from "@/hooks/use-payment-return"
import { usePendingPayment } from "@/hooks/use-payments"
import {
  useActiveRide,
  useNearbyDrivers,
  useRideEstimate,
  useRiderDriverLocation,
} from "@/hooks/use-rides"
import { writeBookingDraft } from "@/lib/booking-draft"
import { selectMapRoute } from "@/lib/map-route"
import type { Place } from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"

export default function HomePage() {
  const user = useAuthStore((state) => state.user)
  const router = useRouter()
  const [pickup, setPickup] = useState<Place | null>(null)
  const [dropoff, setDropoff] = useState<Place | null>(null)
  const activeRideQuery = useActiveRide()
  const activeRide = activeRideQuery.data?.ride ?? null
  const pendingPaymentQuery = usePendingPayment()
  const isPaymentReturn = usePaymentReturnNotice()
  const driverLocationQuery = useRiderDriverLocation(activeRide)
  const nearbyDriversQuery = useNearbyDrivers(activeRide)
  const showDriverLocation =
    activeRide?.status === "ACCEPTED" || activeRide?.status === "IN_PROGRESS"
  const driverLocation = showDriverLocation
    ? (driverLocationQuery.data?.location ?? null)
    : null
  const mapPickup = activeRide?.pickup ?? pickup
  const mapDropoff = activeRide?.dropoff ?? dropoff
  const mapEstimate = useRideEstimate(mapPickup, mapDropoff)
  const { activeTarget, setActiveTarget, isResolving, handleMapClick } =
    useMapPlacePicker({
      dropoff,
      setPickup,
      setDropoff,
    })
  const canChooseRide = pickup !== null && dropoff !== null && !isResolving
  const canPickOnMap =
    !activeRide && !activeRideQuery.isLoading && !activeRideQuery.isError
  const mapRoute = selectMapRoute({
    activeRoute: activeRide?.route,
    estimateRoute: mapEstimate.data?.route,
    isEstimateFetching: mapEstimate.isFetching,
  })

  function handlePickupChange(place: Place | null): void {
    setPickup(place)

    if (!place) {
      setActiveTarget("pickup")
    } else if (!dropoff) {
      setActiveTarget("dropoff")
    }
  }

  function handleDropoffChange(place: Place | null): void {
    setDropoff(place)

    if (!place) {
      setActiveTarget("dropoff")
    }
  }

  function handleChooseRide(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (!pickup || !dropoff || isResolving) {
      return
    }

    writeBookingDraft({ pickup, dropoff })
    router.push("/rides/new")
  }

  if (!user) {
    return null
  }

  const firstName = user.fullName.trim().split(/\s+/)[0] || "there"
  const paymentReturnPending =
    pendingPaymentQuery.isLoading ||
    pendingPaymentQuery.isFetching ||
    Boolean(pendingPaymentQuery.data?.payment)
  const paymentReturnTitle = pendingPaymentQuery.isError
    ? "Couldn't check your payment"
    : paymentReturnPending
      ? "Confirming your payment"
      : "Payment confirmed"
  const paymentReturnMessage = pendingPaymentQuery.isError
    ? "We'll keep checking in the background. If it stays unpaid, try again in a moment."
    : paymentReturnPending
      ? "We're checking the latest status with Stripe. This page will update when it's ready."
      : "Your payment is confirmed. You're ready to book another ride."

  return (
    <div className="min-h-svh bg-background">
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        <div className="mb-6 sm:mb-8">
          <p className="text-sm text-muted-foreground">Welcome back,</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">
            Where to, {firstName}?
          </h1>
        </div>

        <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)] lg:grid-rows-[auto_auto]">
          <div className="order-1 lg:col-start-1 lg:row-start-1">
            {isPaymentReturn && (
              <Card
                role="status"
                aria-live="polite"
                className="mb-3 rounded-2xl border-signal/30 bg-signal/5 p-4"
              >
                <h2 className="text-sm font-semibold tracking-[-0.02em]">
                  {paymentReturnTitle}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {paymentReturnMessage}
                </p>
              </Card>
            )}

            {activeRideQuery.isLoading ? (
              <Card role="status" className="animate-pulse rounded-2xl p-6">
                <span className="sr-only">Loading active ride</span>
                <div aria-hidden className="space-y-3">
                  <div className="h-3 w-24 rounded-full bg-muted" />
                  <div className="h-5 w-40 rounded-full bg-muted" />
                  <div className="h-4 w-56 rounded-full bg-muted" />
                  <div className="mt-6 h-11 rounded-xl bg-muted" />
                  <div className="h-11 rounded-xl bg-muted" />
                  <div className="mt-6 h-11 rounded-xl bg-muted" />
                </div>
              </Card>
            ) : activeRideQuery.isError && !activeRide ? (
              <Card role="alert" className="rounded-2xl p-6">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em]">
                    Couldn&apos;t load your ride
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Check your connection and try again. We won&apos;t start a
                    new booking until we know whether you already have an active
                    ride.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void activeRideQuery.refetch()}
                  disabled={activeRideQuery.isFetching}
                  className="mt-5 h-10 w-full rounded-xl"
                >
                  {activeRideQuery.isFetching ? "Trying again…" : "Try again"}
                </Button>
              </Card>
            ) : activeRide ? (
              <div className="space-y-3">
                <ActiveRideCard key={activeRide.id} ride={activeRide} />

                {showDriverLocation && (
                  <DriverLocationStatus
                    location={driverLocation}
                    isError={driverLocationQuery.isError}
                  />
                )}

                {activeRideQuery.isError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    Couldn&apos;t refresh your ride status.{" "}
                    <button
                      type="button"
                      onClick={() => void activeRideQuery.refetch()}
                      className="font-medium underline underline-offset-4"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <Card className="overflow-visible rounded-2xl p-6">
                  <div className="mb-5">
                    <h2 className="text-lg font-semibold tracking-[-0.02em]">
                      Book a ride
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Enter your pickup and destination.
                    </p>
                  </div>

                  <form onSubmit={handleChooseRide} className="space-y-3">
                    <PlaceSearch
                      id="home-pickup"
                      label="Pickup location"
                      placeholder="Pickup location"
                      icon={MapPin}
                      value={pickup}
                      onValueChange={handlePickupChange}
                      onFocus={() => setActiveTarget("pickup")}
                    />

                    <div
                      aria-hidden
                      className="ml-4 h-5 border-l border-dashed border-border"
                    />

                    <PlaceSearch
                      id="home-destination"
                      label="Destination"
                      placeholder="Where to?"
                      icon={Navigation}
                      value={dropoff}
                      onValueChange={handleDropoffChange}
                      onFocus={() => setActiveTarget("dropoff")}
                    />

                    <Button
                      type="submit"
                      disabled={!canChooseRide}
                      className="group h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
                    >
                      Choose ride
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 transition-transform group-hover:translate-x-0.5"
                      />
                    </Button>
                  </form>
                </Card>
              </div>
            )}
          </div>

          <section
            aria-label="Map"
            className="relative order-2 min-h-125 overflow-hidden rounded-2xl border bg-muted/30 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-155"
          >
            <RideMap
              pickup={mapPickup}
              dropoff={mapDropoff}
              route={mapRoute}
              driverLocation={driverLocation}
              nearbyDrivers={nearbyDriversQuery.data?.drivers}
              activeTarget={activeTarget}
              onActiveTargetChange={setActiveTarget}
              onMapClick={canPickOnMap ? handleMapClick : undefined}
              isResolving={isResolving}
            />
          </section>

          <RecentRidesCard className="order-3 lg:col-start-1 lg:row-start-2" />
        </div>
      </main>
    </div>
  )
}
