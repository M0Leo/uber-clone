import Link from "next/link"
import { ArrowRight, Clock } from "lucide-react"

import { RideHistoryRow } from "@/components/rides/ride-history-row"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useRideHistory } from "@/hooks/use-rides"
import { cn } from "@/lib/utils"

export function RecentRidesCard({ className }: { className?: string }) {
  const historyQuery = useRideHistory({ page: 1, limit: 3 })
  const rides = historyQuery.data?.data ?? []

  return (
    <Card className={cn("flex h-full flex-col rounded-2xl p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Recent rides</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your latest completed and cancelled trips.
          </p>
        </div>
        <Link
          href="/history"
          className="group inline-flex shrink-0 items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          View all
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      </div>

      {historyQuery.isLoading ? (
        <div role="status" className="mt-4 divide-y divide-border/70">
          <span className="sr-only">Loading recent rides</span>
          {[0, 1, 2].map((index) => (
            <div key={index} aria-hidden className="animate-pulse py-4">
              <div className="flex items-center justify-between gap-4">
                <div className="h-3 w-24 rounded-full bg-muted" />
                <div className="h-3 w-16 rounded-full bg-muted" />
              </div>
              <div className="mt-3 h-4 w-40 rounded-full bg-muted" />
              <div className="mt-2 h-3 w-56 rounded-full bg-muted" />
            </div>
          ))}
        </div>
      ) : historyQuery.isError ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          <p className="text-sm font-medium text-destructive">
            Couldn&apos;t load recent rides
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Check your connection and try again.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void historyQuery.refetch()}
            disabled={historyQuery.isFetching}
            className="mt-3"
          >
            {historyQuery.isFetching ? "Trying again…" : "Try again"}
          </Button>
        </div>
      ) : rides.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
          <div className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
            <Clock aria-hidden="true" className="size-4" />
          </div>
          <p className="text-sm font-medium">No rides yet</p>
          <p className="mt-1 max-w-56 text-sm text-muted-foreground">
            Your ride history will appear here after your first trip.
          </p>
        </div>
      ) : (
        <div className="mt-4 divide-y divide-border/70">
          {rides.map((ride) => (
            <RideHistoryRow key={ride.id} ride={ride} role="RIDER" compact />
          ))}
        </div>
      )}
    </Card>
  )
}
