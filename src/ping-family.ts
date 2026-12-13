import { useSyncExternalStore } from 'react'

/**
 * 卡片延迟组看 IPv4 还是 IPv6 目标：开了 IPv6 延迟的服务器卡片上有 v4 / v6 按钮，点一下所有这类卡片一起切换。
 * 选择存在访客的浏览器里；没有 IPv6 目标的服务器不受影响。
 */
export type PingFamily = 'v4' | 'v6'
export const PING_FAMILY_KEY = 'jiwo-ping-family'

function read(): PingFamily {
  try {
    return localStorage.getItem(PING_FAMILY_KEY) === 'v6' ? 'v6' : 'v4'
  } catch {
    return 'v4'
  }
}

let family: PingFamily = typeof localStorage === 'undefined' ? 'v4' : read()
const listeners = new Set<() => void>()

export function setPingFamily(next: PingFamily): void {
  if (next === family) return
  family = next
  try {
    if (next === 'v6') localStorage.setItem(PING_FAMILY_KEY, 'v6')
    else localStorage.removeItem(PING_FAMILY_KEY)
  } catch {
    /* 隐私模式下只在本次会话生效 */
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePingFamily(): PingFamily {
  return useSyncExternalStore(subscribe, () => family)
}
