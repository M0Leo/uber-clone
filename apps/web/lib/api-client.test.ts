import { beforeEach, describe, expect, it, vi } from "vitest"
import { API_BASE_URL, ApiError, apiRequest } from "./api-client"

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  })
}

describe("apiRequest", () => {
  it("sends JSON requests with credentials to the API", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }))

    const result = await apiRequest<{ ok: boolean }>("/auth/login", {
      method: "POST",
      body: { email: "mona@example.com" },
    })

    expect(result).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/login`,
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ email: "mona@example.com" }),
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    )
  })

  it("adds a bearer token when supplied", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: "user-1" }))

    await apiRequest("/auth/me", { token: "access-token" })

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/me`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
        }),
      }),
    )
  })

  it("throws an ApiError with the server message and field errors", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 400,
          error: "Bad Request",
          message: "Validation failed",
          errors: [{ path: "email", message: "Enter a valid email address" }],
        },
        { status: 400 },
      ),
    )

    const request = apiRequest("/auth/register", { method: "POST", body: {} })

    await expect(request).rejects.toBeInstanceOf(ApiError)
    await expect(request).rejects.toMatchObject({
      status: 400,
      message: "Validation failed",
      fieldErrors: { email: "Enter a valid email address" },
    })
  })

  it("exposes the API domain error code", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          statusCode: 404,
          message: "Driver profile not found",
          code: "DRIVER_PROFILE_NOT_FOUND",
        },
        { status: 404 },
      ),
    )

    await expect(apiRequest("/drivers/me")).rejects.toMatchObject({
      status: 404,
      code: "DRIVER_PROFILE_NOT_FOUND",
    })
  })

  it("falls back to a useful message when the API returns no body", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))

    await expect(apiRequest("/auth/me")).rejects.toMatchObject({
      status: 500,
      message: "Something went wrong. Please try again.",
    })
  })
})
