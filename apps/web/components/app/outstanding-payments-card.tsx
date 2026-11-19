"use client"

import { useMemo } from "react"

import { usePendingPayment } from "@/hooks/use-payments"
import { useRideHistory } from "@/hooks/use-rides"
import type { Ride, RidePayment } from "@/lib/ride-types"
import { PendingPaymentCard } from "./pending-payment-card"

const ACTIONABLE_STATUSES = new Set([
  "PENDING",
  "PROCESSING",
  "FAILED",
  "CANCELLED",
])

interface OutstandingItem {
  payment: RidePayment
  ride: Ride
}

export function OutstandingPaymentsCard() {
  const pendingQuery = usePendingPayment()
  const historyQuery = useRideHistory({
    page: 1,
    limit: 100,
    status: "COMPLETED",
  })

  const items = useMemo<OutstandingItem[]>(() => {
    const collected: OutstandingItem[] = []
    const seen = new Set<string>()

    function add(payment: RidePayment | null | undefined, ride: Ride | null | undefined) {
      if (!payment || !ride) {
        return
      }

      if (payment.method !== "STRIPE" || !ACTIONABLE_STATUSES.has(payment.status)) {
        return
      }

      if (seen.has(payment.id)) {
        return
      }

      seen.add(payment.id)
      collected.push({ payment, ride })
    }

    add(pendingQuery.data?.payment, pendingQuery.data?.ride)

    for (const ride of historyQuery.data?.data ?? []) {
      add(ride.payment, ride)
    }

    return collected.sort((left, right) =>
      right.payment.createdAt.localeCompare(left.payment.createdAt)
    )
  }, [historyQuery.data, pendingQuery.data])

  if (items.length === 0) {
    return null
  }

  if (items.length === 1) {
    return (
      <PendingPaymentCard payment={items[0].payment} ride={items[0].ride} />
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">
          Outstanding payments
        </h2>
        <span className="text-sm text-muted-foreground">
          {items.length} rides need attention
        </span>
      </div>
      {items.map((item) => (
        <PendingPaymentCard
          key={item.payment.id}
          payment={item.payment}
          ride={item.ride}
        />
      ))}
    </div>
  )
}
