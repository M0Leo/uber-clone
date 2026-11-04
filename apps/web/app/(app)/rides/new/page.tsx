"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  Banknote,
  CarFront,
  CreditCard,
  Loader2,
  MapPin,
  Navigation,
} from "lucide-react"

import { AppHeader } from "@/components/app/app-header"
import { PlaceSearch } from "@/components/app/place-search"
import { RideMap } from "@/components/app/ride-map"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useCreateRide, useRideEstimate } from "@/hooks/use-rides"
import { ApiError } from "@/lib/api-client"
import {
  clearBookingDraft,
  readBookingDraft,
  writeBookingDraft,
} from "@/lib/booking-draft"
import type { PaymentMethod, Place } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

export default function NewRidePage() {
  const router = useRouter()
  const [pickup, setPickup] = useState<Place | null>(null)
  const [dropoff, setDropoff] = useState<Place | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH")
  const estimate = useRideEstimate(pickup, dropoff)
  const createRide = useCreateRide()

  const samePlace =
    pickup !== null &&
    dropoff !== null &&
    pickup.latitude === dropoff.latitude &&
    pickup.longitude === dropoff.longitude
  const hasRoute = pickup !== null && dropoff !== null && !samePlace
  const canSubmit = Boolean(hasRoute && estimate.data && !createRide.isPending)
  const isActiveRideError =
    createRide.error instanceof ApiError && createRide.error.status === 409
  const surge =
    estimate.data !== undefined
      ? Number(estimate.data.surgeMultiplier)
      : 1

  useEffect(() => {
    const draft = readBookingDraft()

    if (!draft) {
      return
    }

    let cancelled = false

    queueMicrotask(() => {
      if (cancelled) {
        return
      }

      setPickup(draft.pickup)
      setDropoff(draft.dropoff)
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (pickup && dropoff) {
      writeBookingDraft({ pickup, dropoff })
    }
  }, [dropoff, pickup])

  function handlePickupChange(place: Place | null): void {
    setPickup(place)
    createRide.reset()
  }

  function handleDropoffChange(place: Place | null): void {
    setDropoff(place)
    createRide.reset()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (
      !pickup ||
      !dropoff ||
      samePlace ||
      !estimate.data ||
      createRide.isPending
    ) {
      return
    }

    createRide.mutate(
      { pickup, dropoff, paymentMethod },
      {
        onSuccess: () => {
          clearBookingDraft()
          router.replace("/")
        },
      },
    )
  }

  return (
    <div className="min-h-svh bg-background">
      <AppHeader />

      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        <Link
          href="/"
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "-ml-2.5",
          })}
        >
          <ArrowLeft aria-hidden className="size-4" />
          Back to home
        </Link>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
          <Card className="order-1 overflow-visible rounded-2xl p-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.03em]">
                Book a ride
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Set your route and choose how to pay.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <PlaceSearch
                  id="pickup"
                  label="Pickup location"
                  placeholder="Pickup location"
                  icon={MapPin}
                  value={pickup}
                  onValueChange={handlePickupChange}
                  disabled={createRide.isPending}
                />

                <div
                  aria-hidden
                  className="ml-4 h-5 border-l border-dashed border-border"
                />

                <PlaceSearch
                  id="destination"
                  label="Destination"
                  placeholder="Where to?"
                  icon={Navigation}
                  value={dropoff}
                  onValueChange={handleDropoffChange}
                  disabled={createRide.isPending}
                />

                {samePlace && (
                  <p role="alert" className="text-sm text-destructive">
                    Pickup and destination must be different.
                  </p>
                )}
              </div>

              <div
                aria-live="polite"
                className="rounded-xl border bg-muted/30 p-4"
              >
                {!pickup || !dropoff ? (
                  <p className="text-sm text-muted-foreground">
                    Pick a pickup and destination to see the fare.
                  </p>
                ) : samePlace ? (
                  <p className="text-sm text-muted-foreground">
                    Choose two different places to see the fare.
                  </p>
                ) : estimate.isLoading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    Calculating fare…
                  </p>
                ) : estimate.isError ? (
                  <p role="alert" className="text-sm text-destructive">
                    Couldn&apos;t estimate this route. Adjust the places and try
                    again.
                  </p>
                ) : estimate.data ? (
                  <>
                    <dl className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-background/60 p-3">
                        <dt className="text-xs text-muted-foreground">
                          Distance
                        </dt>
                        <dd className="mt-0.5 font-medium">
                          {estimate.data.estimatedDistance} km
                        </dd>
                      </div>
                      <div className="rounded-lg bg-background/60 p-3">
                        <dt className="text-xs text-muted-foreground">
                          Duration
                        </dt>
                        <dd className="mt-0.5 font-medium">
                          {estimate.data.estimatedDuration} min
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-3 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Estimated fare
                        </p>
                        <p className="text-3xl font-semibold tracking-[-0.03em]">
                          {estimate.data.currency} {estimate.data.estimatedFare}
                        </p>
                      </div>

                      {surge > 1 && (
                        <span className="rounded-full bg-signal/10 px-2.5 py-1 text-xs font-medium text-signal">
                          {estimate.data.surgeMultiplier}×
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-xs text-muted-foreground">
                      Fare is an estimate. The server confirms it when you
                      request.
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Pick a pickup and destination to see the fare.
                  </p>
                )}
              </div>

              <fieldset
                disabled={createRide.isPending}
                className="space-y-2.5"
              >
                <legend className="text-sm font-medium">Payment method</legend>

                <div className="grid gap-2.5">
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                      paymentMethod === "CASH"
                        ? "border-signal/50 bg-signal/5"
                        : "border-border hover:bg-muted/40",
                      createRide.isPending &&
                        "pointer-events-none opacity-60",
                    )}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="CASH"
                      checked={paymentMethod === "CASH"}
                      onChange={() => setPaymentMethod("CASH")}
                      className="mt-1 size-4 accent-[var(--signal)]"
                    />
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <Banknote aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">Cash</span>
                      <span className="block text-xs text-muted-foreground">
                        Pay the driver directly
                      </span>
                    </span>
                  </label>

                  <label
                    aria-disabled="true"
                    className="flex cursor-not-allowed items-start gap-3 rounded-xl border border-border p-3.5 opacity-60"
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="STRIPE"
                      disabled
                      className="mt-1 size-4"
                    />
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <CreditCard aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">Card</span>
                      <span className="block text-xs text-muted-foreground">
                        Coming soon
                      </span>
                    </span>
                  </label>
                </div>
              </fieldset>

              {createRide.isError && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                >
                  {isActiveRideError ? (
                    <p>
                      You already have an active ride.{" "}
                      <Link
                        href="/"
                        className="font-medium underline underline-offset-4"
                      >
                        View active ride
                      </Link>
                    </p>
                  ) : (
                    <p>
                      {createRide.error?.message ??
                        "Couldn't request this ride. Please try again."}
                    </p>
                  )}
                </div>
              )}

              <Button
                type="submit"
                disabled={!canSubmit}
                className="h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
              >
                {createRide.isPending ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    Requesting ride…
                  </>
                ) : (
                  <>
                    <CarFront aria-hidden="true" className="size-4" />
                    Request ride
                  </>
                )}
              </Button>
            </form>
          </Card>

          <section
            aria-label="Route map"
            className="relative order-2 min-h-125 overflow-hidden rounded-2xl border bg-muted/30 lg:min-h-155"
          >
            <RideMap pickup={pickup} dropoff={dropoff} />
          </section>
        </div>
      </main>
    </div>
  )
}
