import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useCreateSetupIntent } from "@/hooks/use-payments"
import { CardSetupForm } from "./card-setup-form"

const mocks = vi.hoisted(() => ({
  confirmSetup: vi.fn(),
  createSetupIntent: vi.fn(),
  verifySetupIntent: vi.fn(),
  elementOptions: vi.fn(),
  loadStripe: vi.fn(),
}))

vi.mock("@/hooks/use-payments", () => ({
  useCreateSetupIntent: () => ({
    mutateAsync: mocks.createSetupIntent,
    isPending: false,
  }),
  useVerifySetupIntent: () => ({
    mutateAsync: mocks.verifySetupIntent,
    isPending: false,
  }),
}))

vi.mock("@stripe/stripe-js", () => ({
  loadStripe: (publishableKey: string) => {
    mocks.loadStripe(publishableKey)
    return Promise.resolve({ id: "stripe" })
  },
}))

vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({
    children,
    options,
  }: {
    children: React.ReactNode
    options: { clientSecret: string }
  }) => {
    mocks.elementOptions(options)
    return <div data-testid="elements">{children}</div>
  },
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => ({ confirmSetup: mocks.confirmSetup }),
  useElements: () => ({}),
}))

describe("CardSetupForm", () => {
  const onSaved = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createSetupIntent.mockResolvedValue({
      clientSecret: "seti_secret_1",
      publishableKey: "pk_test_123",
    })
    mocks.confirmSetup.mockResolvedValue({
      setupIntent: { id: "seti_1", status: "succeeded" },
    })
    mocks.verifySetupIntent.mockResolvedValue({
      card: { brand: "visa", last4: "4242" },
    })
  })

  it("loads a Stripe setup intent and renders only the Stripe-hosted element", async () => {
    render(<CardSetupForm onSaved={onSaved} />)

    await waitFor(() => {
      expect(mocks.createSetupIntent).toHaveBeenCalled()
    })
    expect(mocks.loadStripe).toHaveBeenCalledWith("pk_test_123")
    await waitFor(() => {
      expect(mocks.elementOptions).toHaveBeenCalledWith({
        clientSecret: "seti_secret_1",
      })
    })
    expect(screen.getByTestId("payment-element")).toBeTruthy()
    expect(screen.queryByPlaceholderText("4242 4242 4242 4242")).toBeNull()
  })

  it("saves the card through Stripe and reports success", async () => {
    const user = userEvent.setup()
    render(<CardSetupForm onSaved={onSaved} />)

    await screen.findByTestId("payment-element")
    await user.click(screen.getByRole("button", { name: /save card/i }))

    await waitFor(() => {
      expect(mocks.confirmSetup).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect: "if_required",
          confirmParams: expect.objectContaining({
            return_url: window.location.href,
          }),
        })
      )
    })
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled()
    })
  })

  it("shows an error from Stripe without reporting success", async () => {
    const user = userEvent.setup()
    mocks.confirmSetup.mockResolvedValue({
      error: { message: "Your card was declined." },
    })
    render(<CardSetupForm onSaved={onSaved} />)

    await screen.findByTestId("payment-element")
    await user.click(screen.getByRole("button", { name: /save card/i }))

    expect(await screen.findByText("Your card was declined.")).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("verifies the SetupIntent with the API before reporting success", async () => {
    const user = userEvent.setup()
    let resolveVerification: (value: unknown) => void = () => {}
    mocks.verifySetupIntent.mockImplementation(
      () => new Promise((resolve) => { resolveVerification = resolve })
    )
    render(<CardSetupForm onSaved={onSaved} />)

    await screen.findByTestId("payment-element")
    await user.click(screen.getByRole("button", { name: /save card/i }))

    await waitFor(() => {
      expect(mocks.verifySetupIntent).toHaveBeenCalledWith("seti_1")
    })
    expect(onSaved).not.toHaveBeenCalled()

    resolveVerification({ card: { brand: "visa", last4: "4242" } })

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled()
    })
  })
})
