import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { DriverProfile, DriverVehicle } from "@/lib/driver-types"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import DriverOnboardingPage from "@/app/(driver)/driver/onboarding/page"

const { pushMock, replaceMock, searchParamsMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  searchParamsMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: vi.fn(),
  }),
  useSearchParams: () => searchParamsMock(),
}))

const { profileQueryMock, createProfileMock, createVehicleMock } = vi.hoisted(
  () => ({
    profileQueryMock: vi.fn(),
    createProfileMock: vi.fn(),
    createVehicleMock: vi.fn(),
  })
)

vi.mock("@/hooks/use-driver-profile", () => ({
  useDriverProfile: profileQueryMock,
  useCreateDriverProfile: () => ({
    mutateAsync: createProfileMock,
    isPending: false,
  }),
  useCreateVehicle: () => ({
    mutateAsync: createVehicleMock,
    isPending: false,
  }),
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

function vehicle(): DriverVehicle {
  return {
    id: "vehicle-1",
    driverId: "driver-1",
    make: "Toyota",
    model: "Corolla",
    color: "White",
    plateNumber: "ABC-123",
    approvalStatus: "PENDING",
    createdAt: now,
    updatedAt: now,
  }
}

function renderPage(next?: string) {
  searchParamsMock.mockReturnValue(
    new URLSearchParams(next === undefined ? undefined : { next })
  )

  return render(<DriverOnboardingPage />)
}

async function submitLicense(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("License number"), "LIC-123")
  await user.click(screen.getByRole("button", { name: /continue/i }))
  await screen.findByLabelText("Make")
}

beforeEach(() => {
  useAuthStore.setState({
    ...initialAuthState,
    accessToken: "access-token",
    status: "authenticated",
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
  })
  pushMock.mockReset()
  replaceMock.mockReset()
  searchParamsMock.mockReset()
  profileQueryMock.mockReset()
  profileQueryMock.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
  })
  createProfileMock.mockReset()
  createProfileMock.mockResolvedValue(driverProfile())
  createVehicleMock.mockReset()
  createVehicleMock.mockResolvedValue(vehicle())
})

describe("driver onboarding", () => {
  it("shows the account details and license field", () => {
    renderPage()

    expect(screen.getByText("Mona Hassan")).toBeVisible()
    expect(screen.getByText("mona@example.com")).toBeVisible()
    expect(screen.getByText("+201001234567")).toBeVisible()
    expect(screen.getByLabelText("License number")).toBeVisible()
  })

  it("creates the profile and moves to the vehicle step", async () => {
    const user = userEvent.setup()
    renderPage()

    await submitLicense(user)

    expect(createProfileMock).toHaveBeenCalledWith({ licenseNumber: "LIC-123" })
    expect(createProfileMock).toHaveBeenCalledTimes(1)
  })

  it("creates the vehicle and finishes at the driver home", async () => {
    const user = userEvent.setup()
    renderPage()

    await submitLicense(user)
    await user.type(screen.getByLabelText("Make"), "Toyota")
    await user.type(screen.getByLabelText("Model"), "Corolla")
    await user.type(screen.getByLabelText("Color"), "White")
    await user.type(screen.getByLabelText("Plate number"), "ABC-123")
    await user.click(screen.getByRole("button", { name: /finish setup/i }))

    await waitFor(() =>
      expect(createVehicleMock).toHaveBeenCalledWith({
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
      })
    )
    expect(pushMock).toHaveBeenCalledWith("/driver")
  })

  it("allows skipping the vehicle step", async () => {
    const user = userEvent.setup()
    renderPage()

    await submitLicense(user)
    await user.click(screen.getByRole("button", { name: /skip for now/i }))

    expect(pushMock).toHaveBeenCalledWith("/driver")
    expect(createVehicleMock).not.toHaveBeenCalled()
  })

  it("sends an existing profile straight to the driver home", async () => {
    profileQueryMock.mockReturnValue({
      data: driverProfile(),
      isLoading: false,
      isError: false,
      error: null,
    })
    renderPage()

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/driver"))
  })

  it("returns to a safe next driver path after completion", async () => {
    const user = userEvent.setup()
    renderPage("/driver/profile")

    await submitLicense(user)
    await user.type(screen.getByLabelText("Make"), "Toyota")
    await user.type(screen.getByLabelText("Model"), "Corolla")
    await user.type(screen.getByLabelText("Color"), "White")
    await user.type(screen.getByLabelText("Plate number"), "ABC-123")
    await user.click(screen.getByRole("button", { name: /finish setup/i }))

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/driver/profile")
    )
  })

  it("falls back for an unsafe external next destination", async () => {
    profileQueryMock.mockReturnValue({
      data: driverProfile(),
      isLoading: false,
      isError: false,
      error: null,
    })
    renderPage("https://evil.example/phish")

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/driver"))
    expect(replaceMock).not.toHaveBeenCalledWith("https://evil.example/phish")
  })
})
