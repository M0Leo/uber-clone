import type { Payment, Ride } from "../drivers/drivers.types";

export interface RouteGeometry {
  type: "LineString";
  coordinates: [number, number][];
}

export interface RouteResult {
  distanceKm: number;
  durationMin: number;
  geometry: RouteGeometry;
}

export interface FareEstimate {
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  surgeMultiplier: string;
  currency: string;
  route: RouteGeometry | null;
}

export interface ActiveRideResponse {
  ride: Ride | null;
}

export interface RideOfferWindow {
  rideId: string;
  fare: string;
  shownAt: string;
  expiresAt: string;
}

export interface DriverLocation {
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface DriverLocationResponse {
  location: DriverLocation | null;
}

export interface RideCompletionResponse {
  ride: Ride;
  payment: Payment;
}
