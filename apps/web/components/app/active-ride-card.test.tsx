import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ridesApi } from "@/lib/rides-api"
import type { Ride } from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"
import { ActiveRideCard } from "./active-ride-card"

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    cancel: vi.fn(),
    updateFare: vi.fn(),
  },
}))

const cancelMock = vi.mocked(ridesApi.cancel)
const updateFareMock = vi.mocked(ridesApi.updateFare)

const now = "2026-11-05T10:00:00.000Z"

function ride(overrides: Partial<Ride> = {}): Ride {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "ACCEPTED",
    pickup: {
      latitude: 30.0444,
      longitude: 31.2357,
      address: "Tahrir Square, Cairo",
    },
    dropoff: {
      latitude: 30.0626,
      longitude: 31.2497,
      address: "Ramses Station, Cairo",
    },
    route: null,
    estimatedDistance: "5.25",
    estimatedDuration: 18,
    estimatedFare: "120.00",
    actualDistance: null,
    actualDuration: null,
    finalFare: null,
    surgeMultiplier: "1.00",
    currency: "EGP",
    requestedAt: "2026-11-05T09:55:00.000Z",
    acceptedAt: "2026-11-05T09:56:00.000Z",
    arrivedAt: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    cancelledById: null,
    rating: null,
    feedback: null,
    rider: {
      id: "rider-1",
      fullName: "Nour Adel",
      email: "nour@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "RIDER",
      createdAt: now,
      updatedAt: now,
    },
    driver: {
      id: "driver-1",
      fullName: "Mona Hassan",
      photoUrl: null,
      rating: "4.80",
      totalRides: 10,
      vehicle: {
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
      },
    },
    payment: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function requestedRide(overrides: Partial<Ride> = {}): Ride {
  return ride({
    driverId: null,
    driver: null,
    status: "REQUESTED",
    acceptedAt: null,
    ...overrides,
  })
}

function renderCard(activeRide: Ride) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <ActiveRideCard ride={activeRide} />
    </QueryClientProvider>
  )
}

function requestedAtSecondsAgo(seconds: number): string {
  return new Date(Date.now() - seconds * 1_000).toISOString()
}

beforeEach(() => {
  window.sessionStorage.clear()
  cancelMock.mockReset()
  cancelMock.mockResolvedValue(requestedRide())
  updateFareMock.mockReset()
  updateFareMock.mockResolvedValue(requestedRide())
  useAuthStore.setState({
    accessToken: "token",
    user: {
      id: "rider-1",
      fullName: "Nour Adel",
      email: "nour@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "RIDER",
      createdAt: now,
      updatedAt: now,
    },
    status: "authenticated",
  })
})

describe("ActiveRideCard driver status", () => {
  it("says the driver has arrived when arrivedAt is set", () => {
    renderCard(ride({ arrivedAt: "2026-11-05T09:58:00.000Z" }))

    expect(screen.getByText("Your driver has arrived.")).toBeVisible()
  })

  it("keeps the on-the-way copy before arrival", () => {
    renderCard(ride())

    expect(
      screen.getByText("Mona Hassan is heading to your pickup.")
    ).toBeVisible()
  })
})

describe("ActiveRideCard search prompt", () => {
  it("keeps the waiting copy while a ride is searching", () => {
    renderCard(requestedRide())

    expect(screen.getByText("Waiting for a driver to accept.")).toBeVisible()
    expect(screen.queryByText("No drivers available")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /retry search/i })
    ).not.toBeInTheDocument()
  })

  it("does not prompt before 60 seconds", () => {
    renderCard(requestedRide({ requestedAt: requestedAtSecondsAgo(30) }))

    expect(
      screen.queryByText("Still looking for a driver?")
    ).not.toBeInTheDocument()
  })

  it("offers raise fare, continue, and decline after 60 seconds", async () => {
    renderCard(requestedRide({ requestedAt: requestedAtSecondsAgo(61) }))

    expect(
      await screen.findByText("Still looking for a driver?")
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Raise fare" })
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Keep searching" })
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Decline ride" })
    ).toBeVisible()
  })

  it("focuses the fare editor and dismisses the prompt on Raise fare", async () => {
    const user = userEvent.setup()
    renderCard(requestedRide({ requestedAt: requestedAtSecondsAgo(61) }))

    await user.click(
      await screen.findByRole("button", { name: "Raise fare" })
    )

    expect(document.activeElement?.id).toBe("fare-ride-1")
    expect(
      screen.queryByText("Still looking for a driver?")
    ).not.toBeInTheDocument()
  })

  it("remembers Keep searching so the prompt stays dismissed", async () => {
    const user = userEvent.setup()
    const searching = requestedRide({ requestedAt: requestedAtSecondsAgo(61) })
    const { unmount } = renderCard(searching)

    await user.click(
      await screen.findByRole("button", { name: "Keep searching" })
    )
    expect(
      screen.queryByText("Still looking for a driver?")
    ).not.toBeInTheDocument()

    unmount()
    renderCard(searching)

    expect(
      screen.queryByText("Still looking for a driver?")
    ).not.toBeInTheDocument()
  })

  it("cancels the ride when Decline ride is clicked", async () => {
    const user = userEvent.setup()
    renderCard(requestedRide({ requestedAt: requestedAtSecondsAgo(61) }))

    await user.click(
      await screen.findByRole("button", { name: "Decline ride" })
    )

    expect(cancelMock).toHaveBeenCalledWith("ride-1", "token")
  })

  it("never prompts for a ride with an accepted driver", () => {
    renderCard(ride({ requestedAt: requestedAtSecondsAgo(61) }))

    expect(
      screen.queryByText("Still looking for a driver?")
    ).not.toBeInTheDocument()
  })
})
