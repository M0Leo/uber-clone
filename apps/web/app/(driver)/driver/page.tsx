"use client"

import Link from "next/link"
import { ArrowRight, MapPin, Navigation } from "lucide-react"

import { RideMap } from "@/components/app/ride-map"
import { DriverStatusCard } from "@/components/driver/driver-status-card"
import { LocationSummary } from "@/components/driver/location-summary"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useDriverLocation } from "@/components/driver/driver-location-context"
import {
  useDriverProfile,
  useUpdateDriverStatus,
} from "@/hooks/use-driver-profile"
import { useActiveRide } from "@/hooks/use-rides"
import { deriveDriverAvailability } from "@/lib/driver-state"

export default function DriverHomePage() {
  const profileQuery = useDriverProfile()
  const activeRideQuery = useActiveRide()
  const updateStatus = useUpdateDriverStatus()
  const location = useDriverLocation()
  const profile = profileQuery.data
  const activeRide = activeRideQuery.data?.ride ?? null
  const hasActiveRide =
    activeRide?.status === "ACCEPTED" || activeRide?.status === "IN_PROGRESS"

  if (!profile) {
    return null
  }

  const coordinates =
    location.coordinates ??
    (profile.currentLocation
      ? {
          latitude: profile.currentLocation.latitude,
          longitude: profile.currentLocation.longitude,
        }
      : null)
  const updatedAt =
    location.updatedAt ?? profile.currentLocation?.updatedAt ?? null
  const availability = deriveDriverAvailability({
    profile,
    hasActiveRide,
    coordinates,
    locationStatus: location.status,
  })

  function toggleStatus() {
    if (!profile) return

    const nextOnline = !profile.isOnline
    updateStatus.mutate({
      isOnline: nextOnline,
      isAvailable: nextOnline,
      latitude: coordinates?.latitude,
      longitude: coordinates?.longitude,
    })
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <div className="mb-7">
        <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
          Driver console
        </p>
        <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
          {profile.isOnline ? "You're on the road" : "Ready when you are"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {profile.user.fullName.split(/\s+/)[0]}, manage your availability and
          see your current position.
        </p>
      </div>

      {updateStatus.isError && (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {updateStatus.error instanceof Error
            ? updateStatus.error.message
            : "Unable to update your availability. Please try again."}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <DriverStatusCard
            availability={availability}
            isUpdating={updateStatus.isPending}
            onToggle={toggleStatus}
            onRetryLocation={location.refresh}
          />

          <LocationSummary
            coordinates={coordinates}
            updatedAt={updatedAt}
            status={location.status}
            onRefresh={location.refresh}
          />

          {activeRide && (
            <Card className="rounded-3xl p-6">
              <div className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
                <Navigation className="size-3.5 text-signal" />
                Ride in progress
              </div>
              <h2 className="mt-2 text-xl font-medium tracking-[-0.03em]">
                Resume your active ride
              </h2>
              <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-signal" />
                  <span className="truncate">{activeRide.pickup.address}</span>
                </p>
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0" />
                  <span className="truncate">{activeRide.dropoff.address}</span>
                </p>
              </div>
              <Link
                href="/driver/ride"
                className={buttonVariants({
                  className:
                    "mt-5 h-10 w-full rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90",
                })}
              >
                Resume ride
                <ArrowRight className="size-4" />
              </Link>
            </Card>
          )}

          {availability === "online" && !activeRide && (
            <Card className="rounded-3xl p-6">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="animate-signal-pulse size-2.5 rounded-full bg-signal"
                />
                <div>
                  <h2 className="text-lg font-medium tracking-[-0.02em]">
                    Waiting for nearby requests
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    The nearest request will open automatically. Keep this tab
                    open while you wait.
                  </p>
                </div>
              </div>
            </Card>
          )}

          {updateStatus.isError && (
            <Button
              type="button"
              variant="outline"
              onClick={() => updateStatus.reset()}
              className="w-full rounded-xl"
            >
              Dismiss
            </Button>
          )}
        </div>

        <section
          aria-label="Driver map"
          className="min-h-125 overflow-hidden rounded-3xl border border-border bg-muted/30"
        >
          <RideMap driverLocation={coordinates} />
        </section>
      </div>
    </div>
  )
}
