
"use client"

import Link from "next/link"
import { MapPin, Navigation, ArrowRight, Clock, MapPinned } from "lucide-react"

import { AppHeader } from "@/components/app/app-header"
import { useAuthStore } from "@/stores/auth-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card } from "@/components/ui/card"

export default function HomePage() {
  const user = useAuthStore((state) => state.user)

  if (!user) {
    return null
  }

  const firstName = user.fullName.split(/\s+/)[0]

  return (
    <div className="min-h-svh bg-background">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <div className="mb-8">
          <p className="text-sm text-muted-foreground">
            Welcome back,
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {firstName}. Where are you going?
          </h1>
        </div>

        <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
          {/* Booking panel */}
          <section className="space-y-6">
            <Card className="p-6">
              <div className="mb-6">
                <h2 className="text-lg font-semibold">Book a ride</h2>
                <p className="text-sm text-muted-foreground">
                  Enter your pickup and destination.
                </p>
              </div>

              <div className="space-y-4">
                <div className="relative">
                  <MapPin className="absolute left-3 top-3 size-4 text-muted-foreground" />
                  <Input
                    placeholder="Pickup location"
                    className="pl-9"
                  />
                </div>

                <div className="relative">
                  <Navigation className="absolute left-3 top-3 size-4 text-muted-foreground" />
                  <Input
                    placeholder="Where to?"
                    className="pl-9"
                  />
                </div>

                <Button className="w-full">
                  <Link href="/rides/new">
                    Choose ride
                    <ArrowRight className="ml-2 size-4" />
                  </Link>
                </Button>
              </div>
            </Card>

            {/* Recent rides */}
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold">Recent rides</h2>
                <Button variant="ghost" size="sm">
                  <Link href="/rides">View all</Link>
                </Button>
              </div>

              <div className="flex flex-col items-center py-8 text-center">
                <Clock className="mb-3 size-8 text-muted-foreground" />
                <p className="text-sm font-medium">No rides yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Your ride history will appear here.
                </p>
              </div>
            </Card>
          </section>

          {/* Map area */}
          <section className="relative min-h-[500px] overflow-hidden rounded-xl border bg-muted/30 lg:min-h-[620px]">
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <MapPinned className="size-12" />
              <p className="font-medium">Your map goes here</p>
              <p className="text-sm">
                Select pickup and destination to preview your route.
              </p>
            </div>

            <Button
              variant="secondary"
              size="sm"
              className="absolute bottom-4 right-4"
            >
              <MapPin className="mr-2 size-4" />
              Use my location
            </Button>
          </section>
        </div>
      </main>
    </div>
  )
}
