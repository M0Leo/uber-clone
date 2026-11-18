import { describe, expect, it } from "vitest"

import { arrivalRouteKey, routeGeometryKey, selectMapRoute } from "./map-route"
import type { RouteGeometry } from "./ride-types"

function line(coordinates: [number, number][]): RouteGeometry {
  return { type: "LineString", coordinates }
}

describe("selectMapRoute", () => {
  it("prefers the active ride's persisted route over an estimate", () => {
    const activeRoute = line([
      [31, 30],
      [31.05, 30.02],
      [31.1, 30.1],
    ])
    const estimateRoute = line([
      [31, 30],
      [31.2, 30.2],
    ])

    expect(
      selectMapRoute({
        activeRoute,
        estimateRoute,
        isEstimateFetching: true,
      })
    ).toBe(activeRoute)
  })

  it("uses the estimate route when the active ride has no persisted route", () => {
    const estimateRoute = line([
      [31, 30],
      [31.2, 30.2],
    ])

    expect(
      selectMapRoute({
        activeRoute: null,
        estimateRoute,
        isEstimateFetching: false,
      })
    ).toBe(estimateRoute)
  })

  it("waits for the estimate instead of showing no route while it loads", () => {
    expect(
      selectMapRoute({
        activeRoute: null,
        estimateRoute: null,
        isEstimateFetching: true,
      })
    ).toBeNull()
  })
})

describe("routeGeometryKey", () => {
  it("changes when the middle of the route changes", () => {
    const first = line([
      [31, 30],
      [31.05, 30.02],
      [31.1, 30.1],
    ])
    const second = line([
      [31, 30],
      [31.07, 30.04],
      [31.1, 30.1],
    ])

    expect(routeGeometryKey(first)).not.toBe(routeGeometryKey(second))
  })

  it("returns an empty key when no route is available", () => {
    expect(routeGeometryKey(null)).toBe("")
  })
})

describe("arrivalRouteKey", () => {
  it("changes when the arrival geometry changes", () => {
    const first = line([
      [31.2, 30.0],
      [31.2357, 30.0444],
    ])
    const second = line([
      [31.2, 30.0],
      [31.2457, 30.0544],
      [31.2357, 30.0444],
    ])

    expect(arrivalRouteKey(first)).not.toBe(arrivalRouteKey(second))
  })

  it("returns an empty key without an arrival route", () => {
    expect(arrivalRouteKey(null)).toBe("")
  })
})
