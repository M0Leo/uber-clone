export const REALTIME_NAMESPACE = "/realtime";

export const REALTIME_EVENTS = {
  rideOffer: "ride:offer",
  offerClosed: "offer:closed",
  rideNoDrivers: "ride:no-drivers",
  rideSearching: "ride:searching",
  rideUpdated: "ride:updated",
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

export interface RideNoDriversPayload {
  rideId: string;
}

export interface RideSearchingPayload {
  rideId: string;
}

export interface RideUpdatedPayload {
  rideId: string;
  status: "REQUESTED" | "ACCEPTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
}
