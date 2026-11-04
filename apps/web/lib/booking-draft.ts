import type { Place } from "./ride-types"

const BOOKING_DRAFT_KEY = "relay:booking"

export interface BookingDraft {
  pickup: Place
  dropoff: Place
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isPlace(value: unknown): value is Place {
  if (!isRecord(value)) {
    return false
  }

  return (
    typeof value.latitude === "number" &&
    Number.isFinite(value.latitude) &&
    typeof value.longitude === "number" &&
    Number.isFinite(value.longitude) &&
    typeof value.address === "string" &&
    value.address.trim().length > 0 &&
    value.address.length <= 500
  )
}

export function readBookingDraft(): BookingDraft | null {
  if (typeof window === "undefined") {
    return null
  }

  try {
    const raw = window.sessionStorage.getItem(BOOKING_DRAFT_KEY)

    if (!raw) {
      return null
    }

    const parsed: unknown = JSON.parse(raw)

    if (
      !isRecord(parsed) ||
      !isPlace(parsed.pickup) ||
      !isPlace(parsed.dropoff)
    ) {
      return null
    }

    return {
      pickup: parsed.pickup,
      dropoff: parsed.dropoff,
    }
  } catch {
    return null
  }
}

export function writeBookingDraft(draft: BookingDraft): void {
  if (typeof window === "undefined") {
    return
  }

  try {
    window.sessionStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // Session storage can be unavailable in private browsing; the flow still works.
  }
}

export function clearBookingDraft(): void {
  if (typeof window === "undefined") {
    return
  }

  try {
    window.sessionStorage.removeItem(BOOKING_DRAFT_KEY)
  } catch {
    // Nothing to recover; the draft is only a convenience.
  }
}
