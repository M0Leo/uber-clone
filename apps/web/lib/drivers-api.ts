import { apiRequest } from "./api-client"
import type {
  CreateDriverProfileInput,
  DriverLocation,
  DriverProfile,
  DriverVehicle,
  Paginated,
  RideRequestSummary,
  RideRequestsQuery,
  UpdateDriverLocationInput,
  UpdateDriverProfileInput,
  UpdateDriverStatusInput,
  VehicleInput,
} from "./driver-types"

function rideRequestsQuery(query: RideRequestsQuery): string {
  const params = new URLSearchParams()
  params.set("latitude", String(query.latitude))
  params.set("longitude", String(query.longitude))

  if (query.radiusKm !== undefined) {
    params.set("radiusKm", String(query.radiusKm))
  }

  if (query.limit !== undefined) {
    params.set("limit", String(query.limit))
  }

  return params.toString()
}

export const driversApi = {
  profile(token: string) {
    return apiRequest<DriverProfile>("/drivers/me", { token })
  },

  createProfile(input: CreateDriverProfileInput, token: string) {
    return apiRequest<DriverProfile>("/drivers", {
      method: "POST",
      body: input,
      token,
    })
  },

  updateProfile(input: UpdateDriverProfileInput, token: string) {
    return apiRequest<DriverProfile>("/drivers/me", {
      method: "PATCH",
      body: input,
      token,
    })
  },

  updateStatus(input: UpdateDriverStatusInput, token: string) {
    return apiRequest<DriverProfile>("/drivers/me/status", {
      method: "PATCH",
      body: input,
      token,
    })
  },

  updateLocation(input: UpdateDriverLocationInput, token: string) {
    return apiRequest<DriverLocation>("/drivers/me/location", {
      method: "PUT",
      body: input,
      token,
    })
  },

  rideRequests(query: RideRequestsQuery, token: string) {
    return apiRequest<Paginated<RideRequestSummary>>(
      `/drivers/me/ride-requests?${rideRequestsQuery(query)}`,
      { token },
    )
  },

  createVehicle(input: VehicleInput, token: string) {
    return apiRequest<DriverVehicle>("/drivers/me/vehicle", {
      method: "POST",
      body: input,
      token,
    })
  },

  updateVehicle(input: VehicleInput, token: string) {
    return apiRequest<DriverVehicle>("/drivers/me/vehicle", {
      method: "PATCH",
      body: input,
      token,
    })
  },
}
