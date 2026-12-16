import { useEffect, useState } from 'react'
import type { ProbeMetricPoint } from './pixel-series'
import type { ResourceSeriesInput } from './pixel-series'

type SystemHistory = {
  success: boolean
  series?: ResourceSeriesInput & {
    tcp_connections?: ProbeMetricPoint[]
    udp_connections?: ProbeMetricPoint[]
  }
  bucket_sec?: number
  buckets?: number
  generated_at?: number
}

// 同一时间范围只取一次，切换服务器或范围时不沿用上一次的曲线。
export function usePixelHistory(
  index: number,
  range: string,
  enabled: boolean
) {
  const [result, setResult] = useState<{ url: string; data?: SystemHistory }>()
  const url = `/api/series?server=${index}&metric=system&range=${range}`
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    void fetch(url, { cache: 'no-store', signal })
      .then((response) =>
        response.ok ? (response.json() as Promise<SystemHistory>) : undefined
      )
      .then((data) => {
        if (!signal.aborted)
          setResult({ url, data: data?.success ? data : undefined })
      })
      .catch(() => {
        if (!signal.aborted) setResult({ url })
      })
    return () => controller.abort()
  }, [enabled, url])
  return {
    data: enabled && result?.url === url ? result.data : undefined,
    loading: enabled && result?.url !== url,
  }
}
