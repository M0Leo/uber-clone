import { apiRequest } from "./api-client"
import type {
  ActiveRideResponse,
  CreateRideInput,
  EstimateRideInput,
  FareEstimate,
  Ride,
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
}
