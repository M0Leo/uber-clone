import type { Ride } from "../drivers/drivers.types";

export interface FareEstimate {
  estimatedDistance: string;
  estimatedDuration: number;
  estimatedFare: string;
  surgeMultiplier: string;
  currency: string;
}

export interface ActiveRideResponse {
  ride: Ride | null;
}
