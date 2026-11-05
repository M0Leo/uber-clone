"use client"

import { LocateFixed, MapPin } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useLocationLabel } from "@/hooks/use-location-label"
import type { MapCoordinates } from "@/lib/map-types"
import { formatUpdatedAgo } from "@/lib/format"

interface LocationSummaryProps {
  coordinates: MapCoordinates | null
  updatedAt: string | null
  status: "idle" | "locating" | "ready" | "denied" | "unavailable"
  onRefresh: () => void
}

function formatCoordinates({ latitude, longitude }: MapCoordinates): string {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
}

export function LocationSummary({
  coordinates,
  updatedAt,
  status,
  onRefresh,
}: LocationSummaryProps) {
  const labelQuery = useLocationLabel(coordinates)
  const address = labelQuery.data?.address
  const fallback =
    status === "denied"
      ? "Location permission denied"
      : status === "unavailable"
        ? "Location unavailable"
        : status === "locating"
          ? "Finding your location…"
          : "No location shared yet"
  const locationText =
    address ?? (coordinates ? formatCoordinates(coordinates) : fallback)
  const updatedText = updatedAt
    ? formatUpdatedAgo(updatedAt)
    : status === "locating"
      ? "Updating…"
      : "Not updated yet"

  return (
    <Card className="w-full rounded-3xl p-6 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
            <MapPin className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Current location
            </p>
            <p className="mt-1 truncate text-base font-medium">
              {locationText}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{updatedText}</p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          onClick={onRefresh}
          disabled={status === "locating"}
          className="h-9 shrink-0 rounded-xl px-3"
        >
          <LocateFixed className="size-4" />
          Update location
        </Button>
      </div>
    </Card>
  )
}
