import { describe, expect, it } from "vitest"
import {
  formatEarningsPeriod,
  formatMoney,
  formatRideDate,
  formatUpdatedAgo,
} from "./format"

const now = new Date("2026-11-05T10:00:00.000Z")

describe("formatUpdatedAgo", () => {
  it("formats sub-second updates as just now", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 500)).toBe(
      "Updated just now"
    )
  })

  it("formats recent updates in seconds", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 2_000)).toBe(
      "Updated 2s ago"
    )
  })

  it("formats older updates in minutes", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 125_000)).toBe(
      "Updated 2m ago"
    )
  })
})

describe("formatMoney", () => {
  it("formats decimal strings with a currency prefix", () => {
    expect(formatMoney("96", "EGP")).toBe("EGP 96.00")
    expect(formatMoney(120.5, "EGP")).toBe("EGP 120.50")
  })

  it("falls back to zero for invalid amounts", () => {
    expect(formatMoney("not-a-number", "EGP")).toBe("EGP 0.00")
  })
})

describe("formatRideDate", () => {
  it("includes the month, year, and time", () => {
    const value = formatRideDate("2026-11-08T14:05:00.000Z")

    expect(value).toContain("Nov")
    expect(value).toContain("2026")
    expect(value).toMatch(/\d{1,2}:\d{2}/)
  })
})

describe("formatEarningsPeriod", () => {
  it("formats daily and monthly periods in UTC", () => {
    expect(formatEarningsPeriod("2026-11-08T00:00:00.000Z", "day")).toBe(
      "Nov 8"
    )
    expect(formatEarningsPeriod("2026-11-08T00:00:00.000Z", "month")).toBe(
      "Nov 2026"
    )
  })

  it("labels weekly periods", () => {
    expect(formatEarningsPeriod("2026-11-08T00:00:00.000Z", "week")).toBe(
      "Week of Nov 8"
    )
  })
})
