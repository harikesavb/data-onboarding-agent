import { useCallback, useEffect, useRef, useState } from 'react'

// Fetch data; optionally keep polling while `poll(data)` returns true.
export function useData<T>(load: () => Promise<T>, deps: unknown[], poll?: (d: T) => boolean, every = 1500) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadRef = useRef(load)
  loadRef.current = load

  const reload = useCallback(async () => {
    try {
      const d = await loadRef.current()
      setData(d)
      setError(null)
      return d
    } catch (e) {
      setError((e as Error).message)
      return null
    }
  }, [])

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    setData(null)
    const tick = async () => {
      const d = await reload()
      if (!stop && poll && d && poll(d)) timer = setTimeout(tick, every)
    }
    tick()
    return () => { stop = true; if (timer) clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return { data, error, reload, setData }
}
