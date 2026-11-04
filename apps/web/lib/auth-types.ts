export type UserRole = "RIDER" | "DRIVER"

export interface AuthUser {
  id: string
  fullName: string
  email: string
  phone: string
  photoUrl: string | null
  role: UserRole
  createdAt: string
  updatedAt: string
}

export interface AuthResponse {
  accessToken: string
  refreshToken: string
  tokenType: "Bearer"
  expiresIn: string
  user: AuthUser
}

export interface LoginInput {
  email: string
  password: string
}

export interface RegisterInput {
  fullName: string
  email: string
  phone: string
  password: string
  role: UserRole
}
