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

export interface DriverProfile {
  id: string
  userId: string
  licenseNumber: string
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

export interface Paginated<T> {
  data: T[]
  meta: { page: number; limit: number; total: number; totalPages: number }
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
}

export interface UpdateDriverLocationInput {
  latitude: number
  longitude: number
}
