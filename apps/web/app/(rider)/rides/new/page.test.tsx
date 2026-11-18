import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createRide: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}))

vi.mock("@/components/app/place-search", () => ({
  PlaceSearch: () => null,
}))

vi.mock("@/components/app/ride-map", () => ({
  RideMap: () => null,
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
    data: undefined,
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

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
})

describe("new ride payment method", () => {
  it("allows selecting Card and explains when card details are entered", async () => {
    const user = userEvent.setup()
    render(<NewRidePage />)

    const card = screen.getByRole("radio", { name: /Card/ })
    expect(card).toBeEnabled()
    expect(
      screen.getByText("Card details are entered securely after the ride")
    ).toBeVisible()

    await user.click(card)

    expect(card).toBeChecked()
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
