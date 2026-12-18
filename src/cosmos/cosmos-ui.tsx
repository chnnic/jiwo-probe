// 深空星海主题几个文件共用的小部件和小工具。类名沿用上游样式表（aura-* / cw-*）。
import { memo, useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { ProbeServer } from '../types'
import { hasLeadingFlag, probeRegion, regionFlag } from '../server-format'
import { Twemoji } from '../Twemoji'
import { useProbe } from '../use-probe'
import { MAX_CONTROLLER_PING_TARGETS, hasIpv6Targets, ipv6Counterpart, pingTargetOptions, resolvePingGroups, type PingTargetOption } from '../ping-groups'
import { usePingFamily } from '../ping-family'
import type { CosmosBarTone } from './cosmos-model'
import { reduceMotion } from './cosmos-settings'

export function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 隐私模式下只在本页生效 */ }
}

/**
 * 站内切页时的入场（上游的 cw-soft-reveal：标题、读数条、卡片依次浮上来），约 0.9 秒后撤掉类名，
 * 之后滚动出来的卡片不再带延迟。首次打开不做入场：内容先显示出来要紧。
 */
export function usePageReveal(active: boolean): string {
  const [done, setDone] = useState(() => !active || reduceMotion())
  useEffect(() => {
    if (done) return
    const timer = window.setTimeout(() => setDone(true), 920)
    return () => window.clearTimeout(timer)
  }, [done])
  return done ? '' : 'cw-soft-reveal'
}

/** 详情页的地址：#/server/序号（和其他主题同一个地址，换主题后链接照样能开） */
export const nodeHref = (index: number) => `#/server/${index}`
export const openNode = (index: number) => { location.hash = nodeHref(index) }

/** 名称里没带旗帜时，按地区补一面 */
export function serverFlag(server: ProbeServer): string {
  return hasLeadingFlag(server.name || '') ? '' : regionFlag(probeRegion(server))
}

export const serverName = (server: ProbeServer, index: number) => server.name || `服务器 ${index + 1}`

export function Flag({ server, size = 14 }: { server: ProbeServer; size?: number }) {
  const flag = serverFlag(server)
  return flag ? <span className="cz-flag" style={{ fontSize: size }}><Twemoji>{flag}</Twemoji></span> : null
}

/** 资源条：数值变了靠 CSS 过渡滑过去（transform，合成线程），不用脚本逐帧补间 */
export const SmoothBar = memo(function SmoothBar({ pct, tone, variant = 'quota' }: { pct: number | undefined; tone: CosmosBarTone; variant?: 'meter' | 'quota' | 'table' | 'core' }) {
  const ratio = pct === undefined ? 0 : Math.max(0, Math.min(100, pct)) / 100
  return <div className={`aura-fluid-track is-${variant}`} style={{ '--aura-bar-ratio': ratio } as CSSProperties} aria-hidden="true">
    <div className={`aura-fluid-fill is-${tone}`} />
    <span className={`aura-fluid-tip-rail is-${tone}`}><span className="aura-fluid-tip" /></span>
  </div>
})

export const SmoothMeter = memo(function SmoothMeter({ label, pct, tone, sub }: { label: string; pct: number | undefined; tone: CosmosBarTone; sub?: string }) {
  return <div className="aura-m-cell">
    <div className="aura-m-head">
      <span className="aura-m-key">{label}</span>
      <span className={`aura-m-val ${tone === 'warn' ? 'tone-warn' : tone === 'bad' ? 'tone-bad' : ''}`}>{pct === undefined ? '—' : `${Math.round(pct)}%`}</span>
    </div>
    <SmoothBar pct={pct} tone={tone} variant="meter" />
    {sub ? <span className="aura-m-sub">{sub}</span> : null}
  </div>
})

export function MetricRing({ pct, color, label }: { pct: number | undefined; color: string; label: string }) {
  const clamped = pct !== undefined && Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0
  const r = 21
  const c = 2 * Math.PI * r
  return <div className="aura-ring" aria-hidden="true">
    <svg viewBox="0 0 52 52" className="aura-ring-svg">
      <circle cx="26" cy="26" r={r} className="aura-ring-track" />
      <circle cx="26" cy="26" r={r} className="aura-ring-arc" stroke={color} strokeDasharray={c.toFixed(2)} strokeDashoffset={(c * (1 - clamped / 100)).toFixed(2)} />
    </svg>
    <span className="aura-ring-lbl">{label}</span>
  </div>
}

function readSavedTargets(key: string): Array<string | null> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    return Array.isArray(value) ? value.slice(0, MAX_CONTROLLER_PING_TARGETS).map((item) => typeof item === 'string' ? item : null) : []
  } catch { return [] }
}

export interface CosmosPingGroup { label: string; target?: PingTargetOption; fallback: boolean }

/**
 * 卡片上的延迟组：目标按主控探测点 / 后台变量解析（见 ping-groups.ts），访客在其他主题里选过的目标同样生效；
 * 全站的 v4 / v6 选择切到 v6 时，有 IPv6 目标的服务器换成对应的 IPv6 目标（见 ipv6Counterpart）。
 */
export function useCardPing(server: ProbeServer, index: number): { groups: CosmosPingGroup[]; average?: PingTargetOption; v6: boolean } {
  const { pingGroups: config } = useProbe()
  const family = usePingFamily()
  const options = useMemo(() => pingTargetOptions(server.ping || []), [server.ping])
  const storageKey = `jiwo-ping-groups-v1:${JSON.stringify([server.name || `#${index}`, config])}`
  const saved = useMemo(() => readSavedTargets(storageKey), [storageKey])
  return useMemo(() => {
    const v6 = family === 'v6' && hasIpv6Targets(options)
    const swap = (target: PingTargetOption | undefined): { target?: PingTargetOption; label: string } => {
      if (!target) return { label: '未配置' }
      return v6 ? ipv6Counterpart(target, options) : { target, label: target.label }
    }
    const resolved = options.some((option) => option.series) ? resolvePingGroups(options, config, saved) : []
    const average = swap(options.find((option) => option.key === '__avg__' && option.series)).target
    return { groups: resolved.map((group) => ({ ...swap(group.target), fallback: group.fallback })), average, v6 }
  }, [options, config, saved, family])
}
