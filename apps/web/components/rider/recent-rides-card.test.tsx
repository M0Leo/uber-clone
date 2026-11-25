import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Ride } from "@/lib/ride-types"
import { useRideHistory } from "@/hooks/use-rides"
import { RecentRidesCard } from "./recent-rides-card"

vi.mock("@/hooks/use-rides", () => ({
  useRideHistory: vi.fn(),
}))

const historyMock = vi.mocked(useRideHistory)

const ride: Ride = {
  id: "ride-1",
  riderId: "rider-1",
  driverId: "driver-1",
  status: "COMPLETED",
  pickup: { latitude: 30, longitude: 31, address: "Pickup address" },
  dropoff: { latitude: 30.05, longitude: 31.05, address: "Dropoff address" },
  route: null,
  estimatedDistance: "8.40",
  estimatedDuration: 22,
  estimatedFare: "96.00",
  actualDistance: "8.50",
  actualDuration: 24,
  finalFare: "96.00",
  surgeMultiplier: "1.00",
  currency: "EGP",
  requestedAt: "2026-11-08T14:05:00.000Z",
  acceptedAt: null,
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
    fullName: "Rider One",
    email: "rider@example.com",
    phone: "+201001234567",
    photoUrl: null,
    role: "RIDER",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
  },
  driver: null,
  payment: null,
  createdAt: "2026-11-08T14:05:00.000Z",
  updatedAt: "2026-11-08T14:30:00.000Z",
}

function queryResult(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      data: [ride],
      meta: { page: 1, limit: 3, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

beforeEach(() => {
  historyMock.mockReset()
  historyMock.mockReturnValue(queryResult() as never)
})

describe("RecentRidesCard", () => {
  it("renders recent rides and a link to full history", () => {
    render(<RecentRidesCard />)

    expect(screen.getByText("Recent rides")).toBeVisible()
    expect(screen.getByRole("link", { name: /View all/ })).toHaveAttribute(
      "href",
      "/history"
    )
    expect(screen.getByText("Completed")).toBeVisible()
    expect(screen.getByText("Pickup address")).toBeVisible()
  })

  it("renders the empty state", () => {
    historyMock.mockReturnValue(
      queryResult({
        data: {
          data: [],
          meta: { page: 1, limit: 3, total: 0, totalPages: 0 },
        },
      }) as never
    )

    render(<RecentRidesCard />)

    expect(screen.getByText("No rides yet")).toBeVisible()
  })

  it("renders a loading state", () => {
    historyMock.mockReturnValue(
      queryResult({ data: undefined, isLoading: true }) as never
    )

    render(<RecentRidesCard />)

    expect(screen.getByRole("status")).toBeVisible()
  })

  it("renders a retryable error state", () => {
    historyMock.mockReturnValue(
      queryResult({ data: undefined, isError: true }) as never
    )

    render(<RecentRidesCard />)

    expect(screen.getByRole("alert")).toBeVisible()
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible()
  })
})
