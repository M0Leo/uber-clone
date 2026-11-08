import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { Ride } from "@/lib/ride-types"
import { ActiveRideCard } from "./active-ride-card"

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
