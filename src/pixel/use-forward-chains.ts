import { useEffect, useState } from 'react'
import type { PixelForwardChain } from './pixel-forward-canvas'

// 主控明确下发空数组表示没有公开链。仅在实时消息没有 forward 字段时轮询。
export function usePixelForwardChains(live?: PixelForwardChain[]) {
  const [fallback, setFallback] = useState<PixelForwardChain[]>([])
  const hasLive = live !== undefined

  useEffect(() => {
    if (hasLive) {
      // 服务端已接管列表，之后即使切回轮询也不能闪回旧的公开链。
      setFallback((previous) => (previous.length ? [] : previous))
      return
    }
    const controller = new AbortController()
    let timer: number | undefined

    async function refresh() {
      try {
        const response = await fetch('/api/forward', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) return
        const result: { enabled?: boolean; chains?: PixelForwardChain[] } =
          await response.json()
        if (!controller.signal.aborted) {
          setFallback(result.enabled === false ? [] : (result.chains ?? []))
        }
      } catch {
        // 临时网络错误时保留上次数据，下一轮重试。
      } finally {
        if (!controller.signal.aborted) {
          timer = window.setTimeout(refresh, 15_000)
        }
      }
    }

    void refresh()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [hasLive])

  return hasLive ? (live ?? []) : fallback
}
