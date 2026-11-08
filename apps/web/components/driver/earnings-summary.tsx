import { Banknote } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type {
  EarningsGranularity,
  EarningsSummary as EarningsSummaryData,
} from "@/lib/driver-types"
import { formatEarningsPeriod, formatMoney } from "@/lib/format"
import { cn } from "@/lib/utils"

const granularities: Array<{
  value: EarningsGranularity
  label: string
}> = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
]

export function EarningsSummary({
  summary,
  granularity,
  onGranularityChange,
}: {
  summary: EarningsSummaryData
  granularity: EarningsGranularity
  onGranularityChange: (granularity: EarningsGranularity) => void
}) {
  const { currency, totals, series } = summary
  const isEmpty = totals.rides === 0 && series.length === 0
  const visibleSeries = series.slice(-14)
  const maxNet = Math.max(
    ...visibleSeries.map((period) => Number(period.net)),
    1
  )

  return (
    <div className="grid gap-4">
      <Card className="overflow-hidden rounded-3xl p-0">
        <div className="bg-foreground px-6 py-7 text-background sm:px-8">
          <p className="text-[10px] font-medium tracking-[0.2em] uppercase opacity-70">
            Net earnings
          </p>
          <p className="mt-2 text-[2.5rem] leading-none font-medium tracking-[-0.05em] tabular-nums">
            {formatMoney(totals.net, currency)}
          </p>
          <p className="mt-3 text-sm opacity-70">
            All time · {totals.rides} {totals.rides === 1 ? "ride" : "rides"}
          </p>
        </div>

        <div className="grid divide-y divide-border/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-5">
            <p className="text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
              Gross fares
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatMoney(totals.gross, currency)}
            </p>
          </div>
          <div className="px-6 py-5">
            <p className="text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
              Platform commission
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatMoney(totals.commission, currency)}
            </p>
          </div>
        </div>
      </Card>

      <Card className="rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Breakdown
            </p>
            <h2 className="mt-1 text-lg font-medium tracking-[-0.02em]">
              Recent periods
            </h2>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-muted/60 p-1">
            {granularities.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={granularity === option.value ? "default" : "ghost"}
                aria-pressed={granularity === option.value}
                onClick={() => onGranularityChange(option.value)}
                className={cn(
                  "rounded-lg px-3",
                  granularity !== option.value && "text-muted-foreground"
                )}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        {isEmpty ? (
          <div className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-border/80 px-6 py-10 text-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
              <Banknote aria-hidden="true" className="size-5" />
            </span>
            <p className="mt-3 text-sm font-medium">No earnings yet</p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
              Complete a cash ride and your net earnings will show up here.
            </p>
          </div>
        ) : (
          <ul className="mt-6 grid gap-4">
            {visibleSeries.map((period) => {
              const width = Math.max(
                2,
                Math.round((Number(period.net) / maxNet) * 100)
              )

              return (
                <li key={period.periodStart} className="grid gap-2">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <span className="font-medium">
                      {formatEarningsPeriod(period.periodStart, granularity)}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatMoney(period.net, currency)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-signal transition-[width] duration-500"
                      style={{ width: `${width}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
