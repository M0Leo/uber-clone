"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowRight,
  Flag,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  RotateCcw,
  X,
} from "lucide-react"

import { RideMap } from "@/components/app/ride-map"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useDriverLocation } from "@/components/driver/driver-location-context"
import type { DriverLocationState } from "@/hooks/use-driver-location"
import {
  useArrivalRoute,
  useArriveRide,
  useCancelRide,
  useCompleteRide,
  useStartRide,
} from "@/hooks/use-rides"
import { formatUpdatedAgo, formatWholeEgp } from "@/lib/format"
import type {
  CompleteRideInput,
  Ride,
  RideCompletionResponse,
} from "@/lib/ride-types"
import { cn } from "@/lib/utils"
import { CompleteRideSheet } from "./complete-ride-sheet"
import { CompletionReceipt } from "./completion-receipt"
import { RideProgress } from "./ride-progress"

interface ActiveDriveProps {
  ride: Ride
  onCompleted?: (result: RideCompletionResponse) => void
}

export function ActiveDrive({ ride, onCompleted }: ActiveDriveProps) {
  const router = useRouter()
  const location = useDriverLocation()
  const arrivalRouteQuery = useArrivalRoute(ride, location.coordinates)
  const arriveRide = useArriveRide()
  const startRide = useStartRide()
  const completeRide = useCompleteRide()
  const cancelRide = useCancelRide()
  const [isCompletionOpen, setIsCompletionOpen] = useState(false)
  const [completion, setCompletion] = useState<RideCompletionResponse | null>(
    null
  )
  const [completionError, setCompletionError] = useState<string | null>(null)
  const isArrived = ride.status === "ACCEPTED" && ride.arrivedAt !== null
  const isInProgress = ride.status === "IN_PROGRESS"
  const arrivalRoute =
    ride.status === "ACCEPTED" && !isArrived
      ? (arrivalRouteQuery.data?.route ?? null)
      : null
  const actionError =
    mutationError(arriveRide.error) ??
    mutationError(startRide.error) ??
    mutationError(cancelRide.error)

  function openCompletion() {
    setCompletionError(null)
    setIsCompletionOpen(true)
  }

  function closeCompletion() {
    if (completeRide.isPending) {
      return
    }

    setCompletionError(null)
    setIsCompletionOpen(false)
  }

  async function handleComplete(input: CompleteRideInput) {
    setCompletionError(null)

    try {
      const result = await completeRide.mutateAsync({
        rideId: ride.id,
        input,
      })

      setIsCompletionOpen(false)
      setCompletion(result)
      onCompleted?.(result)
    } catch (error) {
      setCompletionError(
        errorMessage(error, "Unable to complete this ride. Please try again.")
      )
    }
  }

  if (completion) {
    return (
      <CompletionReceipt
        result={completion}
        onDone={() => router.push("/driver")}
      />
    )
  }

  const copy = statusCopy(ride)

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="space-y-4">
        <Card className="overflow-visible rounded-3xl p-6 sm:p-7">
          <div aria-live="polite">
            <p className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              <span
                aria-hidden="true"
                className="animate-signal-pulse size-2 rounded-full bg-signal"
              />
              Current ride
            </p>
            <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
              {copy.title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {copy.description}
            </p>
          </div>

          <div className="mt-5">
            <RoutePoint
              icon={MapPin}
              label="Pickup"
              value={ride.pickup.address}
            />
            <div
              aria-hidden="true"
              className="ml-4 h-5 border-l border-dashed border-border"
            />
            <RoutePoint
              icon={Navigation}
              label="Destination"
              value={ride.dropoff.address}
            />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Detail label="Distance" value={`${ride.estimatedDistance} km`} />
            <Detail
              label="Estimated fare"
              value={`${ride.currency} ${formatWholeEgp(ride.estimatedFare)}`}
            />
          </div>

          <RideProgress ride={ride} />
          <LiveLocationStatus location={location} />

          <div
            className={cn(
              "mt-5 border-t border-border/70 pt-5",
              "max-md:sticky max-md:bottom-20 max-md:z-20 max-md:-mx-2 max-md:rounded-2xl max-md:border max-md:bg-background/95 max-md:p-3 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:shadow-xl max-md:backdrop-blur"
            )}
          >
            {actionError && (
              <p
                role="alert"
                className="mb-3 rounded-xl border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {actionError}
              </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              {ride.status === "ACCEPTED" && (
                <a
                  href={mapsDirectionsUrl(ride, location.coordinates)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "h-12 flex-1 rounded-xl"
                  )}
                >
                  <Navigation aria-hidden="true" className="size-4" />
                  Navigate
                </a>
              )}

              {ride.status === "ACCEPTED" && !isArrived && (
                <Button
                  type="button"
                  onClick={() => arriveRide.mutate(ride.id)}
                  disabled={arriveRide.isPending}
                  className="h-12 flex-1 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
                >
                  {arriveRide.isPending ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        className="size-4 animate-spin"
                      />
                      Marking arrived…
                    </>
                  ) : (
                    <>
                      Mark as arrived
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </>
                  )}
                </Button>
              )}

              {isArrived && (
                <Button
                  type="button"
                  onClick={() => startRide.mutate(ride.id)}
                  disabled={startRide.isPending}
                  className="h-12 flex-1 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
                >
                  {startRide.isPending ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        className="size-4 animate-spin"
                      />
                      Starting…
                    </>
                  ) : (
                    <>
                      Start ride
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </>
                  )}
                </Button>
              )}

              {isInProgress && (
                <Button
                  type="button"
                  onClick={openCompletion}
                  disabled={completeRide.isPending}
                  className="h-12 flex-1 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
                >
                  Complete ride
                  <Flag aria-hidden="true" className="size-4" />
                </Button>
              )}

              {ride.status === "ACCEPTED" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => cancelRide.mutate(ride.id)}
                  disabled={cancelRide.isPending}
                  className="h-12 rounded-xl"
                >
                  {cancelRide.isPending ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <X aria-hidden="true" className="size-4" />
                  )}
                  {cancelRide.isPending ? "Cancelling…" : "Cancel ride"}
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <section
        aria-label="Ride map"
        className="min-h-80 overflow-hidden rounded-3xl border border-border bg-muted/30 lg:min-h-125"
      >
        <RideMap
          pickup={ride.pickup}
          dropoff={ride.dropoff}
          route={ride.route}
          arrivalRoute={arrivalRoute}
          driverLocation={location.coordinates}
        />
      </section>

      <CompleteRideSheet
        ride={ride}
        open={isCompletionOpen}
        isSubmitting={completeRide.isPending}
        error={completionError}
        onSubmit={handleComplete}
        onClose={closeCompletion}
      />
    </div>
  )
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000)

    return () => window.clearInterval(interval)
  }, [])

  return now
}

