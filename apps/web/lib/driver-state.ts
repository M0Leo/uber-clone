import type { DriverProfile } from "./driver-types"
import type { MapCoordinates } from "./map-types"

export type DriverAvailability =
  | "offline"
  | "online"
  | "on-ride"
  | "vehicle-missing"
  | "vehicle-pending"
  | "vehicle-rejected"
  | "location-missing"
  | "location-denied"

export function deriveDriverAvailability(input: {
  profile: DriverProfile
  hasActiveRide: boolean
  coordinates: MapCoordinates | null
  locationStatus: "idle" | "locating" | "ready" | "denied" | "unavailable"
}): DriverAvailability {
  if (input.hasActiveRide) {
    return "on-ride"
  }

  const vehicle = input.profile.vehicle

  if (!vehicle) {
    return "vehicle-missing"
  }

  if (vehicle.approvalStatus === "PENDING") {
    return "vehicle-pending"
  }

  if (vehicle.approvalStatus === "REJECTED") {
    return "vehicle-rejected"
  }

  if (input.locationStatus === "denied") {
    return "location-denied"
  }

  if (!input.coordinates) {
    return "location-missing"
  }

  return input.profile.isOnline ? "online" : "offline"
}
