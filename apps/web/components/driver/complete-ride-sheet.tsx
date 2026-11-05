"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { Flag, Loader2, MapPin, Navigation, X } from "lucide-react"

import { FieldMessage, FormAlert } from "@/components/auth/form-message"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CompleteRideInput, Ride } from "@/lib/ride-types"

interface CompleteRideSheetProps {
  ride: Ride
  open: boolean
  isSubmitting: boolean
  error: string | null
  onSubmit: (input: CompleteRideInput) => void
  onClose: () => void
}

export function CompleteRideSheet(props: CompleteRideSheetProps) {
  if (!props.open) {
    return null
  }

  return <CompleteRideSheetContent {...props} />
}

function CompleteRideSheetContent({
  ride,
  isSubmitting,
  error,
  onSubmit,
  onClose,
}: CompleteRideSheetProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const distanceRef = useRef<HTMLInputElement>(null)
  const onCloseRef = useRef(onClose)
  const isSubmittingRef = useRef(isSubmitting)
  const [distance, setDistance] = useState(() =>
    formatDistance(ride.estimatedDistance)
  )
  const [duration, setDuration] = useState(() =>
    String(elapsedMinutes(ride.startedAt))
  )
  const [distanceError, setDistanceError] = useState<string | null>(null)
  const [durationError, setDurationError] = useState<string | null>(null)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    isSubmittingRef.current = isSubmitting
  }, [isSubmitting])

  useEffect(() => {
    distanceRef.current?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (!isSubmittingRef.current) {
          event.preventDefault()
          onCloseRef.current()
        }
        return
      }

      if (event.key !== "Tab") {
        return
      }

      const dialog = dialogRef.current

      if (!dialog) {
        return
      }

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      )

      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", handleKeyDown)

    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isSubmitting) {
      return
    }

    const nextDistanceError = validateDistance(distance)
    const nextDurationError = validateDuration(duration)

    setDistanceError(nextDistanceError)
    setDurationError(nextDurationError)

    if (nextDistanceError || nextDurationError) {
      return
    }

    onSubmit({
      actualDistance: distance.trim(),
      actualDuration: Number(duration),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden="true"
        data-testid="complete-ride-backdrop"
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="complete-ride-title"
        aria-describedby="complete-ride-description"
        tabIndex={-1}
        className="relative z-10 max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-background p-5 shadow-2xl outline-none sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              <Flag aria-hidden="true" className="size-3.5 text-signal" />
              Finish the trip
            </p>
            <h2
              id="complete-ride-title"
              className="mt-2 text-2xl font-medium tracking-[-0.04em]"
            >
              Complete this ride
            </h2>
            <p
              id="complete-ride-description"
              className="mt-1 text-sm leading-relaxed text-muted-foreground"
            >
              Check the distance and time before sending the receipt.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close completion form"
            onClick={onClose}
            disabled={isSubmitting}
            className="shrink-0 rounded-full"
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <div className="mt-4 rounded-2xl bg-muted/50 p-4">
          <RoutePoint
            icon={MapPin}
            label="Pickup"
            value={ride.pickup.address}
          />
          <div
            aria-hidden="true"
            className="ml-4 h-4 border-l border-dashed border-border"
          />
          <RoutePoint
            icon={Navigation}
            label="Destination"
            value={ride.dropoff.address}
          />
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="actual-distance">Distance (km)</Label>
              <Input
                ref={distanceRef}
                id="actual-distance"
                name="actualDistance"
                inputMode="decimal"
                autoComplete="off"
                value={distance}
                onChange={(event) => {
                  setDistance(event.target.value)
                  setDistanceError(null)
                }}
                aria-invalid={Boolean(distanceError)}
                aria-describedby={
                  distanceError ? "actual-distance-error" : undefined
                }
              />
              <FieldMessage
                id="actual-distance-error"
                message={distanceError ?? ""}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="actual-duration">Duration (minutes)</Label>
              <Input
                id="actual-duration"
                name="actualDuration"
                inputMode="numeric"
                autoComplete="off"
                value={duration}
                onChange={(event) => {
                  setDuration(event.target.value)
                  setDurationError(null)
                }}
                aria-invalid={Boolean(durationError)}
                aria-describedby={
                  durationError ? "actual-duration-error" : undefined
                }
              />
              <FieldMessage
                id="actual-duration-error"
                message={durationError ?? ""}
              />
            </div>
          </div>

          <FormAlert message={error} />

          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-12 rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="h-12 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
            >
              {isSubmitting ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  Completing…
                </>
              ) : (
                "Complete ride"
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function formatDistance(value: string): string {
  const amount = Number(value)

  if (!Number.isFinite(amount)) {
    return value
  }

  return amount.toFixed(2)
}

function elapsedMinutes(startedAt: string | null): number {
  if (!startedAt) {
    return 1
  }

  const started = new Date(startedAt).getTime()

  if (!Number.isFinite(started)) {
    return 1
  }

  return Math.max(1, Math.ceil((Date.now() - started) / 60_000))
}

function validateDistance(value: string): string | null {
  const trimmed = value.trim()

  if (!trimmed) {
    return "Enter the distance in kilometres."
  }

  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return "Use kilometres with up to two decimal places."
  }

  return Number(trimmed) > 0 ? null : "Distance must be greater than zero."
}

function validateDuration(value: string): string | null {
  const trimmed = value.trim()

  if (!trimmed) {
    return "Enter the ride duration."
  }

  if (!/^\d+$/.test(trimmed)) {
    return "Use a whole number of minutes."
  }

  return Number(trimmed) >= 1 ? null : "Duration must be at least 1 minute."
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
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="text-[10px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
          {label}
        </p>
        <p className="mt-0.5 line-clamp-2 text-sm leading-snug font-medium">
          {value}
        </p>
      </div>
    </div>
  )
}
