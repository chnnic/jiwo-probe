import { useEffect, useRef, useState } from 'react'
import { createHistoryLoader } from './ping-history'
import type { CardHistory } from './ping-trends'

const subscribe = createHistoryLoader()

/** LazyCard 会预渲染几屏。历史只按图表自身的可见性加载，后台标签页和滚走的卡片不刷新。 */
export function usePingHistory(index: number, name: string) {
  const ref = useRef<HTMLDivElement>(null)
  const [result, setResult] = useState<{ index: number; name: string; history?: CardHistory }>()
  useEffect(() => {
    let visible = typeof IntersectionObserver === 'undefined'
    let timer: number | undefined
    let release: (() => void) | undefined
    const sync = () => {
      window.clearTimeout(timer)
      release?.()
      if (!visible) {
        // LazyCard 滚走后仍挂载，释放组件持有的历史引用，只保留有上限的共享缓存。
        setResult(undefined)
        return
      }
      if (document.hidden) return
      release = subscribe(index, name, ({ history, expires }) => {
        setResult({ index, name, history })
        timer = window.setTimeout(sync, Math.max(0, expires - Date.now()))
      })
    }
    const observer = visible ? undefined : new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting
      sync()
    })
    observer?.observe(ref.current!)
    document.addEventListener('visibilitychange', sync)
    if (visible) sync()
    return () => {
      observer?.disconnect()
      document.removeEventListener('visibilitychange', sync)
      window.clearTimeout(timer)
      release?.()
    }
  }, [index, name])
  return { ref, history: result?.index === index && result.name === name ? result.history : undefined }
}
