"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, MapPin, Radio } from "lucide-react"

import type { DriverLocation } from "@/lib/driver-types"
import { formatUpdatedAgo } from "@/lib/format"
import { cn } from "@/lib/utils"

const STALE_AFTER_MS = 30_000

interface DriverLocationStatusProps {
  location: DriverLocation | null
  isError?: boolean
  className?: string
}

export function DriverLocationStatus({
  location,
  isError = false,
  className,
}: DriverLocationStatusProps) {
  const now = useNow()

  if (isError) {
    return (
      <StatusShell
        className={className}
        icon={AlertTriangle}
        title="Driver location is unavailable"
        description="We'll keep trying automatically. Your ride details are still up to date."
        tone="warning"
      />
    )
  }

  if (!location) {
    return (
      <StatusShell
        className={className}
        icon={MapPin}
        title="Waiting for driver location"
        description="The live map will update as soon as your driver shares a location."
        tone="muted"
      />
    )
  }

  const updatedAt = new Date(location.updatedAt).getTime()

  if (!Number.isFinite(updatedAt)) {
    return (
      <StatusShell
        className={className}
        icon={MapPin}
        title="Waiting for driver location"
        description="The live map will update as soon as your driver shares a location."
        tone="muted"
      />
    )
  }

  const isStale = now - updatedAt >= STALE_AFTER_MS

  if (isStale) {
    return (
      <StatusShell
        className={className}
        icon={AlertTriangle}
        title="Location may be stale"
        description={`${formatUpdatedAgo(location.updatedAt, now)}. We're still checking for a newer position.`}
        tone="warning"
      />
    )
  }

  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-signal/25 bg-signal/5 px-4 py-3",
        className
      )}
    >
      <span className="relative flex size-3 shrink-0" aria-hidden="true">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal/40" />
        <span className="relative inline-flex size-3 rounded-full bg-signal" />
      </span>

      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Radio aria-hidden="true" className="size-3.5 text-signal" />
          Live
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatUpdatedAgo(location.updatedAt, now)}
        </p>
      </div>
    </div>
  )
}

function StatusShell({
  icon: Icon,
  title,
  description,
  tone,
  className,
}: {
  icon: typeof MapPin
  title: string
  description: string
  tone: "muted" | "warning"
  className?: string
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-3 rounded-2xl border px-4 py-3",
        tone === "warning"
          ? "border-amber-500/25 bg-amber-500/5"
          : "border-border/70 bg-muted/30",
        className
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg",
          tone === "warning"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            : "bg-muted text-muted-foreground"
        )}
      >
        <Icon aria-hidden="true" className="size-3.5" />
      </span>

      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  )
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000)

    return () => window.clearInterval(interval)
  }, [])

  return now
}
