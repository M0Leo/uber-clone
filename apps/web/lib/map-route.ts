import type { RouteGeometry } from "./ride-types"

interface SelectMapRouteOptions {
  activeRoute?: RouteGeometry | null
  estimateRoute?: RouteGeometry | null
  isEstimateFetching?: boolean
}

export function selectMapRoute({
  activeRoute,
  estimateRoute,
  isEstimateFetching = false,
}: SelectMapRouteOptions): RouteGeometry | null {
  if (activeRoute) {
    return activeRoute
  }

  if (isEstimateFetching) {
    return null
  }

  return estimateRoute ?? null
}

export function routeGeometryKey(route?: RouteGeometry | null): string {
  if (!route) {
    return ""
  }

  return route.coordinates.map((point) => point.join(",")).join(";")
}

export function arrivalRouteKey(route?: RouteGeometry | null): string {
  const key = routeGeometryKey(route)

  return key ? `arrival:${key}` : ""
}
