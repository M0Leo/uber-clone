import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { RideRequestSummary } from "@/lib/driver-types"
import type { RideOfferWindow } from "@/lib/ride-types"
import { OfferSheet } from "./offer-sheet"

type Offer = RideOfferWindow &
  Partial<
    Pick<
      RideRequestSummary,
      | "pickup"
      | "dropoff"
      | "estimatedDistance"
      | "estimatedDuration"
      | "estimatedFare"
      | "distanceToPickupKm"
    >
  >

function makeOffer(
  overrides: Partial<Offer> = {},
  expiresInMs = 60_000
): Offer {
  return {
    rideId: "ride-1",
    fare: "45.00",
    shownAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    pickup: {
      latitude: 30.0444,
      longitude: 31.2357,
      address: "12 Tahrir Square",
    },
    dropoff: {
      latitude: 30.0756,
      longitude: 31.3445,
      address: "Cairo Festival City",
    },
    estimatedDistance: "8.4",
    estimatedDuration: 22,
    estimatedFare: "45.00",
    distanceToPickupKm: 2.4,
    ...overrides,
  }
}

function renderSheet(overrides: Partial<Offer> = {}) {
  const onAccept = vi.fn()
  const onReject = vi.fn()
  const onExpire = vi.fn()
  const { rerender } = render(
    <OfferSheet
      offer={makeOffer(overrides)}
      isAccepting={false}
      error={null}
      onAccept={onAccept}
      onReject={onReject}
      onExpire={onExpire}
    />
  )

  return { onAccept, onReject, onExpire, rerender }
}

afterEach(() => {
  vi.useRealTimers()
})

describe("OfferSheet", () => {
  it("renders the request details and fare", () => {
    renderSheet()

    expect(screen.getByText("12 Tahrir Square")).toBeVisible()
    expect(screen.getByText("Cairo Festival City")).toBeVisible()
    expect(screen.getByText(/2.4 km to pickup/i)).toBeVisible()
    expect(screen.getByText(/8.4 km/)).toBeVisible()
    expect(screen.getByText(/22 min/)).toBeVisible()
    expect(screen.getByText(/EGP 45/)).toBeVisible()
  })

  it("is an accessible dialog focused on Accept", () => {
    renderSheet()

    expect(
      screen.getByRole("dialog", { name: /new ride request/i })
    ).toBeVisible()
    expect(screen.getByRole("button", { name: /accept ride/i })).toHaveFocus()
  })

  it("calls the accept and reject callbacks", () => {
    const { onAccept, onReject } = renderSheet()

    fireEvent.click(screen.getByRole("button", { name: /accept ride/i }))
    expect(onAccept).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: /^reject ride$/i }))
    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it("rejects on Escape", () => {
    const { onReject } = renderSheet()

    fireEvent.keyDown(document, { key: "Escape" })

    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it("does not reject when the backdrop is clicked", () => {
    const { onReject } = renderSheet()

    fireEvent.click(screen.getByTestId("offer-backdrop"))

    expect(onReject).not.toHaveBeenCalled()
  })

  it("disables Accept after the countdown reaches zero", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-05T10:00:00.000Z"))
    const onExpire = vi.fn()

    render(
      <OfferSheet
        offer={makeOffer({ expiresAt: "2026-11-05T10:00:05.000Z" }, 5_000)}
        isAccepting={false}
        error={null}
        onAccept={vi.fn()}
        onReject={vi.fn()}
        onExpire={onExpire}
      />
    )

    expect(screen.getByRole("button", { name: /accept ride/i })).toBeEnabled()

    act(() => vi.advanceTimersByTime(5_000))

    expect(screen.getByRole("button", { name: /accept ride/i })).toBeDisabled()
    expect(onExpire).toHaveBeenCalledTimes(1)
  })
})
