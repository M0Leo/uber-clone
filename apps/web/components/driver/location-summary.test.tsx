import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LocationSummary } from "./location-summary"

const { labelMock } = vi.hoisted(() => ({
  labelMock: vi.fn(),
}))

vi.mock("@/hooks/use-location-label", () => ({
  useLocationLabel: labelMock,
}))

const coordinates = { latitude: 30.0444, longitude: 31.2357 }

function renderSummary(updatedAt = new Date().toISOString()) {
  return render(
    <LocationSummary
      coordinates={coordinates}
      updatedAt={updatedAt}
      status="ready"
      onRefresh={vi.fn()}
    />
  )
}

beforeEach(() => {
  labelMock.mockReset()
  labelMock.mockReturnValue({
    data: null,
    isLoading: false,
    isError: true,
    error: new Error("Address lookup failed"),
  })
})

describe("LocationSummary", () => {
  it("renders a reverse-geocoded address when available", () => {
    labelMock.mockReturnValue({
      data: { ...coordinates, address: "Tahrir Square" },
      isLoading: false,
      isError: false,
      error: null,
    })

    renderSummary()

    expect(screen.getByText("Tahrir Square")).toBeVisible()
  })

  it("falls back to formatted coordinates when geocoding fails", () => {
    renderSummary()

    expect(screen.getByText("30.04440, 31.23570")).toBeVisible()
  })

  it("shows the relative update time and refreshes", async () => {
    const user = userEvent.setup()
    const onRefresh = vi.fn()
    render(
      <LocationSummary
        coordinates={coordinates}
        updatedAt={new Date(Date.now() - 125_000).toISOString()}
        status="ready"
        onRefresh={onRefresh}
      />
    )

    expect(screen.getByText("Updated 2m ago")).toBeVisible()

    await user.click(screen.getByRole("button", { name: /update location/i }))
    expect(onRefresh).toHaveBeenCalled()
  })
})
