export const REALTIME_NAMESPACE = "/realtime";

export const REALTIME_ROOMS = {
  driverLocations: "drivers:locations",
} as const;

export const REALTIME_EVENTS = {
  rideOffer: "ride:offer",
  offerClosed: "offer:closed",
  rideSearching: "ride:searching",
  rideUpdated: "ride:updated",
  driverLocationUpdated: "driver:location:updated",
  paymentUpdated: "payment:updated",
} as const;

export interface RealtimePlace {
  latitude: number;
  longitude: number;
  address: string;
}

export interface RideOfferPayload {
  rideId: string;
  fare: string;
  pickup: RealtimePlace;
  dropoff: RealtimePlace;
  estimatedDistance: string;
  estimatedDuration: number;
  distanceToPickupKm: number;
  requestedAt: string;
  shownAt: string;
  expiresAt: string;
}

export type OfferClosedReason =
  | "REJECTED"
  | "EXPIRED"
  | "FARE_CHANGED"
  | "RIDE_CANCELLED"
  | "DRIVER_OFFLINE";

export interface RideOfferClosedPayload {
  rideId: string;
  reason: OfferClosedReason;
}

export interface RideSearchingPayload {
  rideId: string;
}

export interface RideUpdatedPayload {
  rideId: string;
  status: "REQUESTED" | "ACCEPTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
}

export interface DriverLocationUpdatedPayload {
  driverId: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
  available: boolean;
}

export interface PaymentUpdatedPayload {
  paymentId: string;
  rideId: string;
  status:
    | "PENDING"
    | "PROCESSING"
    | "SUCCEEDED"
    | "FAILED"
    | "CANCELLED"
    | "REFUNDED"
    | "PARTIALLY_REFUNDED";
}
