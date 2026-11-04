export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors: Record<string, string>

  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
  body?: unknown
  token?: string | null
  signal?: AbortSignal
  headers?: Record<string, string>
}

interface ErrorPayload {
  message?: string | string[]
  errors?: Array<{ path?: string; message?: string }>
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

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  })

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
    )
  }

  return payload as T
}
