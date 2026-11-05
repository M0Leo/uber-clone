import { useAuthStore } from "@/stores/auth-store"
import type { AuthResponse } from "./auth-types"

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors: Record<string, string>
  readonly code: string | null

  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
    code: string | null = null,
  ) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.fieldErrors = fieldErrors
    this.code = code
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
  body?: unknown
  token?: string | null
  signal?: AbortSignal
  headers?: Record<string, string>
  skipAuthRefresh?: boolean
}

interface ErrorPayload {
  message?: string | string[]
  errors?: Array<{ path?: string; message?: string }>
  code?: string
}

function errorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && "message" in payload) {
    const message = (payload as ErrorPayload).message

    if (Array.isArray(message) && message.length > 0) {
      return message.join(", ")
    }

    if (typeof message === "string" && message.length > 0) {
      return message
    }
  }

  return status >= 500
    ? "Something went wrong. Please try again."
    : "Request failed. Please try again."
}

function fieldErrors(payload: unknown): Record<string, string> {
  if (!payload || typeof payload !== "object" || !("errors" in payload)) {
    return {}
  }

  const errors = (payload as ErrorPayload).errors

  if (!Array.isArray(errors)) {
    return {}
  }

  return errors.reduce<Record<string, string>>((result, issue) => {
    if (typeof issue.path === "string" && issue.message) {
      result[issue.path] ??= issue.message
    }

    return result
  }, {})
}

function errorCode(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("code" in payload)) {
    return null
  }

  const code = (payload as ErrorPayload).code

  return typeof code === "string" && code.length > 0 ? code : null
}

let refreshPromise: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  refreshPromise ??= apiRequest<AuthResponse>("/auth/refresh", {
    method: "POST",
    body: {},
    skipAuthRefresh: true,
  })
    .then((session) => {
      useAuthStore.getState().setSession(session)
      return session.accessToken
    })
    .catch((error: unknown) => {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      ) {
        useAuthStore.getState().clearSession()
      }

      return null
    })
    .finally(() => {
      refreshPromise = null
    })

  return refreshPromise
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { ...options.headers }

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json"
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }

  const body =
    options.body === undefined ? undefined : JSON.stringify(options.body)

  const send = () =>
    fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers,
      body,
      signal: options.signal,
    })

  let response = await send()

  if (
    response.status === 401 &&
    options.token &&
    !options.skipAuthRefresh
  ) {
    const nextToken = await refreshAccessToken()

    if (nextToken) {
      headers.Authorization = `Bearer ${nextToken}`
      response = await send()
    }
  }

  const text = await response.text()
  let payload: unknown = null

  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }

  if (!response.ok) {
    throw new ApiError(
      errorMessage(payload, response.status),
      response.status,
      fieldErrors(payload),
      errorCode(payload),
    )
  }

  return payload as T
}
