// 子午线主题几个页面共用的小部件和小工具。类名以 md- 开头，样式在 meridian.css。
import { memo, type CSSProperties, type ReactNode } from 'react'
import type { ProbeServer } from '../types'
import { hasLeadingFlag, probeRegion, regionFlag } from '../server-format'
import { Twemoji } from '../Twemoji'

export type MeridianPage = 'home' | 'servers' | 'forward' | 'network'
export interface MeridianRoute { page: MeridianPage; server?: number }

export const PAGE_HREF: Record<MeridianPage, string> = { home: '#/', servers: '#/servers', forward: '#/forward', network: '#/network' }

/** 地址 → 页面；#/server/序号 是盖在当前页面上的详情抽屉，后面还是 fallback 这一页 */
export function readRoute(hash: string, fallback: MeridianPage): MeridianRoute {
  const server = /^#\/server\/(\d+)$/.exec(hash)
  if (server) return { page: fallback, server: Number(server[1]) }
  return { page: hash === '#/servers' ? 'servers' : hash === '#/forward' ? 'forward' : hash === '#/network' ? 'network' : 'home' }
}

/** 详情抽屉的地址：#/server/序号（和其他主题同一个地址，换主题后链接照样能开） */
export const serverHref = (index: number) => `#/server/${index}`
export const openServer = (index: number) => { location.hash = serverHref(index) }

export function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 隐私模式下只在本页生效 */ }
}

// 从地球上点一个地区过来时，服务器页要按这个地区筛选：记在模块里，服务器页挂载时取走
let pendingRegion = ''
export function openRegion(code: string) { pendingRegion = code; location.hash = PAGE_HREF.servers }
export function takePendingRegion(): string { const code = pendingRegion; pendingRegion = ''; return code }

export const serverName = (server: ProbeServer, index: number) => server.name || `服务器 ${index + 1}`

/** 名称里没带旗帜时，按地区补一面 */
export function Flag({ server }: { server: ProbeServer }) {
  const flag = hasLeadingFlag(server.name || '') ? '' : regionFlag(probeRegion(server))
  return flag ? <span className="md-flag"><Twemoji>{flag}</Twemoji></span> : null
}

/** 分区标题：编号 + 标题，右边可以放说明或操作 */
export function SectionHead({ no, title, aside }: { no?: string; title: string; aside?: ReactNode }) {
  return <header className="md-head">
    <h2>{no && <span className="md-head-no">{no}</span>}<span>{title}</span></h2>
    {aside && <div className="md-head-aside">{aside}</div>}
  </header>
}

export type BarTone = 'accent' | 'warn' | 'bad'
/** 80% 起提醒、90% 起告警（和本站其他主题同一口径） */
export const barTone = (pct: number | undefined): BarTone => pct === undefined ? 'accent' : pct >= 90 ? 'bad' : pct >= 80 ? 'warn' : 'accent'

/** 细进度条：数值变了靠 CSS 过渡（transform，合成线程） */
export const Bar = memo(function Bar({ pct, tone }: { pct: number | undefined; tone?: BarTone }) {
  const ratio = pct === undefined ? 0 : Math.max(0, Math.min(100, pct)) / 100
  return <span className={`md-bar is-${tone ?? barTone(pct)}`} aria-hidden="true"><i style={{ '--md-ratio': ratio } as CSSProperties} /></span>
})

/** 带单位的读数：数字大、单位小（「45 %」「1.1 MB/s」） */
export function Figure({ value, unit, className = '' }: { value: string; unit?: string; className?: string }) {
  return <span className={`md-figure ${className}`}><b>{value}</b>{unit && <small>{unit}</small>}</span>
}

/** 把「1.1 MB/s」这样的文字拆成数字和单位 */
export function splitUnit(text: string): { value: string; unit: string } {
  const match = /^([\d.,\s-]*\d)\s*(.*)$/.exec(text.trim())
  return match ? { value: match[1], unit: match[2] } : { value: text, unit: '' }
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string; title?: string }[]; onChange: (value: T) => void; label: string }) {
  return <div className="md-seg" role="radiogroup" aria-label={label}>
    {options.map((item) => <button key={item.key} type="button" role="radio" aria-checked={value === item.key} title={item.title} className={value === item.key ? 'is-active' : ''} onClick={() => onChange(item.key)}>{item.label}</button>)}
  </div>
}

export const percentText = (value: number | undefined) => value === undefined ? '—' : `${Math.round(value)}`
