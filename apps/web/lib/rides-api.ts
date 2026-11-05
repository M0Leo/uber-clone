import { apiRequest } from "./api-client"
import type {
  ActiveRideResponse,
  CompleteRideInput,
  CreateRideInput,
  DriverLocationResponse,
  EstimateRideInput,
  FareEstimate,
  Ride,
  RideCompletionResponse,
  RideOfferWindow,
  UpdateRideFareInput,
} from "./ride-types"

export const ridesApi = {
  estimate(input: EstimateRideInput, token: string) {
    return apiRequest<FareEstimate>("/rides/estimate", {
      method: "POST",
      body: input,
      token,
    })
  },

  create(input: CreateRideInput, token: string) {
    return apiRequest<Ride>("/rides", {
      method: "POST",
      body: input,
      token,
    })
  },

  active(token: string) {
    return apiRequest<ActiveRideResponse>("/rides/active", { token })
  },

  openOffer(rideId: string, token: string) {
    return apiRequest<RideOfferWindow>(`/rides/${rideId}/offer`, {
      method: "POST",
      token,
    })
  },

  declineOffer(
    rideId: string,
    reason: "REJECTED" | "EXPIRED",
    token: string,
  ) {
    return apiRequest<void>(`/rides/${rideId}/decline`, {
      method: "POST",
      body: { reason },
      token,
    })
  },

  accept(
    rideId: string,
    input: { expectedFare?: number },
    token: string,
  ) {
    return apiRequest<Ride>(`/rides/${rideId}/accept`, {
      method: "POST",
      body: input,
      token,
    })
  },

  arrive(rideId: string, token: string) {
    return apiRequest<Ride>(`/rides/${rideId}/arrive`, {
      method: "POST",
      token,
    })
  },

  start(rideId: string, token: string) {
    return apiRequest<Ride>(`/rides/${rideId}/start`, {
      method: "POST",
      token,
    })
  },

  complete(rideId: string, input: CompleteRideInput, token: string) {
    return apiRequest<RideCompletionResponse>(`/rides/${rideId}/complete`, {
      method: "POST",
      body: input,
      token,
    })
  },

  driverLocation(rideId: string, token: string) {
    return apiRequest<DriverLocationResponse>(
      `/rides/${rideId}/driver-location`,
      { token },
    )
  },

  updateFare(rideId: string, input: UpdateRideFareInput, token: string) {
    return apiRequest<Ride>(`/rides/${rideId}/fare`, {
      method: "PATCH",
      body: input,
      token,
    })
  },

  cancel(rideId: string, token: string) {
    return apiRequest<Ride>(`/rides/${rideId}/cancel`, {
      method: "POST",
      token,
    })
  },
}
