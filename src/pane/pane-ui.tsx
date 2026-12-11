// Pane 主题几个文件共用的小部件和小工具
import type { ProbeServer } from '../types'
import { hasLeadingFlag, probeRegion, regionFlag } from '../server-format'
import { Twemoji } from '../Twemoji'

export function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 隐私模式下只在本页生效 */ }
}

export const openDetail = (index: number) => { location.hash = `#/server/${index}` }
export const pad = (value: number) => String(value).padStart(2, '0')
export const clock = (time: number) => { const date = new Date(time); return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` }

/** 「36.9 Mbps」拆成数值和单位，单位用小一号的字 */
export function Speed({ text }: { text: string }) {
  const [value, unit] = text.split(' ')
  return <>{value}<small>{unit}</small></>
}

/** 名称里没带旗帜时，按地区补一面 */
export function serverFlag(server: ProbeServer): string {
  return hasLeadingFlag(server.name || '') ? '' : regionFlag(probeRegion(server))
}

export function NodeName({ server, index }: { server: ProbeServer; index: number }) {
  const flag = serverFlag(server)
  return <span className="pn-node-name">{flag && <Twemoji className="pn-flag">{flag}</Twemoji>}<Twemoji>{server.name || `服务器 ${index + 1}`}</Twemoji></span>
}

/** 延迟数值的提示色：超时或丢包 ≥ 20% 为红，≥ 200ms 或有丢包为橙 */
export function latencyTone(ms: number | undefined, loss: number | undefined): 'bad' | 'warn' | undefined {
  if (ms === undefined || ms < 0) return 'bad'
  if ((loss ?? 0) >= 20) return 'bad'
  return ms >= 200 || (loss ?? 0) > 0 ? 'warn' : undefined
}
