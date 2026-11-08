import type { RideStatus } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

const statusLabels: Record<RideStatus, string> = {
  REQUESTED: "Requested",
  ACCEPTED: "Accepted",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
}

const statusStyles: Record<RideStatus, string> = {
  REQUESTED: "bg-muted text-muted-foreground",
  ACCEPTED: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  IN_PROGRESS: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  COMPLETED: "bg-signal/15 text-signal",
  CANCELLED: "bg-destructive/10 text-destructive",
}

export function RideStatusBadge({ status }: { status: RideStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-medium tracking-[0.14em] uppercase",
        statusStyles[status]
      )}
    >
      {statusLabels[status]}
    </span>
  )
}
