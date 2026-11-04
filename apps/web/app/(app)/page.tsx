"use client"

import { ArrowRight, Clock, MapPin, Navigation } from "lucide-react"

import { AppHeader } from "@/components/app/app-header"
import { RideMap } from "@/components/app/ride-map"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuthStore } from "@/stores/auth-store"

export default function HomePage() {
  const user = useAuthStore((state) => state.user)

  if (!user) {
    return null
  }

  const firstName = user.fullName.trim().split(/\s+/)[0] || "there"

  return (
    <div className="min-h-svh bg-background">
      <AppHeader />

      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        <div className="mb-6 sm:mb-8">
          <p className="text-sm text-muted-foreground">Welcome back,</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">
            Where to, {firstName}?
          </h1>
        </div>

        <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)] lg:grid-rows-[auto_auto]">
          <Card className="order-1 rounded-2xl p-6 lg:col-start-1 lg:row-start-1">
            <div className="mb-5">
              <h2 className="text-lg font-semibold tracking-[-0.02em]">
                Book a ride
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter your pickup and destination.
              </p>
            </div>

            <form action="/rides/new" method="get" className="space-y-3">
              <div>
                <Label htmlFor="pickup" className="sr-only">
                  Pickup location
                </Label>
                <div className="relative">
                  <MapPin
                    aria-hidden
                    className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="pickup"
                    name="pickup"
                    placeholder="Pickup location"
                    autoComplete="off"
                    className="pl-9"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="destination" className="sr-only">
                  Destination
                </Label>
                <div className="relative">
                  <Navigation
                    aria-hidden
                    className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="destination"
                    name="destination"
                    placeholder="Where to?"
                    autoComplete="off"
                    enterKeyHint="go"
                    className="pl-9"
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="group h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
              >
                Choose ride
                <ArrowRight
                  aria-hidden
                  className="size-4 transition-transform group-hover:translate-x-0.5"
                />
              </Button>
            </form>
          </Card>

          <section
            aria-label="Map"
            className="order-2 relative min-h-125 overflow-hidden rounded-2xl border bg-muted/30 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-155"
          >
            <RideMap />
          </section>

          <Card className="order-3 flex h-full flex-col rounded-2xl p-6 lg:col-start-1 lg:row-start-2">
            <h2 className="font-semibold">Recent rides</h2>

            <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <div className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                <Clock aria-hidden className="size-4" />
              </div>
              <p className="text-sm font-medium">No rides yet</p>
              <p className="mt-1 max-w-56 text-sm text-muted-foreground">
                Your ride history will appear here after your first trip.
              </p>
            </div>
          </Card>
        </div>
      </main>
    </div>
  )
}
