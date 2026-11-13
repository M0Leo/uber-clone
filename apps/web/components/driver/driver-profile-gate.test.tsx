import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { DriverProfile } from "@/lib/driver-types"
import { ApiError } from "@/lib/api-client"
import { DriverProfileGate } from "./driver-profile-gate"

const { replaceMock, pathnameMock, refetchMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  pathnameMock: vi.fn(),
  refetchMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock(),
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
    refresh: vi.fn(),
  }),
}))

const { profileQueryMock } = vi.hoisted(() => ({
  profileQueryMock: vi.fn(),
}))

vi.mock("@/hooks/use-driver-profile", () => ({
  useDriverProfile: profileQueryMock,
}))

const now = "2026-11-05T10:00:00.000Z"

function driverProfile(): DriverProfile {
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
    vehicle: null,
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
  }
}

function query(overrides: Record<string, unknown> = {}) {
  return {
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
    refetch: refetchMock,
    ...overrides,
  }
}

function missingProfileError() {
  return new ApiError(
    "Driver profile not found",
    404,
    {},
    "DRIVER_PROFILE_NOT_FOUND"
  )
}

function renderGate() {
  return render(
    <DriverProfileGate>
      <div>Driver content</div>
    </DriverProfileGate>
  )
}

beforeEach(() => {
  replaceMock.mockReset()
  pathnameMock.mockReset()
  refetchMock.mockReset()
  profileQueryMock.mockReset()
})

describe("DriverProfileGate", () => {
  it("sends a driver without a profile to onboarding", async () => {
    pathnameMock.mockReturnValue("/driver")
    profileQueryMock.mockReturnValue(
      query({ isError: true, error: missingProfileError() })
    )

    renderGate()

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/driver/onboarding?next=%2Fdriver"
      )
    )
    expect(screen.queryByText("Driver content")).not.toBeInTheDocument()
  })

  it("preserves the requested route in the onboarding next parameter", async () => {
    pathnameMock.mockReturnValue("/driver/profile")
    profileQueryMock.mockReturnValue(
      query({ isError: true, error: missingProfileError() })
    )

    renderGate()

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/driver/onboarding?next=%2Fdriver%2Fprofile"
      )
    )
  })

  it("renders onboarding for a driver without a profile", () => {
    pathnameMock.mockReturnValue("/driver/onboarding")
    profileQueryMock.mockReturnValue(
      query({ isError: true, error: missingProfileError() })
    )

    renderGate()

    expect(screen.getByText("Driver content")).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it("keeps onboarding mounted while the profile request is loading", () => {
    pathnameMock.mockReturnValue("/driver/onboarding")
    profileQueryMock.mockReturnValue(query({ isLoading: true }))

    renderGate()

    expect(screen.getByText("Driver content")).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it("renders onboarding even when a profile already exists", () => {
    pathnameMock.mockReturnValue("/driver/onboarding")
    profileQueryMock.mockReturnValue(query({ data: driverProfile() }))

    renderGate()

    expect(screen.getByText("Driver content")).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it("shows a retry card for other profile errors without redirecting", async () => {
    const user = userEvent.setup()
    pathnameMock.mockReturnValue("/driver")
    profileQueryMock.mockReturnValue(
      query({ isError: true, error: new Error("Network unavailable") })
    )

    renderGate()

    expect(
      await screen.findByText("Couldn't load your driver profile")
    ).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: /try again/i }))
    expect(refetchMock).toHaveBeenCalled()
  })
})
