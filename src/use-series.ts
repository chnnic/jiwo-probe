// 主控的历史接口（/api/series）取数。深空星海和子午线两套主题的详情、网络质量页共用。
import { useEffect, useRef, useState } from 'react'
import type { ProbeRange } from './probe-ranges'

export type History<T> = { data?: T; loading: boolean; error: boolean }

/** 切换服务器、时间范围或指标时重新取，上一次没回来的请求直接作废。重新取的时候先留着旧数据，图不闪 */
export function useSeries<T extends { success: boolean }>(index: number, range: ProbeRange, metric: 'ping' | 'system', enabled: boolean): History<T> {
  const [state, setState] = useState<History<T>>({ loading: true, error: false })
  const last = useRef(index)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const sameNode = last.current === index
    last.current = index
    setState((previous) => ({ data: sameNode ? previous.data : undefined, loading: true, error: false }))
    void fetch(`/api/series?server=${index}&range=${range}&${metric === 'system' ? 'metric=system' : 'all=1'}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const payload = await response.json() as T
        if (!payload.success) throw new Error('History unavailable')
        if (!controller.signal.aborted) setState({ data: payload, loading: false, error: false })
      })
      .catch(() => { if (!controller.signal.aborted) setState({ loading: false, error: true }) })
    return () => controller.abort()
  }, [index, range, metric, enabled])
  return state
}
