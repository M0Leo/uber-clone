import type { RideOfferPayload } from "@repo/shared";
import type {
  DriverStatus,
  PaymentMethod,
  PaymentStatus,
  RideStatus,
  UserRole,
  VehicleApprovalStatus,
} from "../generated/prisma/enums";

export interface ApiPublicUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  photoUrl: string | null;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface ApiVehicle {
  id: string;
  driverId: string;
  make: string;
  model: string;
  color: string;
  plateNumber: string;
  approvalStatus: VehicleApprovalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DriverLocation {
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface DriverProfile {
  id: string;
  userId: string;
  licenseNumber: string;
  status: DriverStatus;
  isOnline: boolean;
  isAvailable: boolean;
  rating: string;
  totalRides: number;
  currentLocation: DriverLocation | null;
  vehicle: ApiVehicle | null;
  user: ApiPublicUser;
}

export interface DriverOfferResponse {
  offer: RideOfferPayload | null;
}

export interface DriverPublicProfile {
  id: string;
  fullName: string;
  photoUrl: string | null;
  rating: string;
  totalRides: number;
  vehicle: {
    make: string;
    model: string;
    color: string;
    plateNumber: string;
  } | null;
}

export interface Place {
  latitude: number;
  longitude: number;
  address: string;
}

export interface RouteGeometry {
  type: "LineString";
  coordinates: [number, number][];
}

export interface Payment {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  attempt: number;
  amount: string;
  currency: string;
  commission: string;
  driverEarnings: string;
  method: PaymentMethod;
  status: PaymentStatus;
  stripePaymentIntentId: string | null;
  failureReason: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Ride {
  id: string;
  riderId: string;
  driverId: string | null;
  status: RideStatus;
  pickup: Place;
  dropoff: Place;
  route: RouteGeometry | null;
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  actualDistance: string | null;
  actualDuration: number | null;
  finalFare: string | null;
  surgeMultiplier: string;
  currency: string;
  requestedAt: string;
  acceptedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  cancelledById: string | null;
  rating: number | null;
  feedback: string | null;
  rider: ApiPublicUser;
  driver: DriverPublicProfile | null;
  payment: Payment | null;
  createdAt: string;
  updatedAt: string;
}

export interface Rating {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  rating: string;
  feedback: string | null;
  createdAt: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export interface RideRequestSummary {
  rideId: string;
  pickup: Place;
  dropoff: Place;
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  distanceToPickupKm: number;
  requestedAt: string;
}

export interface EarningsTotals {
  gross: string;
  commission: string;
  net: string;
  rides: number;
}

export interface EarningsPeriod extends EarningsTotals {
  periodStart: string;
}

export interface EarningsSummary {
  currency: string;
  totals: EarningsTotals;
  series: EarningsPeriod[];
}
