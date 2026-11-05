"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useDriverLocation } from "@/components/driver/driver-location-context"
import type { RideRequestSummary } from "@/lib/driver-types"
import { useOfferFlow } from "@/hooks/use-offer-flow"
import { driverKeys, useDriverProfile } from "@/hooks/use-driver-profile"
import { useNearbyRideRequests } from "@/hooks/use-driver-requests"
import { useActiveRide } from "@/hooks/use-rides"
import { OfferSheet } from "./offer-sheet"

const EMPTY_REQUESTS: RideRequestSummary[] = []

export function OfferSurface() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const profileQuery = useDriverProfile()
  const activeRideQuery = useActiveRide()
  const location = useDriverLocation()
  const [offerOpen, setOfferOpen] = useState(false)
  const profile = profileQuery.data
  const activeRide = activeRideQuery.data?.ride ?? null
  const coordinates =
    location.coordinates ??
    (profile?.currentLocation
      ? {
          latitude: profile.currentLocation.latitude,
          longitude: profile.currentLocation.longitude,
        }
      : null)
  const isAvailable =
    Boolean(profile?.isOnline) &&
    Boolean(profile?.isAvailable) &&
    !activeRide &&
    Boolean(coordinates)
  const requestsQuery = useNearbyRideRequests(
    coordinates,
    isAvailable && !offerOpen
  )
  const requests = requestsQuery.data?.data ?? EMPTY_REQUESTS
  const flow = useOfferFlow({
    enabled: isAvailable && !offerOpen,
    requests,
    onAccepted: () => router.push("/driver/ride"),
    onOpenChange: setOfferOpen,
  })
  const matchingRequest = flow.offer
    ? requests.find((request) => request.rideId === flow.offer?.rideId)
    : null
  const offer = flow.offer
    ? {
        ...flow.offer,
        pickup: matchingRequest?.pickup,
        dropoff: matchingRequest?.dropoff,
        estimatedDistance: matchingRequest?.estimatedDistance,
        estimatedDuration: matchingRequest?.estimatedDuration,
        estimatedFare: matchingRequest?.estimatedFare,
        distanceToPickupKm: matchingRequest?.distanceToPickupKm,
      }
    : null

  function handleRetry() {
    flow.retry()
    void queryClient.invalidateQueries({ queryKey: driverKeys.all })
  }

  return (
    <>
      {flow.error && !flow.offer && (
        <div
          role="alert"
          className="fixed inset-x-4 top-20 z-40 mx-auto flex max-w-lg items-start gap-3 rounded-2xl border border-destructive/25 bg-background p-4 shadow-xl"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive">
            <AlertTriangle aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Request unavailable</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {flow.error}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRetry}
              disabled={flow.isOpening}
              className="mt-3 rounded-lg"
            >
              {flow.isOpening ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    className="size-3.5 animate-spin"
                  />
                  Retrying…
                </>
              ) : (
                <>
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  Retry
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {offer && (
        <OfferSheet
          offer={offer}
          isAccepting={flow.isAccepting}
          error={flow.error}
          onAccept={flow.accept}
          onReject={flow.reject}
          onExpire={flow.expire}
        />
      )}
    </>
  )
}
