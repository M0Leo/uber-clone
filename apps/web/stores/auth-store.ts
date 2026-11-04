import { create } from "zustand"
import type { AuthResponse, AuthUser } from "@/lib/auth-types"

export type AuthStatus = "loading" | "authenticated" | "unauthenticated"

export interface AuthState {
  accessToken: string | null
  user: AuthUser | null
  status: AuthStatus
  setSession: (session: AuthResponse) => void
  setUser: (user: AuthUser) => void
  clearSession: () => void
}

type AuthSnapshot = Pick<AuthState, "accessToken" | "user" | "status">

export const initialAuthState: AuthSnapshot = {
  accessToken: null,
  user: null,
  status: "loading",
}

export const useAuthStore = create<AuthState>((set) => ({
  ...initialAuthState,

  setSession: (session) =>
    set({
      accessToken: session.accessToken,
      user: session.user,
      status: "authenticated",
    }),

  setUser: (user) => set({ user }),

  clearSession: () =>
    set({
      accessToken: null,
      user: null,
      status: "unauthenticated",
    }),
}))
