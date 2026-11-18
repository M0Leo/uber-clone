"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowRight, History } from "lucide-react"

import { EarningsSummary } from "@/components/driver/earnings-summary"
import { PayoutSetupCard } from "@/components/driver/payout-setup-card"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useDriverEarnings } from "@/hooks/use-driver-history"
import type { EarningsGranularity } from "@/lib/driver-types"

export default function DriverEarningsPage() {
  const [granularity, setGranularity] = useState<EarningsGranularity>("week")
  const earningsQuery = useDriverEarnings({ granularity })
  const summary = earningsQuery.data

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Driver console
          </p>
          <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
            Earnings
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Your net pay after the platform commission, grouped by day, week, or
            month.
          </p>
        </div>

        <Link
          href="/driver/history"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <History aria-hidden="true" className="size-4" />
          View ride history
        </Link>
      </div>

      <div className="mt-6">
        <PayoutSetupCard />
      </div>

      <div className="mt-4">
        {earningsQuery.isLoading ? (
          <Card role="status" className="animate-pulse rounded-3xl p-6">
            <span className="sr-only">Loading earnings</span>
            <div aria-hidden className="space-y-4">
              <div className="h-3 w-24 rounded-full bg-muted" />
              <div className="h-12 w-48 rounded-full bg-muted" />
              <div className="h-4 w-32 rounded-full bg-muted" />
              <div className="mt-6 h-24 rounded-2xl bg-muted" />
            </div>
          </Card>
        ) : earningsQuery.isError ? (
          <Card role="alert" className="rounded-3xl p-6">
            <p className="font-medium">Couldn&apos;t load your earnings</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Check your connection and try again.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void earningsQuery.refetch()}
              disabled={earningsQuery.isFetching}
              className="mt-4 h-9 rounded-xl"
            >
              {earningsQuery.isFetching ? "Trying again…" : "Try again"}
            </Button>
          </Card>
        ) : summary ? (
          <EarningsSummary
            summary={summary}
            granularity={granularity}
            onGranularityChange={setGranularity}
          />
        ) : null}
      </div>

      <Card className="mt-4 rounded-3xl p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              How it works
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Cash earnings settle as soon as you complete the trip. Card
              earnings appear after Stripe confirms payment, and payouts are
              sent through your connected Stripe account.
            </p>
          </div>
          <Link
            href="/driver"
            className="group inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Back to driving
            <ArrowRight
              aria-hidden="true"
              className="size-4 transition-transform group-hover:translate-x-0.5"
            />
          </Link>
        </div>
      </Card>
    </div>
  )
}
