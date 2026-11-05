"use client"

import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { DriverAvailability } from "@/lib/driver-state"
import { cn } from "@/lib/utils"

interface DriverStatusCardProps {
  availability: DriverAvailability
  isUpdating?: boolean
  onToggle: () => void
  onRetryLocation: () => void
}

const vehicleAvailability: DriverAvailability[] = [
  "vehicle-missing",
  "vehicle-pending",
  "vehicle-rejected",
]

const locationAvailability: DriverAvailability[] = [
  "location-missing",
  "location-denied",
]

function statusCopy(availability: DriverAvailability) {
  switch (availability) {
    case "online":
      return {
        title: "You're online",
        description: "Waiting for nearby requests",
      }
    case "on-ride":
      return {
        title: "On a ride",
        description: "Finish the current ride before accepting new requests.",
      }
    case "vehicle-missing":
      return {
        title: "Add your vehicle",
        description:
          "You need an approved vehicle before you can go online. Add your vehicle profile to continue.",
      }
    case "vehicle-pending":
      return {
        title: "Vehicle approval required",
        description:
          "Your vehicle is waiting for approval. You can go online once it's approved.",
      }
    case "vehicle-rejected":
      return {
        title: "Vehicle approval required",
        description:
          "Your vehicle was not approved. Update it from your profile before going online.",
      }
    case "location-denied":
      return {
        title: "Location permission needed",
        description:
          "Location permission is required to go online. Allow location access and try again.",
      }
    case "location-missing":
      return {
        title: "Finding your location",
        description:
          "We need a location before you can go online. Update your location to continue.",
      }
    default:
      return {
        title: "You're offline",
        description:
          "Go online to start receiving nearby ride requests. You can go offline at any time.",
      }
  }
}

export function DriverStatusCard({
  availability,
  isUpdating = false,
  onToggle,
  onRetryLocation,
}: DriverStatusCardProps) {
  const copy = statusCopy(availability)
  const isOnline = availability === "online"
  const isOnRide = availability === "on-ride"
  const isBlocked =
    isOnRide ||
    vehicleAvailability.includes(availability) ||
    locationAvailability.includes(availability)
  const showVehicleLink = vehicleAvailability.includes(availability)
  const showLocationRetry = locationAvailability.includes(availability)
  const toggleLabel = isOnline || isOnRide ? "Go offline" : "Go online"

  return (
    <Card className="w-full rounded-3xl p-6 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Availability
          </p>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-medium tracking-[-0.035em]">
            {isOnline && (
              <span
                aria-hidden="true"
                className="animate-signal-pulse size-2.5 rounded-full bg-signal"
              />
            )}
            {copy.title}
          </h2>
          <p
            aria-live="polite"
            className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground"
          >
            {copy.description}
          </p>
        </div>

        <span
          aria-hidden="true"
          className={cn(
            "size-2.5 shrink-0 rounded-full",
            isOnline ? "bg-signal" : "bg-muted-foreground/35"
          )}
        />
      </div>

      {isBlocked && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {showVehicleLink && (
            <Link
              href="/driver/profile"
              className="text-sm font-medium text-signal underline decoration-signal/40 underline-offset-4 hover:text-signal/80"
            >
              Review vehicle profile
            </Link>
          )}

          {isOnRide && (
            <Link
              href="/driver/ride"
              className="text-sm font-medium text-signal underline decoration-signal/40 underline-offset-4 hover:text-signal/80"
            >
              Open active ride
            </Link>
          )}

          {showLocationRetry && (
            <Button
              type="button"
              variant="outline"
              onClick={onRetryLocation}
              className="h-9 rounded-xl"
            >
              Try again
            </Button>
          )}
        </div>
      )}

      <Button
        type="button"
        onClick={onToggle}
        disabled={isBlocked || isUpdating}
        aria-label={toggleLabel}
        className={cn(
          "mt-6 h-12 w-full rounded-2xl text-[15px] font-semibold",
          isOnline
            ? "bg-foreground text-background hover:bg-foreground/85"
            : "bg-signal text-signal-foreground hover:bg-signal/90"
        )}
      >
        {isUpdating ? "Updating…" : toggleLabel}
      </Button>
    </Card>
  )
}
