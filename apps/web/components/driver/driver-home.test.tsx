import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DriverHomePage from "@/app/(driver)/driver/page"
import type { DriverProfile, DriverVehicle } from "@/lib/driver-types"

const { locationMock, profileQueryMock, activeRideMock, updateStatusMock } =
  vi.hoisted(() => ({
    locationMock: vi.fn(),
    profileQueryMock: vi.fn(),
    activeRideMock: vi.fn(),
    updateStatusMock: {
      mutate: vi.fn(),
      reset: vi.fn(),
      isPending: false,
      isError: false,
      error: null as Error | null,
    },
  }))

vi.mock("@/components/driver/driver-location-context", () => ({
  useDriverLocation: locationMock,
}))

vi.mock("@/hooks/use-driver-profile", () => ({
  useDriverProfile: profileQueryMock,
  useUpdateDriverStatus: () => ({
    mutate: updateStatusMock.mutate,
    reset: updateStatusMock.reset,
    isPending: updateStatusMock.isPending,
    isError: updateStatusMock.isError,
    error: updateStatusMock.error,
  }),
}))

vi.mock("@/hooks/use-rides", () => ({
  useActiveRide: activeRideMock,
}))

vi.mock("@/components/app/ride-map", () => ({
  RideMap: () => null,
}))

vi.mock("@/components/driver/location-summary", () => ({
  LocationSummary: () => null,
}))

const now = "2026-11-05T10:00:00.000Z"

function approvedVehicle(): DriverVehicle {
  return {
    id: "vehicle-1",
    driverId: "driver-1",
    make: "Toyota",
    model: "Corolla",
    color: "White",
    plateNumber: "ABC-123",
    approvalStatus: "APPROVED",
    createdAt: now,
    updatedAt: now,
  }
}

function driverProfile(
  overrides: Partial<DriverProfile> = {}
): DriverProfile {
  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "LIC-123",
    status: "OFFLINE",
    isOnline: false,
    isAvailable: false,
    rating: "4.80",
    totalRides: 10,
    currentLocation: null,
    vehicle: approvedVehicle(),
    user: {
      id: "user-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "DRIVER",
      createdAt: now,
      updatedAt: now,
    },
    ...overrides,
  }
}

function readyLocation(
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    coordinates: { latitude: 30.0444, longitude: 31.2357 },
    status: "ready",
    error: null,
    updatedAt: now,
    lastSharedAt: null,
    refresh: vi.fn(),
    ...overrides,
  }
}

beforeEach(() => {
  locationMock.mockReset()
  profileQueryMock.mockReset()
  activeRideMock.mockReset()
  updateStatusMock.mutate.mockReset()
  updateStatusMock.reset.mockReset()
  updateStatusMock.isPending = false
  updateStatusMock.isError = false
  updateStatusMock.error = null

  activeRideMock.mockReturnValue({ data: { ride: null, dispatchState: null } })
  profileQueryMock.mockReturnValue({
    data: driverProfile(),
    isLoading: false,
    isError: false,
    error: null,
  })
  locationMock.mockReturnValue(readyLocation())
})

describe("DriverHomePage status toggle", () => {
  it("sends the current coordinates when going online", async () => {
    const user = userEvent.setup()
    render(<DriverHomePage />)

    await user.click(screen.getByRole("button", { name: "Go online" }))

    expect(updateStatusMock.mutate).toHaveBeenCalledWith({
      isOnline: true,
      isAvailable: true,
      latitude: 30.0444,
      longitude: 31.2357,
    })
  })

  it("blocks going online without coordinates and stays offline", () => {
    profileQueryMock.mockReturnValue({
      data: driverProfile({ currentLocation: null }),
      isLoading: false,
      isError: false,
      error: null,
    })
    locationMock.mockReturnValue(readyLocation({ coordinates: null }))

    render(<DriverHomePage />)

    const goOnline = screen.getByRole("button", { name: "Go online" })
    expect(goOnline).toBeDisabled()
    fireEvent.click(goOnline)

    expect(updateStatusMock.mutate).not.toHaveBeenCalled()
    expect(screen.getByText("Ready when you are")).toBeVisible()
    expect(screen.getByText("Finding your location")).toBeVisible()
  })

  it("keeps an API error visible without faking an online state", () => {
    updateStatusMock.isError = true
    updateStatusMock.error = new Error(
      "Driver location is required to be online"
    )

    render(<DriverHomePage />)

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Driver location is required to be online"
    )
    expect(screen.getByText("Ready when you are")).toBeVisible()
  })
})
