import { beforeEach, describe, expect, it, vi } from "vitest"
import { apiRequest } from "./api-client"
import { driversApi } from "./drivers-api"

vi.mock("./api-client", () => ({
  apiRequest: vi.fn(),
}))

const requestMock = vi.mocked(apiRequest)

beforeEach(() => {
  requestMock.mockReset()
  requestMock.mockResolvedValue({})
})

describe("driversApi", () => {
  it("loads the driver's own profile", async () => {
    await driversApi.profile("token")

    expect(requestMock).toHaveBeenCalledWith("/drivers/me", { token: "token" })
  })

  it("creates and updates the driver profile", async () => {
    await driversApi.createProfile({ licenseNumber: "LIC-123" }, "token")
    await driversApi.updateProfile({ licenseNumber: "LIC-456" }, "token")

    expect(requestMock).toHaveBeenNthCalledWith(1, "/drivers", {
      method: "POST",
      body: { licenseNumber: "LIC-123" },
      token: "token",
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, "/drivers/me", {
      method: "PATCH",
      body: { licenseNumber: "LIC-456" },
      token: "token",
    })
  })

  it("updates availability and location", async () => {
    await driversApi.updateStatus({ isOnline: true }, "token")
    await driversApi.updateLocation({ latitude: 30, longitude: 31 }, "token")

    expect(requestMock).toHaveBeenNthCalledWith(1, "/drivers/me/status", {
      method: "PATCH",
      body: { isOnline: true },
      token: "token",
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, "/drivers/me/location", {
      method: "PUT",
      body: { latitude: 30, longitude: 31 },
      token: "token",
    })
  })

  it("loads nearby ride requests with encoded query parameters", async () => {
    await driversApi.rideRequests(
      { latitude: 30, longitude: 31, radiusKm: 5, limit: 20 },
      "token"
    )

    expect(requestMock).toHaveBeenCalledWith(
      "/drivers/me/ride-requests?latitude=30&longitude=31&radiusKm=5&limit=20",
      { token: "token" }
    )
  })

  it("loads driver ride history with encoded query parameters", async () => {
    await driversApi.rides(
      {
        page: 2,
        limit: 10,
        status: "COMPLETED",
        from: "2026-11-01T00:00:00.000Z",
      },
      "token"
    )

    expect(requestMock).toHaveBeenCalledWith(
      "/drivers/me/rides?page=2&limit=10&status=COMPLETED&from=2026-11-01T00%3A00%3A00.000Z",
      { token: "token" }
    )
  })

  it("loads the earnings summary with the selected granularity", async () => {
    await driversApi.earnings({ granularity: "week" }, "token")

    expect(requestMock).toHaveBeenCalledWith(
      "/drivers/me/earnings?granularity=week",
      { token: "token" }
    )
  })

  it("loads the driver's current dispatch offer", async () => {
    const response = {
      offer: {
        rideId: "ride-1",
        fare: "96.00",
        pickup: { latitude: 30.05, longitude: 31.23, address: "Tahrir Square" },
        dropoff: { latitude: 30.09, longitude: 31.33, address: "City Stars" },
        estimatedDistance: "8.40",
        estimatedDuration: 22,
        distanceToPickupKm: 1.2,
        requestedAt: "2026-11-12T10:00:00.000Z",
        shownAt: "2026-11-12T10:00:01.000Z",
        expiresAt: "2026-11-12T10:00:31.000Z",
      },
    }
    requestMock.mockResolvedValueOnce(response)

    const result = await driversApi.currentOffer("token")

    expect(requestMock).toHaveBeenCalledWith("/drivers/me/offer", {
      token: "token",
    })
    expect(result).toEqual(response)
  })

  it("sends the driver heartbeat", async () => {
    requestMock.mockResolvedValueOnce({ status: "ok" })

    const result = await driversApi.heartbeat("token")

    expect(requestMock).toHaveBeenCalledWith("/drivers/me/heartbeat", {
      method: "POST",
      token: "token",
    })
    expect(result).toEqual({ status: "ok" })
  })

  it("creates and updates the driver vehicle", async () => {
    const vehicle = {
      make: "Toyota",
      model: "Corolla",
      color: "White",
      plateNumber: "ABC-123",
    }

    await driversApi.createVehicle(vehicle, "token")
    await driversApi.updateVehicle(vehicle, "token")

    expect(requestMock).toHaveBeenNthCalledWith(1, "/drivers/me/vehicle", {
      method: "POST",
      body: vehicle,
      token: "token",
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, "/drivers/me/vehicle", {
      method: "PATCH",
      body: vehicle,
      token: "token",
    })
  })
})
