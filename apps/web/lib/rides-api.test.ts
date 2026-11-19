import { beforeEach, describe, expect, it, vi } from "vitest"
import { apiRequest } from "./api-client"
import { ridesApi } from "./rides-api"

vi.mock("./api-client", () => ({
  apiRequest: vi.fn(),
}))

const requestMock = vi.mocked(apiRequest)

beforeEach(() => {
  requestMock.mockReset()
  requestMock.mockResolvedValue({})
})

describe("ridesApi rider history", () => {
  it("loads ride history with encoded query parameters", async () => {
    await ridesApi.history({ page: 2, limit: 10, status: "COMPLETED" }, "token")

    expect(requestMock).toHaveBeenCalledWith(
      "/rides?page=2&limit=10&status=COMPLETED",
      { token: "token" }
    )
  })
})

describe("ridesApi driver actions", () => {
  it("declines a ride offer", async () => {
    await ridesApi.declineOffer("ride-1", "REJECTED", "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/decline", {
      method: "POST",
      body: { reason: "REJECTED" },
      token: "token",
    })
  })

  it("no longer exposes openOffer", () => {
    expect("openOffer" in ridesApi).toBe(false)
  })

  it("retries dispatch for a ride", async () => {
    const response = { ride: null }
    requestMock.mockResolvedValueOnce(response)

    const result = await ridesApi.retryDispatch("ride-1", "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/retry-dispatch", {
      method: "POST",
      token: "token",
    })
    expect(result).toEqual(response)
  })

  it("accepts a ride with the reviewed fare", async () => {
    await ridesApi.accept("ride-1", { expectedFare: 96 }, "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/accept", {
      method: "POST",
      body: { expectedFare: 96 },
      token: "token",
    })
  })

  it("marks arrival and starts the ride", async () => {
    await ridesApi.arrive("ride-1", "token")
    await ridesApi.start("ride-1", "token")

    expect(requestMock).toHaveBeenNthCalledWith(1, "/rides/ride-1/arrive", {
      method: "POST",
      token: "token",
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, "/rides/ride-1/start", {
      method: "POST",
      token: "token",
    })
  })

  it("completes the ride with actuals", async () => {
    await ridesApi.complete(
      "ride-1",
      { actualDistance: "8.40", actualDuration: 22 },
      "token"
    )

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/complete", {
      method: "POST",
      body: { actualDistance: "8.40", actualDuration: 22 },
      token: "token",
    })
  })

  it("loads the assigned driver location", async () => {
    await ridesApi.driverLocation("ride-1", "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/driver-location", {
      token: "token",
    })
  })

  it("loads nearby drivers for a searching ride", async () => {
    await ridesApi.nearbyDrivers("ride-1", "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/nearby-drivers", {
      token: "token",
    })
  })
})

describe("ridesApi rider rating", () => {
  it("posts a star rating to the ride rating endpoint", async () => {
    await ridesApi.rateRide("ride-1", 4, "token")

    expect(requestMock).toHaveBeenCalledWith("/rides/ride-1/rating", {
      method: "POST",
      body: { rating: 4 },
      token: "token",
    })
  })
})
