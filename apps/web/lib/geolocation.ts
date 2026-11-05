import type { MapCoordinates } from "./map-types"

export type GeolocationFailureReason = "denied" | "unavailable"

export class GeolocationError extends Error {
  readonly reason: GeolocationFailureReason
  readonly code: number

  constructor(
    message: string,
    reason: GeolocationFailureReason,
    code = 0,
  ) {
    super(message)
    this.name = "GeolocationError"
    this.reason = reason
    this.code = code
  }
}

export function geolocationErrorMessage(code: number): string {
  if (code === 1) {
    return "Location permission was denied. Enable it in your browser settings."
  }

  if (code === 2) {
    return "Your location is currently unavailable."
  }

  if (code === 3) {
    return "Getting your location timed out. Please try again."
  }

  return "Unable to get your location."
}

export function getCurrentPosition(): Promise<MapCoordinates> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.reject(
      new GeolocationError(
        "Location is not available on this device.",
        "unavailable",
      ),
    )
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        })
      },
      (error) => {
        reject(
          new GeolocationError(
            geolocationErrorMessage(error.code),
            error.code === 1 ? "denied" : "unavailable",
            error.code,
          ),
        )
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 5_000,
      },
    )
  })
}
