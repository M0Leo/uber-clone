import type { Payment, Ride, RouteGeometry } from "../drivers/drivers.types";

export type { RouteGeometry } from "../drivers/drivers.types";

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

export type DispatchState = "SEARCHING";

export interface ActiveRideResponse {
  ride: Ride | null;
  dispatchState: DispatchState | null;
}

export interface MapCoordinates {
  latitude: number;
  longitude: number;
}

export interface ArrivalRouteResponse {
  route: RouteGeometry | null;
}

export interface DriverLocation {
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface DriverLocationResponse {
  location: DriverLocation | null;
}

export interface NearbyDriverLocation extends DriverLocation {
  driverId: string;
}

export interface NearbyDriversResponse {
  drivers: NearbyDriverLocation[];
}

export interface RideCompletionResponse {
  ride: Ride;
  payment: Payment;
}
