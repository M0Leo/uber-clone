import { CarFront, MapPin, Navigation, Star } from "lucide-react"

import { Card } from "@/components/ui/card"
import type { Ride } from "@/lib/ride-types"

const STATUS_COPY: Record<
  Ride["status"],
  { title: string; description: string }
> = {
  REQUESTED: {
    title: "Looking for a driver",
    description: "We're finding a nearby driver for your ride.",
  },
  ACCEPTED: {
    title: "Driver on the way",
    description: "Your driver is heading to your pickup.",
  },
  IN_PROGRESS: {
    title: "On the way",
    description: "You're on your way to your destination.",
  },
  COMPLETED: {
    title: "Ride completed",
    description: "This ride is complete.",
  },
  CANCELLED: {
    title: "Ride cancelled",
    description: "This ride was cancelled.",
  },
}

function statusDescription(ride: Ride): string {
  if (ride.status === "ACCEPTED") {
    return `${ride.driver?.fullName ?? "Your driver"} is heading to your pickup.`
  }

  return STATUS_COPY[ride.status].description
}

export function ActiveRideCard({ ride }: { ride: Ride }) {
  const status = STATUS_COPY[ride.status]
  const vehicle = ride.driver?.vehicle

  return (
    <Card className="rounded-2xl p-6">
      <div aria-live="polite">
        <p className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">
          Current ride
        </p>
        <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em]">
          {status.title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {statusDescription(ride)}
        </p>
      </div>

      {ride.status === "REQUESTED" && !ride.driver && (
        <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
          <span className="relative flex size-2.5 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-signal" />
          </span>
          Waiting for a driver to accept.
        </div>
      )}

      <div className="mt-5">
        <RoutePoint
          icon={MapPin}
          label="Pickup"
          value={ride.pickup.address}
        />

        <div
          aria-hidden
          className="ml-4 h-5 border-l border-dashed border-border"
        />

        <RoutePoint
          icon={Navigation}
          label="Destination"
          value={ride.dropoff.address}
        />
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4">
        <span className="text-sm text-muted-foreground">Estimated fare</span>
        <span className="text-lg font-semibold">
          {ride.currency} {ride.estimatedFare}
        </span>
      </div>

      {ride.driver && (
        <div className="mt-5 rounded-xl border bg-muted/30 p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
              <CarFront aria-hidden="true" className="size-4" />
            </span>

            <div className="min-w-0">
              <p className="font-medium">{ride.driver.fullName}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Star
                  aria-hidden="true"
                  className="size-3.5 fill-current"
                />
                {ride.driver.rating}
                <span aria-hidden="true">·</span>
                {ride.driver.totalRides} rides
              </p>
            </div>
          </div>

          {vehicle && (
            <p className="mt-3 text-sm text-muted-foreground">
              {vehicle.make} {vehicle.model} · {vehicle.color} ·{" "}
              <span className="font-medium text-foreground">
                {vehicle.plateNumber}
              </span>
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

function RoutePoint({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof MapPin
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">
          {label}
        </p>
        <p className="mt-0.5 line-clamp-2 text-sm font-medium leading-snug">
          {value}
        </p>
      </div>
    </div>
  )
}
