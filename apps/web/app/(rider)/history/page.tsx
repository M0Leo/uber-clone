"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, MapPin } from "lucide-react"

import { PaginationControls } from "@/components/rides/pagination-controls"
import { RideHistoryRow } from "@/components/rides/ride-history-row"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useRideHistory } from "@/hooks/use-rides"
import type { RideStatus } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

const pageSize = 10

const filters: Array<{
  value: "ALL" | Extract<RideStatus, "COMPLETED" | "CANCELLED">
  label: string
}> = [
  { value: "ALL", label: "All" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
]

export default function RiderHistoryPage() {
  const [filter, setFilter] = useState<(typeof filters)[number]["value"]>("ALL")
  const [page, setPage] = useState(1)
  const status = filter === "ALL" ? undefined : filter
  const historyQuery = useRideHistory({ page, limit: pageSize, status })
  const rides = historyQuery.data?.data ?? []
  const meta = historyQuery.data?.meta
  const emptyTitle =
    filter === "ALL" ? "No rides yet" : `No ${filter.toLowerCase()} rides`

  function handleFilterChange(next: (typeof filters)[number]["value"]): void {
    setFilter(next)
    setPage(1)
  }

  return (
    <div className="min-h-svh bg-background">
      <main className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8 sm:py-12">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back home
        </Link>

        <div className="mt-6">
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Your trips
          </p>
          <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
            Ride history
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Completed and cancelled trips, with the fare and driver details for
            each ride.
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter ride history"
            className="flex items-center gap-1 rounded-full bg-muted/60 p-1"
          >
            {filters.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter === option.value}
                onClick={() => handleFilterChange(option.value)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                  filter === option.value
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          {meta ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              {meta.total} {meta.total === 1 ? "trip" : "trips"}
            </p>
          ) : null}
        </div>

        <Card className="mt-4 overflow-hidden rounded-3xl p-0">
          {historyQuery.isLoading ? (
            <div role="status" className="divide-y divide-border/70">
              <span className="sr-only">Loading ride history</span>
              {[0, 1, 2, 3].map((index) => (
                <div key={index} aria-hidden className="animate-pulse p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="h-3 w-28 rounded-full bg-muted" />
                    <div className="h-3 w-20 rounded-full bg-muted" />
                  </div>
                  <div className="mt-3 h-4 w-44 rounded-full bg-muted" />
                  <div className="mt-3 h-3 w-60 rounded-full bg-muted" />
                </div>
              ))}
            </div>
          ) : historyQuery.isError ? (
            <div role="alert" className="p-6">
              <p className="font-medium">
                Couldn&apos;t load your ride history
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Check your connection and try again.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void historyQuery.refetch()}
                disabled={historyQuery.isFetching}
                className="mt-4 h-9 rounded-xl"
              >
                {historyQuery.isFetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : rides.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-14 text-center">
              <span className="grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
                <MapPin aria-hidden="true" className="size-5" />
              </span>
              <p className="mt-3 text-sm font-medium">{emptyTitle}</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                When you take a ride, it will show up here with its route and
                fare.
              </p>
            </div>
          ) : (
            <div
              aria-busy={historyQuery.isFetching}
              className={cn(
                "divide-y divide-border/70 transition-opacity",
                historyQuery.isFetching && "opacity-60"
              )}
            >
              {rides.map((ride) => (
                <RideHistoryRow key={ride.id} ride={ride} role="RIDER" />
              ))}
            </div>
          )}
        </Card>

        {meta ? (
          <div className="mt-4">
            <PaginationControls
              page={meta.page}
              totalPages={meta.totalPages}
              onPrevious={() => setPage((current) => Math.max(1, current - 1))}
              onNext={() => setPage((current) => current + 1)}
            />
          </div>
        ) : null}
      </main>
    </div>
  )
}
