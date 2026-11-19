import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createRide: vi.fn(),
  savedCard: vi.fn(),
  routerPush: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: mocks.routerPush }),
}))

vi.mock("@/components/app/place-search", () => ({
  PlaceSearch: ({ id, onValueChange }: {
    id: string
    onValueChange: (place: {
      id: string
      name: string
      latitude: number
      longitude: number
    } | null) => void
  }) => (
    <button
      type="button"
      onClick={() =>
        onValueChange({
          id,
          name: id,
          latitude: id === "pickup" ? 30 : 31,
          longitude: 30,
        })
      }
    >
      Set {id}
    </button>
  ),
}))

vi.mock("@/components/app/ride-map", () => ({
  RideMap: () => null,
}))

vi.mock("@/components/app/card-setup-form", () => ({
  CardSetupForm: ({ onSaved }: { onSaved: () => void }) => (
    <div data-testid="card-setup-form">
      <button type="button" onClick={onSaved}>
        Simulate card saved
      </button>
    </div>
  ),
}))

vi.mock("@/hooks/use-payments", () => ({
  useSavedCard: () => ({
    data: mocks.savedCard(),
    isLoading: false,
    refetch: vi.fn(),
  }),
}))

vi.mock("@/hooks/use-map-place-picker", () => ({
  useMapPlacePicker: () => ({
    activeTarget: "pickup",
    setActiveTarget: vi.fn(),
    isResolving: false,
    handleMapClick: vi.fn(),
    reset: vi.fn(),
  }),
}))

vi.mock("@/hooks/use-rides", () => ({
  useRideEstimate: () => ({
    data: {
      estimatedFare: "120.00",
      estimatedDistance: "5.0",
      estimatedDuration: "12",
      currency: "EGP",
      surgeMultiplier: "1",
    },
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
  useCreateRide: () => ({
    mutate: mocks.createRide,
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}))

import NewRidePage from "@/app/(rider)/rides/new/page"

async function chooseRoute(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /set pickup/i }))
  await user.click(screen.getByRole("button", { name: /set destination/i }))
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  window.history.replaceState({}, "", "/rides/new")
  mocks.savedCard.mockReturnValue({ card: null })
})

describe("new ride payment method", () => {
  it("allows selecting Card and shows the booking card guide", async () => {
    const user = userEvent.setup()
    mocks.savedCard.mockReturnValue({ card: { brand: "visa", last4: "4242" } })
    render(<NewRidePage />)

    const card = screen.getByRole("radio", { name: /Card/ })
    expect(card).toBeEnabled()

    await user.click(card)

    expect(card).toBeChecked()
    expect(
      screen.getByText(
        "Choose Card, add it in your profile, then we'll charge it after your ride is completed."
      )
    ).toBeTruthy()
  })

  it("shows the guide only when opened", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    expect(
      screen.queryByText(/add it in your profile/i)
    ).not.toBeVisible()

    await user.click(
      screen.getByRole("button", { name: /how card payment works/i })
    )

    expect(
      screen.getByText(
        "Choose Card, add it in your profile, then we'll charge it after your ride is completed."
      )
    ).toBeVisible()
  })

  it("does not request a ride when opening the card payment guide", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    await user.click(
      screen.getByRole("button", { name: /how card payment works/i })
    )

    expect(mocks.createRide).not.toHaveBeenCalled()
  })

  it("takes the rider to Profile when Card is selected without a saved card", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    await user.click(screen.getByRole("radio", { name: /Card/ }))

    expect(mocks.routerPush).toHaveBeenCalledWith("/profile?next=/rides/new")
    expect(screen.queryByTestId("card-setup-form")).toBeNull()
  })

  it("keeps Card selected when the rider returns from Profile", async () => {
    window.history.replaceState({}, "", "/rides/new?card=saved")
    render(<NewRidePage />)

    expect(screen.getByRole("radio", { name: /Card/ })).toBeChecked()
  })

  it("shows the saved card on the Card option without a setup form", async () => {
    const user = userEvent.setup()
    mocks.savedCard.mockReturnValue({ card: { brand: "visa", last4: "4242" } })
    render(<NewRidePage />)
    await chooseRoute(user)
    await user.click(screen.getByRole("radio", { name: /Card/ }))

    expect(screen.getAllByText("Visa •••• 4242").length).toBeGreaterThan(0)
    expect(screen.queryByTestId("card-setup-form")).toBeNull()
    expect(screen.getByRole("button", { name: /request ride/i })).toBeEnabled()
  })

  it("keeps the Cash flow unchanged", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)
    await chooseRoute(user)

    expect(screen.getByRole("button", { name: /request ride/i })).toBeEnabled()
    expect(screen.queryByTestId("card-setup-form")).toBeNull()
  })
})
