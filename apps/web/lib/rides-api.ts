import { apiRequest } from "./api-client"
import type { Paginated } from "./api-types"
import type {
  ActiveRideResponse,
  CompleteRideInput,
  CreateRideInput,
  DriverLocationResponse,
  EstimateRideInput,
  FareEstimate,
  NearbyDriversResponse,
  Ride,
  RideCompletionResponse,
  RideHistoryQuery,
  RideRating,
  RouteGeometry,
  UpdateRideFareInput,
} from "./ride-types"

export type MapCoordinates = {
  latitude: number
  longitude: number
}

export type ArrivalRouteResponse = {
  route: RouteGeometry | null
}
function rideHistoryQuery(query: RideHistoryQuery): string {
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

  history(query: RideHistoryQuery, token: string) {
    return apiRequest<Paginated<Ride>>(`/rides${rideHistoryQuery(query)}`, {
      token,
    })
  },

  active(token: string) {
    return apiRequest<ActiveRideResponse>("/rides/active", { token })
  },

  retryDispatch(rideId: string, token: string) {
    return apiRequest<ActiveRideResponse>(`/rides/${rideId}/retry-dispatch`, {
      method: "POST",
      token,
    })
  },

  declineOffer(rideId: string, reason: "REJECTED" | "EXPIRED", token: string) {
    return apiRequest<void>(`/rides/${rideId}/decline`, {
      method: "POST",
      body: { reason },
      token,
    })
  },

  accept(rideId: string, input: { expectedFare: number }, token: string) {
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

  arrivalRoute(
    rideId: string,
    location: MapCoordinates,
    token: string
  ) {
    return apiRequest<ArrivalRouteResponse>(
      `/rides/${rideId}/arrival-route`,
      {
        method: "POST",
        body: location,
        token,
      }
    )
  },

  driverLocation(rideId: string, token: string) {
    return apiRequest<DriverLocationResponse>(
      `/rides/${rideId}/driver-location`,
      { token }
    )
  },

  nearbyDrivers(rideId: string, token: string) {
    return apiRequest<NearbyDriversResponse>(
      `/rides/${rideId}/nearby-drivers`,
      { token }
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

  rateRide(rideId: string, rating: number, token: string) {
    return apiRequest<RideRating>(`/rides/${rideId}/rating`, {
      method: "POST",
      body: { rating },
      token,
    })
  },
}
