import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { EarningsSummary as EarningsSummaryData } from "@/lib/driver-types"
import { EarningsSummary } from "./earnings-summary"

const summary: EarningsSummaryData = {
  currency: "EGP",
  totals: {
    gross: "120.00",
    commission: "24.00",
    net: "96.00",
    rides: 1,
  },
  series: [
    {
      periodStart: "2026-11-08T00:00:00.000Z",
      gross: "120.00",
      commission: "24.00",
      net: "96.00",
      rides: 1,
    },
  ],
}

describe("EarningsSummary", () => {
  it("renders totals and recent periods", () => {
    render(
      <EarningsSummary
        summary={summary}
        granularity="day"
        onGranularityChange={vi.fn()}
      />
    )

    expect(screen.getByText("Net earnings")).toBeVisible()
    expect(screen.getAllByText("EGP 96.00").length).toBeGreaterThan(0)
    expect(screen.getByText("EGP 120.00")).toBeVisible()
    expect(screen.getByText("EGP 24.00")).toBeVisible()
    expect(screen.getByText("Nov 8")).toBeVisible()
  })

  it("renders an empty state when there are no earnings", () => {
    render(
      <EarningsSummary
        summary={{
          currency: "EGP",
          totals: { gross: "0.00", commission: "0.00", net: "0.00", rides: 0 },
          series: [],
        }}
        granularity="day"
        onGranularityChange={vi.fn()}
      />
    )

    expect(screen.getByText("No earnings yet")).toBeVisible()
  })

  it("changes the grouping", async () => {
    const user = userEvent.setup()
    const onGranularityChange = vi.fn()
    render(
      <EarningsSummary
        summary={summary}
        granularity="day"
        onGranularityChange={onGranularityChange}
      />
    )

    await user.click(screen.getByRole("button", { name: "Weekly" }))

    expect(onGranularityChange).toHaveBeenCalledWith("week")
  })
})
