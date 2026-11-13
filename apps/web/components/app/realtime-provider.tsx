"use client"

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"
import { io, type Socket } from "socket.io-client"
import { REALTIME_NAMESPACE } from "@repo/shared"

import { API_BASE_URL } from "@/lib/api-client"
import { useAuthStore } from "@/stores/auth-store"

interface RealtimeContextValue {
  socket: Socket | null
  connected: boolean
}

const RealtimeContext = createContext<RealtimeContextValue>({
  socket: null,
  connected: false,
})

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const token = useAuthStore((state) => state.accessToken)
  const [socket, setSocket] = useState<Socket | null>(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!token) {
      setSocket(null)
      setConnected(false)
      return
    }

    const next = io(`${API_BASE_URL}${REALTIME_NAMESPACE}`, {
      auth: { token },
      transports: ["websocket"],
      reconnection: true,
    })

    next.on("connect", () => setConnected(true))
    next.on("disconnect", () => setConnected(false))
    next.on("connect_error", () => setConnected(false))
    setSocket(next)

    return () => {
      next.removeAllListeners()
      next.disconnect()
      setSocket(null)
      setConnected(false)
    }
  }, [token])

  return (
    <RealtimeContext.Provider value={{ socket, connected }}>
      {children}
    </RealtimeContext.Provider>
  )
}

export function useRealtime() {
  return useContext(RealtimeContext)
}
