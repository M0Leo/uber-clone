import type { AuthUser } from "./auth-types"

export type RideStatus =
  "REQUESTED" | "ACCEPTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED"

export type PaymentMethod = "CASH" | "STRIPE"

export type PaymentStatus =
  | "PENDING"
  | "PROCESSING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED"
  | "PARTIALLY_REFUNDED"

export interface Place {
  latitude: number
  longitude: number
  address: string
}

export interface RouteGeometry {
  type: "LineString"
  coordinates: [number, number][]
}

export interface RideDriver {
  id: string
  fullName: string
  photoUrl: string | null
  rating: string
  totalRides: number
  vehicle: {
    make: string
    model: string
    color: string
    plateNumber: string
  } | null
}

export interface RidePayment {
  id: string
  rideId: string
  riderId: string
  driverId: string
  attempt: number
  amount: string
  currency: string
  commission: string
  driverEarnings: string
  method: PaymentMethod
  status: PaymentStatus
  stripePaymentIntentId: string | null
  failureReason: string | null
  processedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Ride {
  id: string
  riderId: string
  driverId: string | null
  status: RideStatus
  pickup: Place
  dropoff: Place
  route: RouteGeometry | null
  estimatedDistance: string
  estimatedDuration: number
  estimatedFare: string
  actualDistance: string | null
  actualDuration: number | null
  finalFare: string | null
  surgeMultiplier: string
  currency: string
  requestedAt: string
  acceptedAt: string | null
  arrivedAt: string | null
  startedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancellationReason: string | null
  cancelledById: string | null
  rating: number | null
  feedback: string | null
  rider: AuthUser
  driver: RideDriver | null
  payment: RidePayment | null
  createdAt: string
  updatedAt: string
}

export interface RideRating {
  id: string
  rideId: string
  riderId: string
  driverId: string
  rating: string
  feedback: string | null
  createdAt: string
}

export interface RateRideInput {
  rating: number
}

export interface RideHistoryQuery {
  page?: number
  limit?: number
  status?: RideStatus
  from?: string
  to?: string
  sort?: string
}

export interface FareEstimate {
  estimatedDistance: string
  estimatedDuration: number
  estimatedFare: string
  surgeMultiplier: string
  currency: string
  route: RouteGeometry | null
}

export interface EstimateRideInput {
  pickup: Place
  dropoff: Place
}

export interface CreateRideInput extends EstimateRideInput {
  paymentMethod: PaymentMethod
  fare?: number
}

export interface UpdateRideFareInput {
  fare: number
}

export type DispatchState = "SEARCHING"

export interface ActiveRideResponse {
  ride: Ride | null
  dispatchState: DispatchState | null
}

export interface CompleteRideInput {
  actualDistance: string
  actualDuration: number
}

export interface RideCompletionResponse {
  ride: Ride
  payment: RidePayment
}

export interface DriverLocationResponse {
  location: import("./driver-types").DriverLocation | null
}

export interface NearbyDriverLocation {
  driverId: string
  latitude: number
  longitude: number
  updatedAt: string
}

export interface NearbyDriversResponse {
  drivers: NearbyDriverLocation[]
}
