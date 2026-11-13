import { describe, expect, it } from "vitest"
import type { DriverProfile, DriverVehicle } from "./driver-types"
import { deriveDriverAvailability } from "./driver-state"

const now = "2026-11-05T10:00:00.000Z"

function approvedVehicle(
  overrides: Partial<DriverVehicle> = {},
): DriverVehicle {
  return {
    id: "vehicle-1",
    driverId: "driver-1",
    make: "Toyota",
    model: "Corolla",
    color: "White",
    plateNumber: "ABC-123",
    approvalStatus: "APPROVED",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function driverProfile(
  overrides: Partial<DriverProfile> = {},
): DriverProfile {
  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "LIC-123",
    status: "OFFLINE",
    isOnline: false,
    isAvailable: false,
    rating: "4.80",
    totalRides: 10,
    currentLocation: null,
    vehicle: null,
    user: {
      id: "user-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "DRIVER",
      createdAt: now,
      updatedAt: now,
    },
    ...overrides,
  }
}

describe("deriveDriverAvailability", () => {
  it("reports an active ride before any availability problem", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({ vehicle: null, isOnline: true, status: "BUSY" }),
        hasActiveRide: true,
        coordinates: null,
        locationStatus: "denied",
      }),
    ).toBe("on-ride")
  })

  it("reports the missing vehicle before location", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({ vehicle: null, isOnline: false }),
        hasActiveRide: false,
        coordinates: { latitude: 30, longitude: 31 },
        locationStatus: "ready",
      }),
    ).toBe("vehicle-missing")
  })

  it("reports a pending vehicle", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({
          vehicle: approvedVehicle({ approvalStatus: "PENDING" }),
        }),
        hasActiveRide: false,
        coordinates: { latitude: 30, longitude: 31 },
        locationStatus: "ready",
      }),
    ).toBe("vehicle-pending")
  })

  it("reports a rejected vehicle", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({
          vehicle: approvedVehicle({ approvalStatus: "REJECTED" }),
        }),
        hasActiveRide: false,
        coordinates: { latitude: 30, longitude: 31 },
        locationStatus: "ready",
      }),
    ).toBe("vehicle-rejected")
  })

  it("reports a denied location", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({
          vehicle: approvedVehicle(),
          isOnline: false,
        }),
        hasActiveRide: false,
        coordinates: null,
        locationStatus: "denied",
      }),
    ).toBe("location-denied")
  })

  it("reports a missing location", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({ vehicle: approvedVehicle() }),
        hasActiveRide: false,
        coordinates: null,
        locationStatus: "idle",
      }),
    ).toBe("location-missing")
  })

  it("reports online when approved and located", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({
          vehicle: approvedVehicle(),
          isOnline: true,
          isAvailable: true,
          status: "IDLE",
        }),
        hasActiveRide: false,
        coordinates: { latitude: 30, longitude: 31 },
        locationStatus: "ready",
      }),
    ).toBe("online")
  })

  it("reports offline when approved and located but off duty", () => {
    expect(
      deriveDriverAvailability({
        profile: driverProfile({
          vehicle: approvedVehicle(),
          isOnline: false,
        }),
        hasActiveRide: false,
        coordinates: { latitude: 30, longitude: 31 },
        locationStatus: "ready",
      }),
    ).toBe("offline")
  })
})
