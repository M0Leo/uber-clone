import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { DriverLocation } from "@/lib/driver-types"
import { DriverLocationStatus } from "./driver-location-status"

function location(ageMs: number): DriverLocation {
  return {
    latitude: 30.011,
    longitude: 31.022,
    updatedAt: new Date(Date.now() - ageMs).toISOString(),
  }
}

describe("DriverLocationStatus", () => {
  it("waits for the driver's first location", () => {
    render(<DriverLocationStatus location={null} />)

    expect(screen.getByText("Waiting for driver location")).toBeVisible()
  })

  it("shows a live location updated recently", () => {
    render(<DriverLocationStatus location={location(2_000)} />)

    expect(screen.getByText("Updated 2s ago")).toBeVisible()
    expect(screen.getByText("Live")).toBeVisible()
  })

  it("warns when the latest location is stale", () => {
    render(<DriverLocationStatus location={location(31_000)} />)

    expect(screen.getByText("Location may be stale")).toBeVisible()
    expect(screen.queryByText("Live")).not.toBeInTheDocument()
  })

  it("shows an unavailable message without removing the ride card", () => {
    render(
      <>
        <div>Ride card</div>
        <DriverLocationStatus location={location(2_000)} isError />
      </>
    )

    expect(screen.getByText("Ride card")).toBeVisible()
    expect(screen.getByText("Driver location is unavailable")).toBeVisible()
  })
})
