import { beforeEach, describe, expect, it } from "vitest"
import type { AuthResponse } from "@/lib/auth-types"
import { initialAuthState, useAuthStore } from "./auth-store"

const session: AuthResponse = {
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

describe("useAuthStore", () => {
  beforeEach(() => {
    useAuthStore.setState(initialAuthState)
  })

  it("starts in a loading state with no session", () => {
    expect(useAuthStore.getState().status).toBe("loading")
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it("stores the access token and user when a session starts", () => {
    useAuthStore.getState().setSession(session)

    expect(useAuthStore.getState()).toMatchObject({
      status: "authenticated",
      accessToken: "access-token",
      user: session.user,
    })
  })

  it("clears the session without disturbing unrelated state", () => {
    useAuthStore.getState().setSession(session)
    useAuthStore.getState().setUser({ ...session.user, fullName: "Mona H." })

    useAuthStore.getState().clearSession()

    expect(useAuthStore.getState()).toMatchObject({
      status: "unauthenticated",
      accessToken: null,
      user: null,
    })
  })
})
