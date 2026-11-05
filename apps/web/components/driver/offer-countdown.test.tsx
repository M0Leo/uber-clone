import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { OfferCountdown } from "./offer-countdown"

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-11-05T10:00:00.000Z"))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("OfferCountdown", () => {
  it("counts down from the server deadline", () => {
    const onExpire = vi.fn()

    render(
      <OfferCountdown
        expiresAt="2026-11-05T10:00:05.000Z"
        onExpire={onExpire}
      />
    )

    expect(screen.getByRole("timer")).toHaveTextContent("5")
    expect(screen.getByRole("progressbar")).toBeVisible()
    expect(onExpire).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(5_000))

    expect(screen.getByRole("timer")).toHaveTextContent("0")
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it("expires immediately when the server deadline has passed", () => {
    const onExpire = vi.fn()

    render(
      <OfferCountdown
        expiresAt="2026-11-05T09:59:55.000Z"
        onExpire={onExpire}
      />
    )

    expect(onExpire).toHaveBeenCalledTimes(1)

    act(() => vi.advanceTimersByTime(3_000))

    expect(onExpire).toHaveBeenCalledTimes(1)
  })
})
