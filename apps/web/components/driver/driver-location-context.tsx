"use client"

import { createContext, useContext, type ReactNode } from "react"
import { usePathname } from "next/navigation"

import type { DriverLocationState } from "@/hooks/use-driver-location"
import { useDriverLocationPublisher } from "@/hooks/use-driver-location"
import { useDriverProfile } from "@/hooks/use-driver-profile"
import { useActiveRide } from "@/hooks/use-rides"

const DriverLocationContext = createContext<DriverLocationState | null>(null)

export function DriverLocationProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const profileQuery = useDriverProfile()
  const activeRideQuery = useActiveRide()
  const activeRide = activeRideQuery.data?.ride ?? null
  const hasActiveRide =
    activeRide?.status === "ACCEPTED" || activeRide?.status === "IN_PROGRESS"
  const mode = hasActiveRide
    ? "active"
    : profileQuery.data?.isOnline
      ? "online"
      : "off"
  const locate =
    mode !== "off" ||
    pathname === "/driver" ||
    pathname.startsWith("/driver/ride")
  const location = useDriverLocationPublisher({ mode, locate })

  return (
    <DriverLocationContext.Provider value={location}>
      {children}
    </DriverLocationContext.Provider>
  )
}

export function useDriverLocation(): DriverLocationState {
  const location = useContext(DriverLocationContext)

  if (!location) {
    throw new Error(
      "useDriverLocation must be used within a DriverLocationProvider"
    )
  }

  return location
}
