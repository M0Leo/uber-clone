import { beforeEach, describe, expect, it, vi } from "vitest"
import { API_BASE_URL } from "./api-client"
import { authApi } from "./auth-api"

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

const authResponse = {
  accessToken: "access-token",
  refreshToken: "refresh-token",
  tokenType: "Bearer",
  expiresIn: "15m",
  user: { id: "user-1", email: "mona@example.com" },
}

describe("authApi", () => {
  it("logs in with an email and password", async () => {
    fetchMock.mockResolvedValue(jsonResponse(authResponse))

    const result = await authApi.login({
      email: "mona@example.com",
      password: "Ride1234",
    })

    expect(result).toEqual(authResponse)
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/login`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          email: "mona@example.com",
          password: "Ride1234",
        }),
      }),
    )
  })

  it("registers with the API's register payload", async () => {
    fetchMock.mockResolvedValue(jsonResponse(authResponse, 201))

    await authApi.register({
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      password: "Ride1234",
      role: "DRIVER",
    })

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/register`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          fullName: "Mona Hassan",
          email: "mona@example.com",
          phone: "+201001234567",
          password: "Ride1234",
          role: "DRIVER",
        }),
      }),
    )
  })

  it("refreshes the session using the httpOnly cookie", async () => {
    fetchMock.mockResolvedValue(jsonResponse(authResponse))

    await authApi.refresh()

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/refresh`,
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: "{}",
      }),
    )
  })

  it("loads the current user with the access token", async () => {
    fetchMock.mockResolvedValue(jsonResponse(authResponse.user))

    await authApi.me("access-token")

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/me`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
        }),
      }),
    )
  })
})
