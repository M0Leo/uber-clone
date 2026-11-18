import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DriverProfilePage from "@/app/(driver)/driver/profile/page"
import { ApiError } from "@/lib/api-client"
import type { DriverProfile, DriverVehicle } from "@/lib/driver-types"

const {
  profileQueryMock,
  updateLicenseMock,
  createVehicleMock,
  updateVehicleMock,
} = vi.hoisted(() => ({
  profileQueryMock: vi.fn(),
  updateLicenseMock: vi.fn(),
  createVehicleMock: vi.fn(),
  updateVehicleMock: vi.fn(),
}))

vi.mock("@/hooks/use-driver-profile", () => ({
  useDriverProfile: profileQueryMock,
  useUpdateDriverLicense: () => ({
    mutateAsync: updateLicenseMock,
    isPending: false,
  }),
  useCreateVehicle: () => ({
    mutateAsync: createVehicleMock,
    isPending: false,
  }),
  useUpdateVehicle: () => ({
    mutateAsync: updateVehicleMock,
    isPending: false,
  }),
}))

vi.mock("@/hooks/use-payouts", () => ({
  usePayoutStatus: () => ({
    data: {
      accountId: "acct_1",
      onboarded: true,
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    },
    isLoading: false,
    isError: false,
  }),
  useCreatePayoutAccount: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

const now = "2026-11-05T10:00:00.000Z"

function vehicle(overrides: Partial<DriverVehicle> = {}): DriverVehicle {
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
    ...overrides,
  }
}

function driverProfile(overrides: Partial<DriverProfile> = {}): DriverProfile {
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
    vehicle: vehicle(),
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

function renderPage(profile: DriverProfile = driverProfile()) {
  profileQueryMock.mockReturnValue({
    data: profile,
    isLoading: false,
    isError: false,
    error: null,
  })

  return render(<DriverProfilePage />)
}

beforeEach(() => {
  profileQueryMock.mockReset()
  updateLicenseMock.mockReset()
  createVehicleMock.mockReset()
  updateVehicleMock.mockReset()

  updateLicenseMock.mockResolvedValue(
    driverProfile({ licenseNumber: "LIC-999" })
  )
  createVehicleMock.mockResolvedValue(vehicle({ approvalStatus: "PENDING" }))
  updateVehicleMock.mockResolvedValue(vehicle({ approvalStatus: "PENDING" }))
})

describe("driver profile", () => {
  it("renders the read-only personal information and license", () => {
    renderPage()

    expect(screen.getByText("Mona Hassan")).toBeVisible()
    expect(screen.getByText("mona@example.com")).toBeVisible()
    expect(screen.getByText("+201001234567")).toBeVisible()
    expect(screen.getByText("LIC-123")).toBeVisible()
  })

  it("saves a changed license", async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole("button", { name: /edit license/i }))
    const input = screen.getByLabelText("License number")
    await user.clear(input)
    await user.type(input, "LIC-999")
    await user.click(screen.getByRole("button", { name: /save license/i }))

    await waitFor(() =>
      expect(updateLicenseMock).toHaveBeenCalledWith({
        licenseNumber: "LIC-999",
      })
    )
  })

  it("adds a vehicle when none exists", async () => {
    const user = userEvent.setup()
    renderPage(driverProfile({ vehicle: null }))

    expect(screen.getByText(/no vehicle on file/i)).toBeVisible()

    await user.type(screen.getByLabelText("Make"), "Toyota")
    await user.type(screen.getByLabelText("Model"), "Corolla")
    await user.type(screen.getByLabelText("Color"), "White")
    await user.type(screen.getByLabelText("Plate number"), "ABC-123")
    await user.click(screen.getByRole("button", { name: /add vehicle/i }))

    await waitFor(() =>
      expect(createVehicleMock).toHaveBeenCalledWith({
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
      })
    )
  })

  it("shows an approved vehicle", () => {
    renderPage()

    expect(screen.getByText("Approved")).toBeVisible()
  })

  it("explains that a pending vehicle blocks going online", () => {
    renderPage(
      driverProfile({ vehicle: vehicle({ approvalStatus: "PENDING" }) })
    )

    expect(screen.getByText("Under review")).toBeVisible()
    expect(screen.getByText(/can't go online/i)).toBeVisible()
  })

  it("shows a rejected vehicle needs attention", () => {
    renderPage(
      driverProfile({ vehicle: vehicle({ approvalStatus: "REJECTED" }) })
    )

    expect(screen.getByText("Needs attention")).toBeVisible()
  })

  it("warns that editing the vehicle resets approval and takes the driver offline", async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole("button", { name: /edit vehicle/i }))

    expect(screen.getByText(/saving resets approval to pending/i)).toBeVisible()
    expect(screen.getByText(/takes you offline/i)).toBeVisible()
  })

  it("shows an active-ride error in the vehicle form", async () => {
    const user = userEvent.setup()
    updateVehicleMock.mockRejectedValue(
      new ApiError(
        "Cannot change vehicle during an active ride",
        409,
        {},
        "DRIVER_HAS_ACTIVE_RIDE"
      )
    )
    renderPage()

    await user.click(screen.getByRole("button", { name: /edit vehicle/i }))
    await user.click(screen.getByRole("button", { name: /save vehicle/i }))

    expect(
      await screen.findByText(/cannot change vehicle during an active ride/i)
    ).toBeVisible()
    expect(screen.getByRole("button", { name: /save vehicle/i })).toBeVisible()
  })
})
