import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createRide: vi.fn(),
  savedCard: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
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
  mocks.savedCard.mockReturnValue({ card: null })
})

describe("new ride payment method", () => {
  it("allows selecting Card and keeps the payment guide copy", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    const card = screen.getByRole("radio", { name: /Card/ })
    expect(card).toBeEnabled()

    await user.click(card)

    expect(card).toBeChecked()
    expect(
      screen.getByText(
        "Choose Card, request your ride, then enter your card in Stripe's secure form on the home page after the ride is completed."
      )
    ).toBeTruthy()
  })

  it("shows the guide only when opened", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    expect(
      screen.queryByText(/enter your card in Stripe's secure form/i)
    ).not.toBeVisible()

    await user.click(
      screen.getByRole("button", { name: /how card payment works/i })
    )

    expect(
      screen.getByText(
        "Choose Card, request your ride, then enter your card in Stripe's secure form on the home page after the ride is completed."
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

  it("requires a saved card before requesting a Card ride", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)
    await chooseRoute(user)

    expect(screen.getByRole("button", { name: /request ride/i })).toBeEnabled()

    await user.click(screen.getByRole("radio", { name: /Card/ }))

    expect(screen.getByTestId("card-setup-form")).toBeTruthy()
    expect(screen.getByRole("button", { name: /request ride/i })).toBeDisabled()
  })

  it("enables the ride request after the card is saved", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<NewRidePage />)
    await chooseRoute(user)
    await user.click(screen.getByRole("radio", { name: /Card/ }))

    mocks.savedCard.mockReturnValue({ card: { brand: "visa", last4: "4242" } })
    await user.click(screen.getByRole("button", { name: /simulate card saved/i }))
    rerender(<NewRidePage />)

    await waitFor(() => {
      expect(screen.getAllByText("Visa •••• 4242").length).toBeGreaterThan(0)
    })
    expect(screen.getByRole("button", { name: /request ride/i })).toBeEnabled()
  })

  it("shows a saved card and allows changing it", async () => {
    const user = userEvent.setup()
    mocks.savedCard.mockReturnValue({ card: { brand: "visa", last4: "4242" } })
    render(<NewRidePage />)
    await chooseRoute(user)
    await user.click(screen.getByRole("radio", { name: /Card/ }))

    expect(screen.getAllByText("Visa •••• 4242").length).toBeGreaterThan(0)
    expect(screen.queryByTestId("card-setup-form")).toBeNull()

    await user.click(screen.getByRole("button", { name: /change card/i }))

    expect(screen.getByTestId("card-setup-form")).toBeTruthy()
    expect(screen.getByRole("button", { name: /request ride/i })).toBeDisabled()
  })

  it("keeps the Cash flow unchanged", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)
    await chooseRoute(user)

    expect(screen.getByRole("button", { name: /request ride/i })).toBeEnabled()
    expect(screen.queryByTestId("card-setup-form")).toBeNull()
  })

  it("explains the post-ride card entry flow when the guide is opened", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    expect(
      screen.queryByText(/enter your card in Stripe's secure form/i)
    ).not.toBeVisible()

    await user.click(
      screen.getByRole("button", { name: /how card payment works/i })
    )

    expect(
      screen.getByText(
        "Choose Card, request your ride, then enter your card in Stripe's secure form on the home page after the ride is completed."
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
})
