"use client"

import { useEffect, useState, type FormEvent } from "react"
import {
  CarFront,
  Check,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  Star,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  useCancelRide,
  useRetryDispatch,
  useUpdateRideFare,
} from "@/hooks/use-rides"
import type { DispatchState, Ride } from "@/lib/ride-types"

const SEARCH_PROMPT_SECONDS = 60
const MAX_FARE_EGP = 1_000_000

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
    if (ride.arrivedAt) {
      return "Your driver has arrived."
    }

    return `${ride.driver?.fullName ?? "Your driver"} is heading to your pickup.`
  }

  return STATUS_COPY[ride.status].description
}

function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function searchContinuedKey(rideId: string): string {
  return `rider-search-continued:${rideId}`
}

function hasRememberedContinue(rideId: string): boolean {
  if (typeof window === "undefined") {
    return false
  }

  try {
    return window.sessionStorage.getItem(searchContinuedKey(rideId)) === "1"
  } catch {
    return false
  }
}

function rememberContinue(rideId: string): void {
  if (typeof window === "undefined") {
    return
  }

  try {
    window.sessionStorage.setItem(searchContinuedKey(rideId), "1")
  } catch {
    // The prompt still dismisses for this mounted card when storage is blocked.
  }
}

function useSearchElapsedSeconds(
  requestedAt: string,
  isSearching: boolean
): number {
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    if (!isSearching) {
      return
    }

    const interval = window.setInterval(() => setNow(Date.now()), 1_000)

    return () => window.clearInterval(interval)
  }, [isSearching, requestedAt])

  if (!isSearching || now === null) {
    return 0
  }

  return Math.max(
    0,
    Math.floor((now - new Date(requestedAt).getTime()) / 1_000)
  )
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function ActiveRideCard({
  ride,
  dispatchState,
}: {
  ride: Ride
  dispatchState: DispatchState | null
}) {
  const status = STATUS_COPY[ride.status]
  const vehicle = ride.driver?.vehicle
  const isSearching = ride.status === "REQUESTED"
  const canCancel = ride.status === "REQUESTED" || ride.status === "ACCEPTED"
  const retryDispatch = useRetryDispatch()
  const noDrivers = ride.status === "REQUESTED" && dispatchState === "NO_DRIVERS"
  const elapsedSeconds = useSearchElapsedSeconds(ride.requestedAt, isSearching)
  const [hasContinued, setHasContinued] = useState(() =>
    hasRememberedContinue(ride.id)
  )
  const showSearchPrompt =
    isSearching &&
    !noDrivers &&
    elapsedSeconds >= SEARCH_PROMPT_SECONDS &&
    !hasContinued
  const cancelRide = useCancelRide()
  const updateFare = useUpdateRideFare()
  const retryError =
    retryDispatch.error !== null
      ? errorMessage(
          retryDispatch.error,
          "Couldn't retry the search. Please try again."
        )
      : null
  const currentFare = Math.max(
    1,
    Math.min(MAX_FARE_EGP, Math.round(Number(ride.estimatedFare)))
  )
  const [fareDraft, setFareDraft] = useState(() => String(currentFare))
  const [fareError, setFareError] = useState<string | null>(null)

  const fareAmount = Number(fareDraft)
  const fareIsValid =
    Number.isInteger(fareAmount) &&
    fareAmount >= 1 &&
    fareAmount <= MAX_FARE_EGP
  const fareChanged = fareIsValid && fareAmount !== currentFare
  const fareValidationError =
    fareDraft.trim() === ""
      ? "Enter a fare before continuing."
      : !fareIsValid
        ? "Enter a whole fare between EGP 1 and 1,000,000."
        : null

  function handleKeepSearching(): void {
    rememberContinue(ride.id)
    setHasContinued(true)
  }

  function handleCancel(): void {
    cancelRide.mutate(ride.id)
  }

  function changeFare(delta: number): void {
    const base = fareIsValid ? fareAmount : currentFare
    const next = Math.min(MAX_FARE_EGP, Math.max(1, base + delta))

    setFareDraft(String(next))
    setFareError(null)
    updateFare.reset()
  }

  function handleFareChange(value: string): void {
    const next = value
      .replace(/\D/g, "")
      .replace(/^0+(?=\d)/, "")
      .slice(0, 7)

    setFareDraft(next)
    setFareError(null)
    updateFare.reset()
  }

  function handleFareSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (!fareIsValid || !fareChanged || updateFare.isPending) {
      return
    }

    updateFare.mutate(
      { rideId: ride.id, fare: fareAmount },
      {
        onSuccess: () => {
          setFareDraft(String(fareAmount))
          setFareError(null)
        },
        onError: (error) => {
          setFareError(
            errorMessage(error, "Couldn't update your fare. Please try again.")
          )
        },
      }
    )
  }

  const cancelError =
    cancelRide.error !== null
      ? errorMessage(cancelRide.error, "Couldn't cancel this ride.")
      : null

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

      {isSearching && !ride.driver && noDrivers && (
        <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <div role="alert">
            <h3 className="text-sm font-semibold text-foreground">
              No drivers available
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              We couldn&apos;t find a driver in your area right now. Try again
              or cancel this request.
            </p>
          </div>

          <Button
            type="button"
            onClick={() => retryDispatch.mutate(ride.id)}
            disabled={retryDispatch.isPending}
            className="mt-3 h-10 w-full rounded-xl bg-signal text-sm font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
          >
            {retryDispatch.isPending ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Retrying…
              </>
            ) : (
              <>
                <RotateCcw aria-hidden="true" className="size-4" />
                Retry search
              </>
            )}
          </Button>

          {retryError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {retryError}
            </p>
          )}
        </div>
      )}

      {isSearching && !ride.driver && !noDrivers && (
        <div className="mt-4 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <span className="relative flex size-2.5 shrink-0">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-signal" />
            </span>
            <span>Waiting for a driver to accept.</span>
            <span
              role="timer"
              aria-label={`Search time ${formatElapsed(elapsedSeconds)}`}
              className="ml-auto font-mono text-sm font-semibold text-foreground tabular-nums"
            >
              {formatElapsed(elapsedSeconds)}
            </span>
          </div>

          {showSearchPrompt && (
            <div
              role="status"
              className="mt-3 rounded-lg border bg-background p-3"
            >
              <p className="text-sm font-medium text-foreground">
                Still looking for a driver?
              </p>
              <p className="mt-1 text-xs">
                Keep searching, or cancel this ride request.
              </p>

              <div className="mt-3 flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={handleKeepSearching}
                >
                  Keep searching
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="flex-1"
                  onClick={handleCancel}
                  disabled={cancelRide.isPending}
                >
                  {cancelRide.isPending ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        className="size-3.5 animate-spin"
                      />
                      Cancelling…
                    </>
                  ) : (
                    <>
                      <X aria-hidden="true" className="size-3.5" />
                      Cancel ride
                    </>
                  )}
                </Button>
              </div>

              {cancelError && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {cancelError}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-5">
        <RoutePoint icon={MapPin} label="Pickup" value={ride.pickup.address} />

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

      {isSearching ? (
        <form
          onSubmit={handleFareSubmit}
          className="mt-5 border-t pt-4"
          aria-label="Update your fare"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Your fare</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Adjust with − / + or type an amount.
              </p>
            </div>
            <span className="text-xs font-medium text-muted-foreground">
              {ride.currency}
            </span>
          </div>

          <div className="mt-2.5 flex items-stretch gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="size-11"
              aria-label="Decrease fare by 1 EGP"
              onClick={() => changeFare(-1)}
              disabled={updateFare.isPending || fareAmount <= 1}
            >
              <Minus aria-hidden="true" className="size-4" />
            </Button>

            <div className="relative min-w-0 flex-1">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                {ride.currency}
              </span>
              <Input
                id={`fare-${ride.id}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={fareDraft}
                onChange={(event) => handleFareChange(event.target.value)}
                disabled={updateFare.isPending}
                aria-invalid={
                  fareValidationError || fareError ? true : undefined
                }
                aria-describedby={
                  fareValidationError || fareError
                    ? `fare-error-${ride.id}`
                    : `fare-hint-${ride.id}`
                }
                className="pl-14 text-lg font-semibold"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="size-11"
              aria-label="Increase fare by 1 EGP"
              onClick={() => changeFare(1)}
              disabled={updateFare.isPending || fareAmount >= MAX_FARE_EGP}
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          </div>

          <p
            id={`fare-hint-${ride.id}`}
            className="mt-1.5 text-xs text-muted-foreground"
          >
            Whole EGP only. This is the amount the driver sees.
          </p>

          {(fareValidationError || fareError) && (
            <p
              id={`fare-error-${ride.id}`}
              role="alert"
              className="mt-1.5 text-xs text-destructive"
            >
              {fareValidationError ?? fareError}
            </p>
          )}

          <Button
            type="submit"
            disabled={!fareIsValid || !fareChanged || updateFare.isPending}
            className="mt-2.5 h-10 w-full rounded-xl bg-signal text-sm font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
          >
            {updateFare.isPending ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Updating fare…
              </>
            ) : (
              <>
                <Check aria-hidden="true" className="size-4" />
                Submit &amp; continue searching
              </>
            )}
          </Button>
        </form>
      ) : (
        <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4">
          <span className="text-sm text-muted-foreground">
            {ride.status === "COMPLETED" ? "Final fare" : "Estimated fare"}
          </span>
          <span className="text-lg font-semibold">
            {ride.currency}{" "}
            {ride.status === "COMPLETED"
              ? (ride.finalFare ?? ride.estimatedFare)
              : ride.estimatedFare}
          </span>
        </div>
      )}

      {ride.driver && (
        <div className="mt-5 rounded-xl border bg-muted/30 p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
              <CarFront aria-hidden="true" className="size-4" />
            </span>

            <div className="min-w-0">
              <p className="font-medium">{ride.driver.fullName}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Star aria-hidden="true" className="size-3.5 fill-current" />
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

      {canCancel && !showSearchPrompt && (
        <div className="mt-5 border-t pt-4">
          <Button
            type="button"
            variant="destructive"
            className="h-10 w-full rounded-xl"
            onClick={handleCancel}
            disabled={cancelRide.isPending}
          >
            {cancelRide.isPending ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Cancelling…
              </>
            ) : (
              <>
                <X aria-hidden="true" className="size-4" />
                Cancel ride
              </>
            )}
          </Button>

          {cancelError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {cancelError}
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
        <p className="mt-0.5 line-clamp-2 text-sm leading-snug font-medium">
          {value}
        </p>
      </div>
    </div>
  )
}
