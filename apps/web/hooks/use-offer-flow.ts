"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { REALTIME_EVENTS, type RideOfferPayload } from "@repo/shared"

import { ApiError } from "@/lib/api-client"
import { driversApi } from "@/lib/drivers-api"
import type { Ride } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"
import { rideKeys } from "./use-rides"
import { useRealtimeEvent } from "./use-realtime"

const REFRESH_OFFER_CODES = new Set([
  "RIDE_OFFER_CHANGED",
  "RIDE_OFFER_EXPIRED",
  "RIDE_OFFER_UNAVAILABLE",
  "RIDE_NOT_AVAILABLE",
])

interface UseOfferFlowOptions {
  enabled: boolean
  onAccepted: (ride: Ride) => void
  onOpenChange?: (open: boolean) => void
}

interface UseOfferFlowResult {
  offer: RideOfferPayload | null
  error: string | null
  isAccepting: boolean
  accept: () => void
  reject: () => void
  expire: () => void
  refreshOffer: () => void
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function useOfferFlow({
  enabled,
  onAccepted,
  onOpenChange,
}: UseOfferFlowOptions): UseOfferFlowResult {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()
  const [offer, setOffer] = useState<RideOfferPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isAccepting, setIsAccepting] = useState(false)
  const offerRef = useRef<RideOfferPayload | null>(null)
  const hasOfferRef = useRef(false)
  const appliedPollRef = useRef<unknown>(null)
  const isAcceptingRef = useRef(false)
  const onAcceptedRef = useRef(onAccepted)
  const onOpenChangeRef = useRef(onOpenChange)

  useEffect(() => {
    onAcceptedRef.current = onAccepted
  }, [onAccepted])

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  const handleOpenChange = useCallback((open: boolean) => {
    if (hasOfferRef.current === open) {
      return
    }

    hasOfferRef.current = open
    onOpenChangeRef.current?.(open)
  }, [])

  const applyOffer = useCallback(
    (next: RideOfferPayload | null) => {
      offerRef.current = next
      setOffer(next)
      handleOpenChange(next !== null)
    },
    [handleOpenChange]
  )

  useRealtimeEvent(REALTIME_EVENTS.rideOffer, (payload) => {
    if (!enabled || !payload || typeof payload !== "object") {
      return
    }

    applyOffer(payload as RideOfferPayload)
  })

  useRealtimeEvent(REALTIME_EVENTS.offerClosed, (payload) => {
    if (!payload || typeof payload !== "object") {
      return
    }

    const closed = payload as { rideId?: unknown }
    const current = offerRef.current

    if (current && current.rideId === closed.rideId) {
      applyOffer(null)
    }
  })

  const offerQuery = useQuery({
    queryKey: driverKeys.offer(userId),
    queryFn: () =>
      token
        ? driversApi.currentOffer(token)
        : Promise.resolve({ offer: null }),
    enabled: enabled && Boolean(token) && !offer,
    refetchInterval: 5000,
  })

  useEffect(() => {
    const polled = offerQuery.data?.offer

    if (!enabled || !polled) {
      return
    }

    if (appliedPollRef.current === offerQuery.data) {
      return
    }

    appliedPollRef.current = offerQuery.data
    applyOffer(polled)
  }, [enabled, offerQuery.data, applyOffer])

  const refreshOffer = useCallback(() => {
    setError(null)
    void queryClient.invalidateQueries({ queryKey: driverKeys.offer(userId) })
  }, [queryClient, userId])

  const accept = useCallback(() => {
    const acceptedOffer = offerRef.current

    if (!acceptedOffer || !token || isAcceptingRef.current) {
      return
    }

    isAcceptingRef.current = true
    setIsAccepting(true)
    setError(null)

    void ridesApi
      .accept(
        acceptedOffer.rideId,
        { expectedFare: Number(acceptedOffer.fare) },
        token
      )
      .then((ride) => {
        isAcceptingRef.current = false
        setIsAccepting(false)
        applyOffer(null)
        queryClient.setQueryData(rideKeys.active(userId), {
          ride,
          dispatchState: null,
        })
        void queryClient.invalidateQueries({ queryKey: driverKeys.all })
        void queryClient.invalidateQueries({ queryKey: rideKeys.all })
        onAcceptedRef.current(ride)
      })
      .catch((acceptError) => {
        isAcceptingRef.current = false
        setIsAccepting(false)
        applyOffer(null)
        setError(
          errorMessage(acceptError, "This ride is no longer available.")
        )

        if (
          acceptError instanceof ApiError &&
          acceptError.code &&
          REFRESH_OFFER_CODES.has(acceptError.code)
        ) {
          void queryClient.invalidateQueries({ queryKey: driverKeys.all })
          void queryClient.invalidateQueries({ queryKey: rideKeys.all })
        }
      })
  }, [applyOffer, queryClient, token, userId])

  const closeOffer = useCallback(
    (reason: "REJECTED" | "EXPIRED") => {
      const closingOffer = offerRef.current

      if (!closingOffer || isAcceptingRef.current) {
        return
      }

      offerRef.current = null
      setOffer(null)
      setError(null)
      handleOpenChange(false)

      if (token) {
        void ridesApi
          .declineOffer(closingOffer.rideId, reason, token)
          .catch(() => {
            // The offer is already closed locally; the next poll or push decides.
          })
      }
    },
    [handleOpenChange, token]
  )

  const reject = useCallback(() => {
    closeOffer("REJECTED")
  }, [closeOffer])

  const expire = useCallback(() => {
    closeOffer("EXPIRED")
  }, [closeOffer])

  return {
    offer,
    error,
    isAccepting,
    accept,
    reject,
    expire,
    refreshOffer,
  }
}
