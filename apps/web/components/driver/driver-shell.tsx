"use client"

import type { ReactNode } from "react"

import { AppHeader } from "@/components/app/app-header"
import { useRideRealtimeSync } from "@/hooks/use-realtime"
import { DriverBottomNav } from "./driver-bottom-nav"
import { DriverLocationProvider } from "./driver-location-context"
import { DriverProfileGate } from "./driver-profile-gate"
import { OfferSurface } from "./offer-surface"

export function DriverShell({ children }: { children: ReactNode }) {
  useRideRealtimeSync()

  return (
    <div className="min-h-svh bg-background">
      <AppHeader />
      <DriverProfileGate>
        <DriverLocationProvider>
          <OfferSurface />
          <main className="pb-24 md:pb-0">{children}</main>
        </DriverLocationProvider>
      </DriverProfileGate>
      <DriverBottomNav />
    </div>
  )
}