function LiveLocationStatus({ location }: { location: DriverLocationState }) {
  const now = useNow()
  const hasFailed =
    location.status === "denied" ||
    location.status === "unavailable" ||
    Boolean(location.error)
  const lastShared = location.lastSharedAt
    ? new Date(location.lastSharedAt).getTime()
    : null
  const isRecent =
    lastShared !== null &&
    Number.isFinite(lastShared) &&
    now - lastShared < 60_000

  if (!hasFailed && isRecent && location.lastSharedAt) {
    return (
      <div
        role="status"
        className="mt-5 flex items-center gap-3 rounded-2xl border border-signal/25 bg-signal/5 px-4 py-3"
      >
        <span
          aria-hidden="true"
          className="animate-signal-pulse size-2 shrink-0 rounded-full bg-signal"
        />
        <div>
          <p className="text-sm font-medium">Sharing live location</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatUpdatedAgo(location.lastSharedAt)}
          </p>
        </div>
      </div>
    )
  }

  if (hasFailed || location.status === "ready") {
    return (
      <div
        role="status"
        className="mt-5 rounded-2xl border border-amber-500/25 bg-amber-500/5 px-4 py-3"
      >
        <div className="flex items-start gap-3">
          <Radio
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
          />
          <div className="min-w-0">
            <p className="text-sm font-medium">
              Rider can&apos;t see your live location
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {location.error ??
                "Your ride still works. Retry to keep the rider updated."}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={location.refresh}
            className="ml-auto h-8 shrink-0 rounded-lg px-2.5"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            Retry location
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-5 rounded-2xl border border-border/70 px-4 py-3">
      <p className="text-sm font-medium">
        {location.status === "locating"
          ? "Finding your location…"
          : "Waiting for your location"}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Location sharing starts as soon as your browser provides a fix.
      </p>
    </div>
  )
}

function statusCopy(ride: Ride): { title: string; description: string } {
  if (ride.status === "IN_PROGRESS") {
    return {
      title: "On the way",
      description:
        "Follow the route to the destination, then complete the ride.",
    }
  }

  if (ride.status === "ACCEPTED" && ride.arrivedAt) {
    return {
      title: "At pickup",
      description:
        "Your rider has been notified. Start the trip when they're in the car.",
    }
  }

  return {
    title: "Heading to pickup",
    description:
      "Drive to the pickup point and mark your arrival when you're there.",
  }
}

function mapsDirectionsUrl(
  ride: Ride,
  origin: { latitude: number; longitude: number } | null
): string {
  const originParam = origin
    ? `&origin=${origin.latitude},${origin.longitude}`
    : ""

  return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${ride.pickup.latitude},${ride.pickup.longitude}`
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function mutationError(error: unknown): string | null {
  return error
    ? errorMessage(error, "Something went wrong. Please try again.")
    : null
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

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 px-3 py-2.5">
      <p className="text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 truncate text-xs font-semibold">{value}</p>
    </div>
  )
}
