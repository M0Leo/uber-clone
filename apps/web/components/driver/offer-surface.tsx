"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useDriverLocation } from "@/components/driver/driver-location-context"
import { useOfferFlow } from "@/hooks/use-offer-flow"
import { useDriverProfile } from "@/hooks/use-driver-profile"
import { useActiveRide } from "@/hooks/use-rides"
import { OfferSheet } from "./offer-sheet"

export function OfferSurface() {
  const router = useRouter()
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
  const flow = useOfferFlow({
    enabled: isAvailable,
    onAccepted: () => router.push("/driver/ride"),
    onOpenChange: setOfferOpen,
  })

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
              onClick={flow.refreshOffer}
              className="mt-3 rounded-lg"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Retry
            </Button>
          </div>
        </div>
      )}

      {flow.offer && (
        <OfferSheet
          offer={flow.offer}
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
