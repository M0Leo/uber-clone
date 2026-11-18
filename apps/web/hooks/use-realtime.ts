"use client"

import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { REALTIME_EVENTS } from "@repo/shared"

import { useRealtime } from "@/components/app/realtime-provider"
import { driverKeys } from "@/hooks/use-driver-profile"
import { paymentKeys } from "@/lib/payment-types"
import { rideKeys } from "@/hooks/use-rides"

export { useRealtime } from "@/components/app/realtime-provider"

export function useRealtimeEvent(
  event: string,
  handler: (payload: unknown) => void,
) {
  const { socket } = useRealtime()
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!socket) {
      return
    }

    const wrapper = (payload: unknown) => {
      handlerRef.current(payload)
    }

    socket.on(event, wrapper)

    return () => {
      socket.off(event, wrapper)
    }
  }, [socket, event])
}

export function useRideRealtimeSync() {
  const queryClient = useQueryClient()

  useRealtimeEvent(REALTIME_EVENTS.rideUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    void queryClient.invalidateQueries({ queryKey: driverKeys.all })
  })

  useRealtimeEvent(REALTIME_EVENTS.rideSearching, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
  })

  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    void queryClient.invalidateQueries({ queryKey: driverKeys.all })
  })
}
