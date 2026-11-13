import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ridesApi } from "@/lib/rides-api"
import type { Ride } from "@/lib/ride-types"
import type { DispatchState } from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"
import { rideKeys } from "@/hooks/use-rides"
import { ActiveRideCard } from "./active-ride-card"

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    retryDispatch: vi.fn(),
    cancel: vi.fn(),
    updateFare: vi.fn(),
  },
}))

const retryDispatchMock = vi.mocked(ridesApi.retryDispatch)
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
    id: "ride-1",
    driverId: null,
    driver: null,
    status: "REQUESTED",
    acceptedAt: null,
    ...overrides,
  })
}

function renderCard(
  activeRide: Ride,
  dispatchState: DispatchState | null = null
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  const view = render(
    <QueryClientProvider client={client}>
      <ActiveRideCard ride={activeRide} dispatchState={dispatchState} />
    </QueryClientProvider>
  )

  return { ...view, client }
}

beforeEach(() => {
  retryDispatchMock.mockReset()
  retryDispatchMock.mockResolvedValue({
    ride: requestedRide(),
    dispatchState: "SEARCHING",
  })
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

describe("ActiveRideCard no-drivers state", () => {
  it("shows the no-drivers alert instead of the waiting block", () => {
    renderCard(requestedRide(), "NO_DRIVERS")

    expect(screen.getByText("No drivers available")).toBeVisible()
    expect(
      screen.getByText(
        "We couldn't find a driver in your area right now. Try again or cancel this request."
      )
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Retry search" })
    ).toBeVisible()
    expect(
      screen.queryByText("Waiting for a driver to accept.")
    ).not.toBeInTheDocument()
  })

  it("retries dispatch with the ride id and token", async () => {
    const user = userEvent.setup()
    renderCard(requestedRide(), "NO_DRIVERS")

    await user.click(screen.getByRole("button", { name: "Retry search" }))

    expect(retryDispatchMock).toHaveBeenCalledWith("ride-1", "token")
  })

  it("updates the active ride cache after a successful retry", async () => {
    const user = userEvent.setup()
    const response = {
      ride: requestedRide(),
      dispatchState: "SEARCHING" as const,
    }
    retryDispatchMock.mockResolvedValue(response)
    const { client } = renderCard(requestedRide(), "NO_DRIVERS")

    await user.click(screen.getByRole("button", { name: "Retry search" }))

    await waitFor(() =>
      expect(client.getQueryData(rideKeys.active("rider-1"))).toEqual(response)
    )
  })

  it("keeps the waiting copy while the search continues", () => {
    renderCard(requestedRide(), "SEARCHING")

    expect(
      screen.queryByText("No drivers available")
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("Waiting for a driver to accept.")
    ).toBeVisible()
  })

  it("keeps the waiting copy when dispatch state is null", () => {
    renderCard(requestedRide(), null)

    expect(
      screen.queryByText("No drivers available")
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("Waiting for a driver to accept.")
    ).toBeVisible()
  })

  it.each(["ACCEPTED", "COMPLETED"] as const)(
    "never shows the no-drivers alert for %s rides",
    (status) => {
      renderCard(ride({ status, driverId: "driver-1" }), "NO_DRIVERS")

      expect(screen.queryByText("No drivers available")).not.toBeInTheDocument()
    }
  )

  it("shows the retry error when the retry fails", async () => {
    const user = userEvent.setup()
    retryDispatchMock.mockRejectedValue(new Error("Network down"))
    renderCard(requestedRide(), "NO_DRIVERS")

    await user.click(screen.getByRole("button", { name: "Retry search" }))

    expect(await screen.findByText("Network down")).toBeVisible()
  })

  it("keeps the cancel action available while no drivers are available", () => {
    renderCard(requestedRide(), "NO_DRIVERS")

    expect(
      screen.getByRole("button", { name: /cancel ride/i })
    ).toBeVisible()
  })
})
