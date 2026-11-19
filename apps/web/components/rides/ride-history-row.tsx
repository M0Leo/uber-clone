import { MapPin, Navigation } from "lucide-react"

import type { PaymentStatus, Ride } from "@/lib/ride-types"
import { formatMoney, formatRideDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import { RideStatusBadge } from "./ride-status-badge"

function paymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case "SUCCEEDED":
      return "Paid"
    case "PROCESSING":
      return "Processing"
    case "FAILED":
      return "Failed"
    case "CANCELLED":
      return "Cancelled"
    case "REFUNDED":
      return "Refunded"
    case "PARTIALLY_REFUNDED":
      return "Partially refunded"
    default:
      return "Pending"
  }
}

function vehicleLabel(ride: Ride): string | null {
  const vehicle = ride.driver?.vehicle

  if (!vehicle) {
    return null
  }

  return `${vehicle.color} ${vehicle.make} ${vehicle.model} · ${vehicle.plateNumber}`
}

export function RideHistoryRow({
  ride,
  role,
  compact = false,
}: {
  ride: Ride
  role: "RIDER" | "DRIVER"
  compact?: boolean
}) {
  const isCancelled = ride.status === "CANCELLED"
  const counterparty =
    role === "RIDER"
      ? (ride.driver?.fullName ?? "Driver not assigned")
      : ride.rider.fullName
  const fare = ride.finalFare ?? ride.estimatedFare
  const driverEarnings = ride.payment?.driverEarnings
  const amount =
    role === "DRIVER"
      ? driverEarnings
        ? formatMoney(driverEarnings, ride.currency)
        : "—"
      : isCancelled
        ? "—"
        : formatMoney(fare, ride.currency)
  const vehicle = vehicleLabel(ride)

  return (
    <article className={cn("p-4 sm:p-5", compact && "p-3 sm:p-4")}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <RideStatusBadge status={ride.status} />
            <span className="text-xs text-muted-foreground">
              {formatRideDate(ride.requestedAt)}
            </span>
          </div>
          <p className="mt-2 truncate text-sm font-medium">{counterparty}</p>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
            {role === "DRIVER" ? "You earned" : "Fare"}
          </p>
          <p className="mt-1 text-base font-semibold tabular-nums">{amount}</p>
        </div>
      </div>

      <div className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
        <div className="flex min-w-0 items-center gap-2">
          <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{ride.pickup.address}</span>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Navigation aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{ride.dropoff.address}</span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {ride.actualDistance ?? ride.estimatedDistance} km ·{" "}
          {ride.actualDuration ?? ride.estimatedDuration} min
        </span>
        {role === "DRIVER" && ride.payment ? (
          <>
            <span>Fare {formatMoney(ride.payment.amount, ride.currency)}</span>
            <span>{paymentStatusLabel(ride.payment.status)}</span>
          </>
        ) : null}
        {role === "RIDER" && vehicle ? <span>{vehicle}</span> : null}
        {role === "RIDER" && ride.rating !== null ? (
          <span>Rated {ride.rating}/5</span>
        ) : null}
      </div>
    </article>
  )
}
