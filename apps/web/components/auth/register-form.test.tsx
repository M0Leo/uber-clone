import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import { RegisterForm } from "./register-form"

const { registerMock, pushMock } = vi.hoisted(() => ({
  registerMock: vi.fn(),
  pushMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/lib/auth-api", () => ({
  authApi: {
    login: vi.fn(),
    register: registerMock,
    refresh: vi.fn(),
    logout: vi.fn(),
    me: vi.fn(),
  },
}))

const authResponse = {
  accessToken: "access-token",
  refreshToken: "refresh-token",
  tokenType: "Bearer",
  expiresIn: "15m",
  user: {
    id: "user-1",
    fullName: "Mona Hassan",
    email: "mona@example.com",
    phone: "+201001234567",
    photoUrl: null,
    role: "DRIVER",
    createdAt: "2026-10-31T10:15:00.000Z",
    updatedAt: "2026-10-31T10:15:00.000Z",
  },
}

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("RegisterForm", () => {
  beforeEach(() => {
    useAuthStore.setState(initialAuthState)
    registerMock.mockReset()
    pushMock.mockReset()
  })

  it("registers a driver and stores the new session", async () => {
    const user = userEvent.setup()
    registerMock.mockResolvedValue(authResponse)
    renderWithQuery(<RegisterForm />)

    await user.click(screen.getByRole("radio", { name: /drive/i }))
    await user.type(screen.getByLabelText("Full name"), "Mona Hassan")
    await user.type(screen.getByLabelText("Email"), "mona@example.com")
    await user.type(screen.getByLabelText("Phone number"), "+201001234567")
    await user.type(screen.getByLabelText("Password"), "Ride1234")
    await user.click(screen.getByRole("button", { name: /create account/i }))

    await waitFor(() => {
      expect(registerMock).toHaveBeenCalledWith(
        {
          fullName: "Mona Hassan",
          email: "mona@example.com",
          phone: "+201001234567",
          password: "Ride1234",
          role: "DRIVER",
        },
        expect.anything(),
      )
    })
    expect(useAuthStore.getState().status).toBe("authenticated")
    expect(pushMock).toHaveBeenCalledWith("/driver")
  })

  it("blocks a weak password before calling the API", async () => {
    const user = userEvent.setup()
    renderWithQuery(<RegisterForm />)

    await user.type(screen.getByLabelText("Full name"), "Mona Hassan")
    await user.type(screen.getByLabelText("Email"), "mona@example.com")
    await user.type(screen.getByLabelText("Phone number"), "+201001234567")
    await user.type(screen.getByLabelText("Password"), "onlyletters")
    await user.click(screen.getByRole("button", { name: /create account/i }))

    expect(
      await screen.findByText("Password must contain at least one number"),
    ).toBeVisible()
    expect(registerMock).not.toHaveBeenCalled()
  })
})
