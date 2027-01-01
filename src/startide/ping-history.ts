import { parseCardHistory, type CardHistory } from './ping-trends.ts'

type Result = { history?: CardHistory; expires: number }
type Listener = (result: Result) => void
type Job = { index: number; listeners: Set<Listener> }

const MAX_PARALLEL = 3
const CACHE_SIZE = 64

/** 一个请求取齐一台的所有目标。只在内存保留最近访问的卡片，改名或重新排序后不复用别台的数据。 */
export function createHistoryLoader(request = fetch, now = Date.now) {
  const cache = new Map<string, Result>()
  const pending = new Map<string, Job>()
  const queue = new Set<string>()
  let active = 0

  async function load(index: number) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)
    try {
      const response = await request('/api/series?server=' + index + '&range=24h&all=1', { cache: 'no-store', signal: controller.signal })
      if (response.ok) return parseCardHistory(await response.json(), now())
    } catch { /* 超时、请求失败或旧版主控均退回快照 */ }
    finally { clearTimeout(timeout) }
  }

  function drain() {
    for (const key of queue) {
      if (active >= MAX_PARALLEL) return
      queue.delete(key)
      const job = pending.get(key)!
      if (!job.listeners.size) { pending.delete(key); continue }
      active++
      void load(job.index).then(history => {
        const result = { history, expires: now() + (history ? 300_000 : 60_000) }
        cache.set(key, result)
        if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
        pending.delete(key)
        active--
        drain()
        job.listeners.forEach(listener => listener(result))
      })
    }
  }

  return (index: number, name: string, listener: Listener) => {
    const key = JSON.stringify([index, name])
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      if (hit.expires > now()) {
        cache.set(key, hit)
        listener(hit)
        return () => {}
      }
    }
    const job = pending.get(key) ?? { index, listeners: new Set<Listener>() }
    job.listeners.add(listener)
    if (!pending.has(key)) {
      pending.set(key, job)
      queue.add(key)
      queueMicrotask(drain)
    }
    // 滚动离开的卡片不再排队。已发出的请求仍可供同一台的下一次挂载复用。
    return () => { job.listeners.delete(listener) }
  }
}
