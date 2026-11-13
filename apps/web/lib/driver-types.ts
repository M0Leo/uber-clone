import type { RideOfferPayload } from "@repo/shared"

export type VehicleApprovalStatus = "PENDING" | "APPROVED" | "REJECTED"

export interface DriverVehicle {
  id: string
  driverId: string
  make: string
  model: string
  color: string
  plateNumber: string
  approvalStatus: VehicleApprovalStatus
  createdAt: string
  updatedAt: string
}

export interface DriverLocation {
  latitude: number
  longitude: number
  updatedAt: string
}

export type DriverStatus = "OFFLINE" | "IDLE" | "BUSY"

export interface DriverProfile {
  id: string
  userId: string
  licenseNumber: string
  status: DriverStatus
  isOnline: boolean
  isAvailable: boolean
  rating: string
  totalRides: number
  currentLocation: DriverLocation | null
  vehicle: DriverVehicle | null
  user: import("./auth-types").AuthUser
}

export interface RideRequestSummary {
  rideId: string
  pickup: import("./ride-types").Place
  dropoff: import("./ride-types").Place
  estimatedDistance: string
  estimatedDuration: number
  estimatedFare: string
  distanceToPickupKm: number
  requestedAt: string
}

export type { PageMeta, Paginated } from "./api-types"

export type EarningsGranularity = "day" | "week" | "month"

export interface DriverRidesQuery {
  page?: number
  limit?: number
  status?: import("./ride-types").RideStatus
  from?: string
  to?: string
  sort?: string
}

export interface EarningsQuery {
  from?: string
  to?: string
  granularity?: EarningsGranularity
  status?: import("./ride-types").PaymentStatus
}

export interface EarningsTotals {
  gross: string
  commission: string
  net: string
  rides: number
}

export interface EarningsPeriod extends EarningsTotals {
  periodStart: string
}

export interface EarningsSummary {
  currency: string
  totals: EarningsTotals
  series: EarningsPeriod[]
}

export interface CreateDriverProfileInput {
  licenseNumber: string
}

export interface UpdateDriverProfileInput {
  licenseNumber: string
}

export interface VehicleInput {
  make: string
  model: string
  color: string
  plateNumber: string
}

export interface RideRequestsQuery {
  latitude: number
  longitude: number
  radiusKm?: number
  limit?: number
}

export interface UpdateDriverStatusInput {
  isOnline?: boolean
  isAvailable?: boolean
  latitude?: number
  longitude?: number
}

export interface DriverOfferResponse {
  offer: RideOfferPayload | null
}

export interface UpdateDriverLocationInput {
  latitude: number
  longitude: number
}
