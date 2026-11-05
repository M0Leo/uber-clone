import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { UserRole } from "@/lib/auth-types"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import { GuestOnly } from "./auth-guard"
import { RoleGuard } from "./role-guard"

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
    refresh: vi.fn(),
  }),
}))

function authenticate(role: UserRole) {
  useAuthStore.setState({
    accessToken: "access-token",
    user: {
      id: "user-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role,
      createdAt: "2026-10-31T10:15:00.000Z",
      updatedAt: "2026-10-31T10:15:00.000Z",
    },
    status: "authenticated",
  })
}

beforeEach(() => {
  useAuthStore.setState(initialAuthState)
  replaceMock.mockReset()
})

describe("RoleGuard", () => {
  it("renders children for an authenticated matching role", () => {
    authenticate("RIDER")

    render(
      <RoleGuard role="RIDER" redirectTo="/driver">
        <div>Rider home</div>
      </RoleGuard>,
    )

    expect(screen.getByText("Rider home")).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it("redirects an authenticated user with another role", async () => {
    authenticate("RIDER")

    render(
      <RoleGuard role="DRIVER" redirectTo="/">
        <div>Driver home</div>
      </RoleGuard>,
    )

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"))
    expect(screen.queryByText("Driver home")).not.toBeInTheDocument()
  })

  it("shows the session loading state and does not redirect while loading", () => {
    useAuthStore.setState(initialAuthState)

    render(
      <RoleGuard role="RIDER" redirectTo="/driver">
        <div>Rider home</div>
      </RoleGuard>,
    )

    expect(screen.getByText(/checking your session/i)).toBeVisible()
    expect(replaceMock).not.toHaveBeenCalled()
  })
})

describe("GuestOnly", () => {
  it("sends an authenticated driver to the driver home", async () => {
    authenticate("DRIVER")

    render(
      <GuestOnly>
        <div>Sign in</div>
      </GuestOnly>,
    )

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/driver"))
    expect(screen.queryByText("Sign in")).not.toBeInTheDocument()
  })

  it("sends an authenticated rider to the rider home", async () => {
    authenticate("RIDER")

    render(
      <GuestOnly>
        <div>Sign in</div>
      </GuestOnly>,
    )

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"))
    expect(screen.queryByText("Sign in")).not.toBeInTheDocument()
  })
})
