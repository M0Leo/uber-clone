import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  routerPush: vi.fn(),
  savedCard: vi.fn(),
  pendingPayment: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.routerPush }),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({
      user: {
        id: "rider-1",
        fullName: "Mona Hassan",
        email: "mona@example.com",
        phone: "+20 100 000 0000",
        role: "RIDER",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    }),
}))

vi.mock("@/components/app/logout-button", () => ({
  LogoutButton: () => null,
}))

vi.mock("@/components/app/card-setup-form", () => ({
  CardSetupForm: ({ onSaved }: { onSaved: () => void }) => (
    <button type="button" onClick={onSaved}>Save card</button>
  ),
}))

vi.mock("@/hooks/use-payments", () => ({
  usePendingPayment: () => ({ data: { payment: mocks.pendingPayment() } }),
  useSavedCard: () => ({ data: mocks.savedCard() }),
}))

import ProfilePage from "@/app/(rider)/profile/page"

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState({}, "", "/profile")
  mocks.pendingPayment.mockReturnValue({
    id: "payment-1",
    status: "PENDING",
    method: "STRIPE",
    amount: "120.00",
    currency: "EGP",
  })
  mocks.savedCard.mockReturnValue({ card: { brand: "visa", last4: "4242" } })
})

describe("rider profile payment guidance", () => {
  it("links to the outstanding payment and explains secure card entry", () => {
    render(<ProfilePage />)

    expect(
      screen.getByRole("link", { name: /Complete outstanding payment/ })
    ).toHaveAttribute("href", "/")
    expect(
      screen.getByText("Card details are entered in Stripe's secure form.")
    ).toBeVisible()
  })
})

describe("rider profile saved card", () => {
  it("shows the saved card with a replace action", () => {
    render(<ProfilePage />)

    expect(screen.getByText("Visa •••• 4242")).toBeVisible()
    expect(
      screen.getByRole("button", { name: /replace card/i })
    ).toBeEnabled()
    expect(screen.queryByRole("button", { name: /save card/i })).toBeNull()
  })

  it("shows the Stripe-hosted form when no card is saved", () => {
    mocks.savedCard.mockReturnValue({ card: null })
    render(<ProfilePage />)

    expect(screen.getByRole("button", { name: /save card/i })).toBeVisible()
  })

  it("returns to booking after saving a card from the booking flow", async () => {
    const user = userEvent.setup()
    window.history.replaceState({}, "", "/profile?next=/rides/new")
    mocks.savedCard.mockReturnValue({ card: null })
    render(<ProfilePage />)

    await user.click(screen.getByRole("button", { name: /save card/i }))

    expect(mocks.routerPush).toHaveBeenCalledWith("/rides/new?card=saved")
  })
})
