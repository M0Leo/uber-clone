"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { ApiError } from "@/lib/api-client"
import type { RideRequestSummary } from "@/lib/driver-types"
import type { Ride, RideOfferWindow } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"
import { rideKeys } from "./use-rides"

const REFRESH_REQUEST_CODES = new Set([
  "RIDE_OFFER_CHANGED",
  "RIDE_OFFER_EXPIRED",
  "RIDE_OFFER_UNAVAILABLE",
  "RIDE_NOT_AVAILABLE",
])

interface UseOfferFlowOptions {
  enabled: boolean
  requests: RideRequestSummary[]
  onAccepted: (ride: Ride) => void
  onOpenChange?: (open: boolean) => void
}

interface UseOfferFlowResult {
  offer: RideOfferWindow | null
  error: string | null
  isOpening: boolean
  isAccepting: boolean
  accept: () => void
  reject: () => void
  expire: () => void
  retry: () => void
}

function offerKey(offer: RideOfferWindow): string {
  return `${offer.rideId}:${offer.fare}`
}

function requestKey(request: RideRequestSummary): string {
  return `${request.rideId}:${request.estimatedFare}`
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function useOfferFlow({
  enabled,
  requests,
  onAccepted,
  onOpenChange,
}: UseOfferFlowOptions): UseOfferFlowResult {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()
  const [offer, setOffer] = useState<RideOfferWindow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingRideId, setPendingRideId] = useState<string | null>(null)
  const [isOpening, setIsOpening] = useState(false)
  const [isAccepting, setIsAccepting] = useState(false)
  const suppressedKeys = useRef(new Set<string>())
  const pendingKey = useRef<string | null>(null)
  const activeRequestKey = useRef<string | null>(null)
  const isOpeningRef = useRef(false)
  const isAcceptingRef = useRef(false)
  const onAcceptedRef = useRef(onAccepted)
  const onOpenChangeRef = useRef(onOpenChange)

  useEffect(() => {
    onAcceptedRef.current = onAccepted
  }, [onAccepted])

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  const openOffer = useCallback(
    (rideId: string) => {
      if (!token || isOpeningRef.current) {
        return
      }

      const attemptedKey = pendingKey.current
      isOpeningRef.current = true
      setPendingRideId(rideId)
      setIsOpening(true)
      setError(null)

      void ridesApi
        .openOffer(rideId, token)
        .then((window) => {
          isOpeningRef.current = false
          setPendingRideId(null)
          pendingKey.current = null
          activeRequestKey.current = attemptedKey
          setIsOpening(false)
          setOffer(window)
          onOpenChangeRef.current?.(true)
        })
        .catch((openError) => {
          isOpeningRef.current = false
          setIsOpening(false)

          if (attemptedKey) {
            suppressedKeys.current.add(attemptedKey)
          }

          setError(
            errorMessage(
              openError,
              "This ride request could not be opened. Try again."
            )
          )
        })
    },
    [token]
  )

  useEffect(() => {
    if (!enabled || offer || isOpeningRef.current || requests.length === 0) {
      return
    }

    const firstRequest = requests[0]
    const nextKey = requestKey(firstRequest)

    if (suppressedKeys.current.has(nextKey)) {
      return
    }

    if (pendingRideId && pendingKey.current === nextKey) {
      return
    }

    pendingKey.current = nextKey
    activeRequestKey.current = nextKey
    openOffer(firstRequest.rideId)
  }, [enabled, offer, pendingRideId, requests, openOffer])

  const rememberResolvedOffer = useCallback((resolved: RideOfferWindow) => {
    suppressedKeys.current.add(offerKey(resolved))

    if (activeRequestKey.current) {
      suppressedKeys.current.add(activeRequestKey.current)
    }

    activeRequestKey.current = null
    pendingKey.current = null
    setPendingRideId(null)
  }, [])

  const accept = useCallback(() => {
    if (!offer || !token || isAcceptingRef.current) {
      return
    }

    const acceptedOffer = offer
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
        rememberResolvedOffer(acceptedOffer)
        queryClient.setQueryData(rideKeys.active(userId), { ride })
        void queryClient.invalidateQueries({ queryKey: driverKeys.all })
        void queryClient.invalidateQueries({ queryKey: rideKeys.all })
        setOffer(null)
        onOpenChangeRef.current?.(false)
        onAcceptedRef.current(ride)
      })
      .catch((acceptError) => {
        isAcceptingRef.current = false
        setIsAccepting(false)
        rememberResolvedOffer(acceptedOffer)
        setOffer(null)
        setError(errorMessage(acceptError, "This ride is no longer available."))
        onOpenChangeRef.current?.(false)

        if (
          acceptError instanceof ApiError &&
          acceptError.code &&
          REFRESH_REQUEST_CODES.has(acceptError.code)
        ) {
          void queryClient.invalidateQueries({ queryKey: driverKeys.all })
        }
      })
  }, [offer, token, rememberResolvedOffer, queryClient, userId])

  const closeOffer = useCallback(
    (reason: "REJECTED" | "EXPIRED") => {
      if (!offer || isAcceptingRef.current) {
        return
      }

      const closingOffer = offer
      rememberResolvedOffer(closingOffer)
      setOffer(null)
      setError(null)
      onOpenChangeRef.current?.(false)

      if (token) {
        void ridesApi
          .declineOffer(closingOffer.rideId, reason, token)
          .catch(() => {
            // The request is already suppressed locally; the next poll decides.
          })
      }
    },
    [offer, rememberResolvedOffer, token]
  )

  const reject = useCallback(() => {
    closeOffer("REJECTED")
  }, [closeOffer])

  const expire = useCallback(() => {
    closeOffer("EXPIRED")
  }, [closeOffer])

  const retry = useCallback(() => {
    if (!pendingRideId || isOpeningRef.current) {
      return
    }

    openOffer(pendingRideId)
  }, [openOffer, pendingRideId])

  return {
    offer,
    error,
    isOpening,
    isAccepting,
    accept,
    reject,
    expire,
    retry,
  }
}
