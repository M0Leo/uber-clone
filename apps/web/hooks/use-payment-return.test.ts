import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { paymentKeys } from "@/lib/payment-types"

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}))

import { usePaymentReturnNotice } from "./use-payment-return"

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, "", "/")
})

describe("usePaymentReturnNotice", () => {
  it("reports a Stripe return, clears the marker, and refetches payment state", async () => {
    window.history.replaceState(null, "", "/?payment=return&next=book")

    const { result } = renderHook(() => usePaymentReturnNotice())

    await waitFor(() => expect(result.current).toBe(true))
    expect(window.location.pathname).toBe("/")
    expect(window.location.search).toBe("?next=book")
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: paymentKeys.all,
    })
  })

  it("stays inactive when the URL has no payment return marker", () => {
    const { result } = renderHook(() => usePaymentReturnNotice())

    expect(result.current).toBe(false)
    expect(mocks.invalidateQueries).not.toHaveBeenCalled()
  })
})
