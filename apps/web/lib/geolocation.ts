import type { MapCoordinates } from "./map-types"

export type GeolocationFailureReason = "denied" | "unavailable"

const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 5_000,
}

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

function toCoordinates(position: GeolocationPosition): MapCoordinates {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  }
}

function toGeolocationError(error: GeolocationPositionError): GeolocationError {
  return new GeolocationError(
    geolocationErrorMessage(error.code),
    error.code === 1 ? "denied" : "unavailable",
    error.code,
  )
}

function unavailableError(): GeolocationError {
  return new GeolocationError(
    "Location is not available on this device.",
    "unavailable",
  )
}

export function getCurrentPosition(): Promise<MapCoordinates> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.reject(unavailableError())
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toCoordinates(position)),
      (error) => reject(toGeolocationError(error)),
      POSITION_OPTIONS,
    )
  })
}

export function watchPosition(
  onPosition: (coordinates: MapCoordinates) => void,
  onError: (error: GeolocationError) => void,
): () => void {
  if (
    typeof navigator === "undefined" ||
    !navigator.geolocation ||
    typeof navigator.geolocation.watchPosition !== "function"
  ) {
    onError(unavailableError())
    return () => {}
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => onPosition(toCoordinates(position)),
    (error) => onError(toGeolocationError(error)),
    POSITION_OPTIONS,
  )

  return () => navigator.geolocation.clearWatch(watchId)
}
