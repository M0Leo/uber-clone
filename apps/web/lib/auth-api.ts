import { apiRequest } from "./api-client"
import type {
  AuthResponse,
  AuthUser,
  LoginInput,
  RegisterInput,
} from "./auth-types"

export const authApi = {
  login(input: LoginInput) {
    return apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: input,
    })
  },

  register(input: RegisterInput) {
    return apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: input,
    })
  },

  refresh() {
    return apiRequest<AuthResponse>("/auth/refresh", {
      method: "POST",
      body: {},
      skipAuthRefresh: true,
    })
  },

  logout() {
    return apiRequest<{ message: string }>("/auth/logout", {
      method: "POST",
      body: {},
    })
  },

  me(token: string) {
    return apiRequest<AuthUser>("/auth/me", { token })
  },
}
