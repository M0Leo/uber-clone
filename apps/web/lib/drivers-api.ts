import { apiRequest } from "./api-client"
import type {
  CreateDriverProfileInput,
  DriverLocation,
  DriverProfile,
  DriverOfferResponse,
  DriverRidesQuery,
  DriverVehicle,
  EarningsQuery,
  EarningsSummary,
  Paginated,
  RideRequestSummary,
  RideRequestsQuery,
  UpdateDriverLocationInput,
  UpdateDriverProfileInput,
  UpdateDriverStatusInput,
  VehicleInput,
} from "./driver-types"
import type { Ride } from "./ride-types"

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

function driverRidesQuery(query: DriverRidesQuery): string {
  const params = new URLSearchParams()

  if (query.page !== undefined) {
    params.set("page", String(query.page))
  }

  if (query.limit !== undefined) {
    params.set("limit", String(query.limit))
  }

  if (query.status !== undefined) {
    params.set("status", query.status)
  }

  if (query.from !== undefined) {
    params.set("from", query.from)
  }

  if (query.to !== undefined) {
    params.set("to", query.to)
  }

  if (query.sort !== undefined) {
    params.set("sort", query.sort)
  }

  const search = params.toString()
  return search ? `?${search}` : ""
}

function earningsQuery(query: EarningsQuery): string {
  const params = new URLSearchParams()

  if (query.granularity !== undefined) {
    params.set("granularity", query.granularity)
  }

  if (query.status !== undefined) {
    params.set("status", query.status)
  }

  if (query.from !== undefined) {
    params.set("from", query.from)
  }

  if (query.to !== undefined) {
    params.set("to", query.to)
  }

  const search = params.toString()
  return search ? `?${search}` : ""
}

export const driversApi = {
  profile(token: string) {
    return apiRequest<DriverProfile>("/drivers/me", { token })
  },

  currentOffer(token: string) {
    return apiRequest<DriverOfferResponse>("/drivers/me/offer", { token })
  },

  heartbeat(token: string) {
    return apiRequest<{ status: string }>("/drivers/me/heartbeat", {
      method: "POST",
      token,
    })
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
      { token }
    )
  },

  rides(query: DriverRidesQuery, token: string) {
    return apiRequest<Paginated<Ride>>(
      `/drivers/me/rides${driverRidesQuery(query)}`,
      { token }
    )
  },

  earnings(query: EarningsQuery, token: string) {
    return apiRequest<EarningsSummary>(
      `/drivers/me/earnings${earningsQuery(query)}`,
      { token }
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
