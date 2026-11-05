import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import { LoginForm } from "./login-form"

const { loginMock, pushMock } = vi.hoisted(() => ({
  loginMock: vi.fn(),
  pushMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/lib/auth-api", () => ({
  authApi: {
    login: loginMock,
    register: vi.fn(),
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
    role: "RIDER",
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

describe("LoginForm", () => {
  beforeEach(() => {
    useAuthStore.setState(initialAuthState)
    loginMock.mockReset()
    pushMock.mockReset()
  })

  it("shows a field error and does not call the API for invalid input", async () => {
    const user = userEvent.setup()
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("Email"), "not-an-email")
    await user.type(screen.getByLabelText("Password"), "Ride1234")
    await user.click(screen.getByRole("button", { name: /sign in/i }))

    expect(await screen.findByText("Enter a valid email address")).toBeVisible()
    expect(loginMock).not.toHaveBeenCalled()
  })

  it("signs in, stores the session, and moves to the app", async () => {
    const user = userEvent.setup()
    loginMock.mockResolvedValue(authResponse)
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("Email"), "mona@example.com")
    await user.type(screen.getByLabelText("Password"), "Ride1234")
    await user.click(screen.getByRole("button", { name: /sign in/i }))

    await waitFor(() => {
      expect(loginMock).toHaveBeenCalledWith(
        {
          email: "mona@example.com",
          password: "Ride1234",
        },
        expect.anything(),
      )
    })
    expect(useAuthStore.getState().status).toBe("authenticated")
    expect(pushMock).toHaveBeenCalledWith("/")
  })

  it("sends a driver to the driver home", async () => {
    const user = userEvent.setup()
    loginMock.mockResolvedValue({
      ...authResponse,
      user: { ...authResponse.user, role: "DRIVER" },
    })
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("Email"), "mona@example.com")
    await user.type(screen.getByLabelText("Password"), "Ride1234")
    await user.click(screen.getByRole("button", { name: /sign in/i }))

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/driver"))
  })

  it("shows the server message when sign in fails", async () => {
    const user = userEvent.setup()
    loginMock.mockRejectedValue(new Error("Invalid email or password"))
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("Email"), "mona@example.com")
    await user.type(screen.getByLabelText("Password"), "wrong-password")
    await user.click(screen.getByRole("button", { name: /sign in/i }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password",
    )
  })
})
