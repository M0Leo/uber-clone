"use client"

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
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
  RotateCcw,
} from "lucide-react"

import { CardSetupForm } from "@/components/app/card-setup-form"
import { PlaceSearch } from "@/components/app/place-search"
import { RideMap } from "@/components/app/ride-map"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useSavedCard } from "@/hooks/use-payments"
import { useMapPlacePicker } from "@/hooks/use-map-place-picker"
import { useCreateRide, useRideEstimate } from "@/hooks/use-rides"
import { ApiError } from "@/lib/api-client"
import {
  clearBookingDraft,
  readBookingDraft,
  writeBookingDraft,
} from "@/lib/booking-draft"
import { formatWholeEgp } from "@/lib/format"
import type { PaymentMethod, Place } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

export default function NewRidePage() {
  const router = useRouter()
  const [pickup, setPickup] = useState<Place | null>(null)
  const [dropoff, setDropoff] = useState<Place | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH")
  const [cardGuideOpen, setCardGuideOpen] = useState(false)
  const [showCardSetup, setShowCardSetup] = useState(false)
  const [fareDraft, setFareDraft] = useState("")
  const [fareTouched, setFareTouched] = useState(false)
  const [formResetKey, setFormResetKey] = useState(0)
  const estimate = useRideEstimate(pickup, dropoff)
  const createRide = useCreateRide()
  const savedCard = useSavedCard()
  const { activeTarget, setActiveTarget, isResolving, handleMapClick, reset } =
    useMapPlacePicker({
      dropoff,
      setPickup,
      setDropoff,
      onPlaceChange: () => {
        setFareTouched(false)
        setFareDraft("")
        createRide.reset()
      },
    })

  const samePlace =
    pickup !== null &&
    dropoff !== null &&
    pickup.latitude === dropoff.latitude &&
    pickup.longitude === dropoff.longitude
  const hasRoute = pickup !== null && dropoff !== null && !samePlace
  const savedCardDetails = savedCard.data?.card ?? null
  const hasSavedCard = savedCardDetails !== null
  const needsCardSetup =
    paymentMethod === "STRIPE" &&
    (savedCard.isLoading || showCardSetup || !hasSavedCard)
  const showSetupForm =
    paymentMethod === "STRIPE" && (showCardSetup || !hasSavedCard)
  const suggestedFare =
    estimate.data !== undefined
      ? Math.max(1, Math.round(Number(estimate.data.estimatedFare)))
      : null
  const fareValue = fareTouched
    ? fareDraft
    : suggestedFare !== null
      ? String(suggestedFare)
      : ""
  const fareAmount = Number(fareValue)
  const fareIsValid =
    Number.isInteger(fareAmount) && fareAmount >= 1 && fareAmount <= 1_000_000
  const fareError =
    fareTouched && !fareIsValid
      ? fareValue.trim() === ""
        ? "Enter your fare before requesting a ride."
        : "Enter a whole fare between EGP 1 and 1,000,000."
      : null
  const canSubmit = Boolean(
    hasRoute &&
    estimate.data &&
    !estimate.isError &&
    !estimate.isFetching &&
    !createRide.isPending &&
    !isResolving &&
    !needsCardSetup &&
    fareIsValid
  )
  const isActiveRideError =
    createRide.error instanceof ApiError && createRide.error.status === 409
  const surge =
    estimate.data !== undefined ? Number(estimate.data.surgeMultiplier) : 1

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
      setActiveTarget("dropoff")
    })

    return () => {
      cancelled = true
    }
  }, [setActiveTarget])

  useEffect(() => {
    if (pickup && dropoff) {
      writeBookingDraft({ pickup, dropoff })
    }
  }, [dropoff, pickup])

  function resetFare(): void {
    setFareTouched(false)
    setFareDraft("")
    createRide.reset()
  }

  function handlePickupChange(place: Place | null): void {
    setPickup(place)
    resetFare()

    if (!place) {
      setActiveTarget("pickup")
    } else if (!dropoff) {
      setActiveTarget("dropoff")
    }
  }

  function handleDropoffChange(place: Place | null): void {
    setDropoff(place)
    resetFare()

    if (!place) {
      setActiveTarget("dropoff")
    }
  }

  function handleFareChange(event: ChangeEvent<HTMLInputElement>): void {
    const nextValue = event.target.value
      .replace(/\D/g, "")
      .replace(/^0+(?=\d)/, "")
      .slice(0, 7)

    setFareDraft(nextValue)
    setFareTouched(true)
    createRide.reset()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (
      !pickup ||
      !dropoff ||
      samePlace ||
      !estimate.data ||
      estimate.isError ||
      estimate.isFetching ||
      isResolving ||
      needsCardSetup ||
      !fareIsValid ||
      createRide.isPending
    ) {
      return
    }

    createRide.mutate(
      { pickup, dropoff, paymentMethod, fare: fareAmount },
      {
        onSuccess: () => {
          clearBookingDraft()
          router.replace("/")
        },
      }
    )
  }

  return (
    <div className="min-h-svh bg-background">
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
                  key={`pickup-${formResetKey}`}
                  id="pickup"
                  label="Pickup location"
                  placeholder="Pickup location"
                  icon={MapPin}
                  value={pickup}
                  onValueChange={handlePickupChange}
                  onFocus={() => setActiveTarget("pickup")}
                  disabled={createRide.isPending}
                />

                <div
                  aria-hidden
                  className="ml-4 h-5 border-l border-dashed border-border"
                />

                <PlaceSearch
                  key={`destination-${formResetKey}`}
                  id="destination"
                  label="Destination"
                  placeholder="Where to?"
                  icon={Navigation}
                  value={dropoff}
                  onValueChange={handleDropoffChange}
                  onFocus={() => setActiveTarget("dropoff")}
                  disabled={createRide.isPending}
                />

                {samePlace && (
                  <p role="alert" className="text-sm text-destructive">
                    Pickup and destination must be different.
                  </p>
                )}
              </div>

              <div className="rounded-xl border bg-muted/30 p-4">
                <div aria-live="polite">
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
                      Couldn&apos;t estimate this route. Adjust the places and
                      try again.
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
                            Suggested fare
                          </p>
                          <p className="text-3xl font-semibold tracking-[-0.03em]">
                            {estimate.data.currency}{" "}
                            {formatWholeEgp(estimate.data.estimatedFare)}
                          </p>
                        </div>

                        {surge > 1 && (
                          <span className="rounded-full bg-signal/10 px-2.5 py-1 text-xs font-medium text-signal">
                            {estimate.data.surgeMultiplier}×
                          </span>
                        )}
                      </div>

                      {estimate.isFetching && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Loader2
                            className="size-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          Updating route…
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Pick a pickup and destination to see the fare.
                    </p>
                  )}
                </div>

                {estimate.data && !estimate.isError && (
                  <div className="mt-4 border-t pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="fare">Your fare</Label>

                      {fareTouched && suggestedFare !== null && (
                        <button
                          type="button"
                          onClick={resetFare}
                          disabled={createRide.isPending}
                          className="text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                        >
                          Use suggested
                        </button>
                      )}
                    </div>

                    <div className="relative mt-1.5">
                      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                        {estimate.data.currency}
                      </span>
                      <Input
                        id="fare"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={fareValue}
                        onChange={handleFareChange}
                        disabled={createRide.isPending}
                        aria-invalid={fareError ? true : undefined}
                        aria-describedby={
                          fareError ? "fare-error" : "fare-hint"
                        }
                        className="pl-14 text-lg font-semibold"
                      />
                    </div>

                    <p
                      id="fare-hint"
                      className="mt-1.5 text-xs text-muted-foreground"
                    >
                      Whole EGP only. This is the amount the driver sees.
                    </p>

                    {fareError && (
                      <p
                        id="fare-error"
                        role="alert"
                        className="mt-1.5 text-xs text-destructive"
                      >
                        {fareError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <fieldset disabled={createRide.isPending} className="space-y-2.5">
                <legend className="text-sm font-medium">Payment method</legend>

                <div className="grid gap-2.5">
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                      paymentMethod === "CASH"
                        ? "border-signal/50 bg-signal/5"
                        : "border-border hover:bg-muted/40",
                      createRide.isPending && "pointer-events-none opacity-60"
                    )}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="CASH"
                      checked={paymentMethod === "CASH"}
                      onChange={() => {
                        setPaymentMethod("CASH")
                        setShowCardSetup(false)
                      }}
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
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                      paymentMethod === "STRIPE"
                        ? "border-signal/50 bg-signal/5"
                        : "border-border hover:bg-muted/40",
                      createRide.isPending && "pointer-events-none opacity-60"
                    )}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="STRIPE"
                      checked={paymentMethod === "STRIPE"}
                      onChange={() => setPaymentMethod("STRIPE")}
                      className="mt-1 size-4 accent-[var(--signal)]"
                    />
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <CreditCard aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">Card</span>
                      <span className="block text-xs text-muted-foreground">
                        {hasSavedCard && savedCardDetails
                          ? `${savedCardDetails.brand.charAt(0).toUpperCase()}${savedCardDetails.brand.slice(1)} •••• ${savedCardDetails.last4}`
                          : "Save your card securely before requesting"}
                      </span>
                    </span>
                  </label>

                  {paymentMethod === "STRIPE" && showSetupForm && (
                    <div className="ml-7 rounded-xl border bg-background/60 p-3">
                      <CardSetupForm
                        onSaved={() => {
                          setShowCardSetup(false)
                          void savedCard.refetch()
                        }}
                      />
                    </div>
                  )}

                  {paymentMethod === "STRIPE" &&
                    hasSavedCard &&
                    savedCardDetails &&
                    !showSetupForm && (
                      <div className="ml-7 flex items-center justify-between gap-3 rounded-xl border bg-background/60 p-3">
                        <p className="text-sm font-medium">
                          {`${savedCardDetails.brand.charAt(0).toUpperCase()}${savedCardDetails.brand.slice(1)} •••• ${savedCardDetails.last4}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowCardSetup(true)}
                          disabled={createRide.isPending}
                          className="text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                        >
                          Change card
                        </button>
                      </div>
                    )}

                  <div className="ml-7 mt-2.5">
                    <button
                      type="button"
                      aria-expanded={cardGuideOpen}
                      aria-controls="card-payment-guide"
                      onClick={() => setCardGuideOpen((open) => !open)}
                      className="text-xs font-medium text-muted-foreground underline decoration-muted-foreground/50 underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      How card payment works
                    </button>
                    <p
                      id="card-payment-guide"
                      hidden={!cardGuideOpen}
                      className="mt-2 text-xs leading-relaxed text-muted-foreground"
                    >
                      Choose Card, save your card in Stripe&apos;s secure form
                      before requesting, then we&apos;ll charge it after your ride
                      is completed.
                    </p>
                  </div>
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
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="absolute bottom-3 left-3 z-10 shadow-sm"
              onClick={() => {
                reset()
                resetFare()
                setFormResetKey((key) => key + 1)
                clearBookingDraft()
              }}
              disabled={createRide.isPending}
              aria-label="Reset map selection"
              title="Reset map selection"
            >
              <RotateCcw className="size-4" />
            </Button>
            <RideMap
              pickup={pickup}
              dropoff={dropoff}
              route={
                estimate.isFetching ? null : (estimate.data?.route ?? null)
              }
              activeTarget={activeTarget}
              onActiveTargetChange={setActiveTarget}
              onMapClick={createRide.isPending ? undefined : handleMapClick}
              isResolving={isResolving}
            />
          </section>
        </div>
      </main>
    </div>
  )
}
