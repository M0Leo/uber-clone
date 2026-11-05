import { describe, expect, it } from "vitest"
import { formatUpdatedAgo } from "./format"

const now = new Date("2026-11-05T10:00:00.000Z")

describe("formatUpdatedAgo", () => {
  it("formats sub-second updates as just now", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 500)).toBe(
      "Updated just now",
    )
  })

  it("formats recent updates in seconds", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 2_000)).toBe(
      "Updated 2s ago",
    )
  })

  it("formats older updates in minutes", () => {
    expect(formatUpdatedAgo(now.toISOString(), now.getTime() + 125_000)).toBe(
      "Updated 2m ago",
    )
  })
})
