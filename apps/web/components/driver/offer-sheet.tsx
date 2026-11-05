"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowRight, Loader2, MapPin, Navigation, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { RideRequestSummary } from "@/lib/driver-types"
import { formatWholeEgp } from "@/lib/format"
import type { RideOfferWindow } from "@/lib/ride-types"
import { OfferCountdown, secondsUntil } from "./offer-countdown"

type OfferSheetOffer = RideOfferWindow &
  Partial<
    Pick<
      RideRequestSummary,
      | "pickup"
      | "dropoff"
      | "estimatedDistance"
      | "estimatedDuration"
      | "estimatedFare"
      | "distanceToPickupKm"
    >
  >

interface OfferSheetProps {
  offer: OfferSheetOffer
  isAccepting: boolean
  error: string | null
  onAccept: () => void
  onReject: () => void
  onExpire: () => void
}

export function OfferSheet({
  offer,
  isAccepting,
  error,
  onAccept,
  onReject,
  onExpire,
}: OfferSheetProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const acceptRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onRejectRef = useRef(onReject)
  const [remaining, setRemaining] = useState(() =>
    secondsUntil(offer.expiresAt)
  )

  useEffect(() => {
    onRejectRef.current = onReject
  }, [onReject])

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    acceptRef.current?.focus()

    return () => {
      previousFocusRef.current?.focus()
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        onRejectRef.current()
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

  const isExpired = remaining <= 0
  const distanceToPickup =
    offer.distanceToPickupKm !== undefined
      ? `${offer.distanceToPickupKm.toFixed(1)} km to pickup`
      : "Distance unavailable"
  const tripDistance =
    offer.estimatedDistance !== undefined
      ? `${offer.estimatedDistance} km`
      : "Distance unavailable"
  const estimatedDuration =
    offer.estimatedDuration !== undefined
      ? `${offer.estimatedDuration} min`
      : "Time unavailable"

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden="true"
        data-testid="offer-backdrop"
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offer-title"
        aria-describedby="offer-description"
        tabIndex={-1}
        className="relative z-10 max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-background p-5 shadow-2xl outline-none sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              <span
                aria-hidden="true"
                className="animate-signal-pulse size-2 rounded-full bg-signal"
              />
              Incoming request
            </p>
            <h2
              id="offer-title"
              className="mt-2 text-2xl font-medium tracking-[-0.04em]"
            >
              New ride request
            </h2>
            <p
              id="offer-description"
              className="mt-1 text-sm leading-relaxed text-muted-foreground"
            >
              Accept before the timer ends to pick up this rider.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close offer"
            onClick={onReject}
            disabled={isAccepting}
            className="shrink-0 rounded-full"
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <div className="mt-5 rounded-2xl bg-muted/60 p-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">
                Estimated fare
              </p>
              <p className="mt-1 text-3xl font-medium tracking-[-0.04em]">
                EGP {formatWholeEgp(offer.fare)}
              </p>
            </div>
            <OfferCountdown
              key={offer.expiresAt}
              expiresAt={offer.expiresAt}
              onExpire={onExpire}
              onTick={setRemaining}
              className="w-full sm:w-44"
            />
          </div>
        </div>

        <div className="mt-5">
          <RoutePoint
            icon={MapPin}
            label="Pickup"
            value={offer.pickup?.address ?? "Pickup details unavailable"}
          />
          <div
            aria-hidden="true"
            className="ml-4 h-5 border-l border-dashed border-border"
          />
          <RoutePoint
            icon={Navigation}
            label="Destination"
            value={offer.dropoff?.address ?? "Destination details unavailable"}
          />
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <Detail label="To pickup" value={distanceToPickup} />
          <Detail label="Trip" value={tripDistance} />
          <Detail label="Est. time" value={estimatedDuration} />
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        <div className="mt-5 grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onReject}
            disabled={isAccepting}
            className="h-12 rounded-xl"
          >
            Reject ride
          </Button>
          <Button
            ref={acceptRef}
            type="button"
            onClick={onAccept}
            disabled={isAccepting || isExpired}
            className="h-12 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
          >
            {isAccepting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Accepting…
              </>
            ) : (
              <>
                Accept ride
                <ArrowRight aria-hidden="true" className="size-4" />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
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

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 px-3 py-2 text-center">
      <p className="text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 text-xs font-semibold">{value}</p>
    </div>
  )
}
