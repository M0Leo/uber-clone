interface MarkerLike {
  setLngLat(lngLat: [number, number]): unknown
  getLngLat?: () => { lng: number; lat: number }
}

interface AnimationOptions {
  durationMs?: number
  now?: () => number
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (handle: number) => void
}

export function animateMarkerTo(
  marker: MarkerLike,
  target: [number, number],
  options: AnimationOptions = {}
): () => void {
  const {
    durationMs = 400,
    now = () => performance.now(),
    requestFrame = (callback) => requestAnimationFrame(callback),
    cancelFrame = (handle) => cancelAnimationFrame(handle),
  } = options
  const from = marker.getLngLat?.()

  if (!from) {
    marker.setLngLat(target)
    return () => {}
  }

  const start = [from.lng, from.lat] as const
  const startAt = now()
  let stopped = false
  let frame: number | undefined

  const step = (time: number) => {
    if (stopped) return

    const progress = Math.min(1, (time - startAt) / durationMs)
    const lng = start[0] + (target[0] - start[0]) * progress
    const lat = start[1] + (target[1] - start[1]) * progress
    marker.setLngLat([lng, lat])

    if (progress < 1) {
      frame = requestFrame(step)
    }
  }

  frame = requestFrame(step)

  return () => {
    stopped = true
    if (frame !== undefined) {
      cancelFrame(frame)
    }
  }
}
