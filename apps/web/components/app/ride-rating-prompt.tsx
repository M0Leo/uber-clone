"use client"

import { useState } from "react"
import { Star } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useActiveRide, useRateRide } from "@/hooks/use-rides"

const DISMISSED_KEY = "relay:rating-prompt-dismissed"

function readDismissed(): string[] {
  if (typeof window === "undefined") {
    return []
  }

  try {
    const raw = window.sessionStorage.getItem(DISMISSED_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []

    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : []
  } catch {
    return []
  }
}

function writeDismissed(ids: string[]): void {
  if (typeof window === "undefined") {
    return
  }

  try {
    window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(ids))
  } catch {
    // Storage may be unavailable; dismissal still applies for this mount.
  }
}

export function RideRatingPrompt() {
  const activeRide = useActiveRide().data?.ride ?? null
  const rateRide = useRateRide()
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed())
  const [selected, setSelected] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const ride =
    activeRide?.status === "COMPLETED" &&
    activeRide.rating === null &&
    !dismissed.includes(activeRide.id)
      ? activeRide
      : null

  function dismiss(rideId: string): void {
    const next = Array.from(new Set([...readDismissed(), rideId]))
    writeDismissed(next)
    setDismissed(next)
    setSelected(0)
    setError(null)
  }

  async function handleSubmit(): Promise<void> {
    if (!ride || selected === 0) {
      return
    }

    setError(null)

    try {
      await rateRide.mutateAsync({ rideId: ride.id, rating: selected })
      dismiss(ride.id)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't submit your rating."
      )
    }
  }

  if (!ride) {
    return null
  }

  const driverName = ride.driver?.fullName ?? "your driver"

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ride-rating-title"
        className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-xl"
      >
        <h2
          id="ride-rating-title"
          className="text-lg font-semibold tracking-[-0.02em]"
        >
          Rate your ride
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          How was your ride with {driverName}?
        </p>

        <div
          role="radiogroup"
          aria-label="Rating"
          className="mt-5 flex items-center gap-1"
        >
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected === value}
              aria-label={`${value} star${value === 1 ? "" : "s"}`}
              onClick={() => setSelected(value)}
              className="rounded-md p-1.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Star
                aria-hidden="true"
                className={`size-7 ${value <= selected ? "fill-signal text-signal" : "text-muted-foreground"}`}
              />
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => dismiss(ride.id)}
          >
            Ignore
          </Button>
          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={selected === 0 || rateRide.isPending}
          >
            {rateRide.isPending ? "Submitting…" : "Submit rating"}
          </Button>
        </div>
      </div>
    </div>
  )
}
