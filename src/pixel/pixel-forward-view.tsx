import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gauge,
  GitBranch,
  ListFilter,
  Radio,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { formatBitSpeed } from './format'
import { cn } from './utils'
import type {
  ForwardChainBucket,
  ForwardChainTraffic,
  ForwardChainServerData,
  ForwardTrafficServer,
} from '../types'
import {
  PixelForwardCanvas,
  type ForwardInspectSelection,
  type PixelForwardChain,
} from './pixel-forward-canvas'
import { completeTrend } from '../forward-model'
import { getServerRackState, isUnprobed } from './pixel-forward-health'

const ROLE_LABEL_ZH: Record<string, string> = {
  entry: '入口组',
  mid: '中转组',
  exit: '出口组',
}
const ROLE_LABEL_EN: Record<string, string> = {
  entry: 'Entry',
  mid: 'Relay',
  exit: 'Exit',
}

const POLICY_LABEL_ZH: Record<string, string> = {
  lowest_latency: '最低延迟优先',
  failover: '按顺序故障转移',
  weighted: '按权重分流',
}

function getRouteBadge(
  rt: { selected: boolean; latency_ms: number; loss_pct?: number; selected_by?: string[] },
  policy: string | undefined,
  zh: boolean
): { label: string; active: boolean; cls: string; rowCls: string } {
  const isWeighted = policy === 'weighted'
  const isFailover = policy === 'failover'
  const hasMembers = Boolean(rt.selected_by && rt.selected_by.length > 0)
  const explicitFail = (rt.loss_pct ?? 0) >= 50

  if (isWeighted) {
    if (rt.selected || rt.latency_ms > 0 || hasMembers) {
      return {
        label: zh ? '分流中' : 'ACTIVE',
        active: true,
        cls: 'bg-cyan-400 text-slate-950',
        rowCls: 'border-cyan-400/45 bg-cyan-500/12 text-cyan-50',
      }
    }
    return {
      label: explicitFail ? (zh ? '故障' : 'FAIL') : zh ? '暂无估值' : 'N/A',
      active: false,
      cls: explicitFail ? 'bg-rose-500/80 text-white' : 'bg-slate-700 text-slate-300',
      rowCls: explicitFail
        ? 'border-rose-500/30 bg-rose-950/20 text-slate-400'
        : 'border-white/10 bg-white/[0.03] text-slate-400',
    }
  }

  if (isFailover) {
    if (rt.selected) {
      return {
        label: zh ? '主用' : 'PRI',
        active: true,
        cls: 'bg-emerald-400 text-slate-950',
        rowCls: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100',
      }
    }
    if (rt.latency_ms > 0) {
      return {
        label: zh ? '顺位备选' : 'STBY',
        active: false,
        cls: 'bg-slate-700 text-slate-200',
        rowCls: 'border-white/10 bg-white/[0.04] text-slate-400',
      }
    }
    return {
      label: explicitFail ? (zh ? '故障跳过' : 'SKIP') : zh ? '暂无估值' : 'N/A',
      active: false,
      cls: explicitFail ? 'bg-rose-500/80 text-white' : 'bg-slate-700 text-slate-300',
      rowCls: explicitFail
        ? 'border-rose-500/30 bg-rose-950/20 text-slate-400'
        : 'border-white/10 bg-white/[0.03] text-slate-400',
    }
  }

  // lowest_latency
  if (rt.selected) {
    return {
      label: zh ? '最优在用' : 'BEST',
      active: true,
      cls: 'bg-emerald-400 text-slate-950',
      rowCls: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100',
    }
  }
  if (hasMembers) {
    return {
      label: zh ? '节点在用' : 'USED',
      active: true,
      cls: 'bg-amber-400 text-slate-950',
      rowCls: 'border-amber-400/45 bg-amber-500/12 text-amber-100',
    }
  }
  if (rt.latency_ms > 0) {
    return {
      label: zh ? '候选测速' : 'CAND',
      active: false,
      cls: 'bg-sky-500/25 text-sky-200',
      rowCls: 'border-white/10 bg-white/[0.04] text-slate-300',
    }
  }
  return {
    label: explicitFail ? (zh ? '故障' : 'FAIL') : zh ? '暂无估值' : 'N/A',
    active: false,
    cls: explicitFail ? 'bg-rose-500/75 text-white' : 'bg-slate-700 text-slate-300',
    rowCls: explicitFail
      ? 'border-rose-500/30 bg-rose-950/20 text-slate-400'
      : 'border-white/10 bg-white/[0.03] text-slate-400',
  }
}

const CELL_STATUS: Record<string, { labelZh: string; labelEn: string; cls: string }> = {
  o: { labelZh: '正常', labelEn: 'OK', cls: 'bg-emerald-400' },
  d: { labelZh: '降级', labelEn: 'Degraded', cls: 'bg-amber-400' },
  b: { labelZh: '中断', labelEn: 'Down', cls: 'bg-rose-500' },
  n: { labelZh: '无数据', labelEn: 'No data', cls: 'bg-slate-600/70' },
}

function fmtCellAgo(ago: number, zh: boolean): string {
  if (ago <= 0) return zh ? '当前' : 'Now'
  const min = ago * 20
  const h = Math.floor(min / 60)
  const m = min % 60
  if (zh) {
    return `约 ${h ? `${h}h` : ''}${m ? `${m}m` : ''} 前`
  }
  return `~${h ? `${h}h` : ''}${m ? `${m}m` : ''} ago`
}

function fmtGB(gb: number): string {
  if (gb >= 1024) return `${(gb / 1024).toFixed(2)} TB`
  if (gb >= 10) return `${Math.round(gb)} GB`
  if (gb > 0) return `${gb.toFixed(1)} GB`
  return '0 GB'
}

function latencyTone(ms: number): string {
  if (ms <= 0) return 'text-slate-400'
  if (ms < 80) return 'text-emerald-400'
  if (ms < 160) return 'text-amber-300'
  return 'text-rose-400'
}

function ForwardServerRow({
  server,
  role,
  inferred,
  zh,
  compact = false,
}: {
  server: ForwardChainServerData
  role: 'entry' | 'mid' | 'exit'
  inferred?: boolean
  zh: boolean
  compact?: boolean
}) {
  const state = getServerRackState(server, role, inferred)
  const dot = { ok: 'bg-emerald-400', fault: 'bg-rose-500', unknown: 'bg-sky-400' }
  const tone = {
    ok: latencyTone(server.to_next_ms),
    fault: 'text-rose-400',
    unknown: 'text-sky-300',
  }
  const label = {
    ok: server.to_next_ms + ' ms',
    fault: zh ? '故障' : 'DOWN',
    unknown: isUnprobed(server)
      ? zh
        ? '未探测'
        : 'No probe'
      : role === 'exit'
        ? zh
          ? '落地出口'
          : 'Exit'
        : zh
          ? '中转'
          : 'Transit',
  }
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 rounded-lg border px-2',
        compact
          ? 'border-white/8 bg-slate-950/60 py-1 text-[11px] tabular-nums'
          : 'border-white/10 bg-white/[0.04] py-1.5'
      )}
    >
      <div className='flex min-w-0 items-center gap-1.5'>
        <span className={cn('size-2 shrink-0 rounded-full', dot[state])} />
        <span
          className={cn('truncate', compact ? 'text-slate-100' : 'font-medium text-white')}
        >
          {server.name}
        </span>
        {server.route && (
          <span className='rounded bg-amber-500/20 px-1 py-0.5 text-[9.5px] text-amber-200'>
            {server.route}
          </span>
        )}
      </div>
      <div className='flex shrink-0 items-center gap-1.5 text-[11px]'>
        {!compact && state === 'ok' && (server.loss_pct ?? 0) > 0 && (
          <span className='text-[10px] text-rose-400'>
            {zh ? '丢包' : 'Loss'} {server.loss_pct}%
          </span>
        )}
        <span className={cn('font-semibold', tone[state])}>{label[state]}</span>
      </div>
    </div>
  )
}

type ChainHealthState = 'ok' | 'warn' | 'fault'

function getChainSummary(c: PixelForwardChain): {
  health: ChainHealthState
  unhealthyServers: number
  totalServers: number
  pathText: string
  availPct: number | null
} {
  let unhealthyServers = 0
  let totalServers = 0
  for (const g of c.groups ?? []) {
    for (const s of g.servers ?? []) {
      totalServers++
      if (getServerRackState(s, g.role) === 'fault') unhealthyServers++
    }
  }
  const availPct =
    c.availability_24h !== undefined && c.availability_24h !== null
      ? c.availability_24h * 100
      : null
  let health: ChainHealthState = 'ok'
  if (unhealthyServers > 0 || c.end_to_end_ms <= 0 || c.loss_pct >= 5) {
    health = 'fault'
  } else if (
    c.loss_pct > 0 ||
    (availPct !== null && availPct < 99) ||
    c.end_to_end_ms >= 180
  ) {
    health = 'warn'
  }
  const pathText = (c.groups ?? []).map((g) => g.name).join(' → ')
  return { health, unhealthyServers, totalServers, pathText, availPct }
}

function healthDotClass(health: ChainHealthState): string {
  if (health === 'fault') return 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.85)]'
  if (health === 'warn') return 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]'
  return 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]'
}

function fmtTickTime(ts?: number): string {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function niceAxisRange(minRaw: number, maxRaw: number): { minV: number; maxV: number; ticks: number[] } {
  const hi = Math.max(maxRaw, 10)
  const lo = Math.max(0, Math.min(minRaw, hi * 0.7))
  const rawSpan = Math.max(4, hi - lo)
  const roughStep = rawSpan / 2
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)))
  const norm = roughStep / mag
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
  const minV = Math.max(0, Math.floor((lo * 0.85) / step) * step)
  const maxV = Math.max(minV + step * 2, Math.ceil((hi * 1.1) / step) * step)
  const midV = Math.round((minV + maxV) / 2)
  return { minV, maxV, ticks: [maxV, midV, minV] }
}

function TrendSparkline({
  trend,
  zh,
  compact = false,
}: {
  trend: ForwardChainBucket[]
  zh: boolean
  compact?: boolean
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  if (!trend || trend.length < 2) {
    return (
      <div className='flex h-24 items-center justify-center text-[11px] text-slate-500'>
        {zh ? '暂无趋势采样数据' : 'No latency trend data'}
      </div>
    )
  }

  const W = 420
  const H = compact ? 104 : 114
  const padL = 38
  const padR = 8
  const padT = 8
  const padB = 18
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const vals = trend.map((p) => p.e2e_ms)
  const { minV, maxV, ticks: yTicks } = niceAxisRange(Math.min(...vals), Math.max(...vals))
  const span = Math.max(1, maxV - minV)
  const xOf = (i: number) => padL + (plotW * i) / Math.max(1, trend.length - 1)
  const yOf = (v: number) => padT + plotH * (1 - (v - minV) / span)

  const xTickIndices = Array.from(
    new Set([
      0,
      Math.round((trend.length - 1) / 3),
      Math.round(((trend.length - 1) * 2) / 3),
      trend.length - 1,
    ])
  )

  const line = trend
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)} ${yOf(p.e2e_ms).toFixed(1)}`)
    .join(' ')
  const area = `${line} L${(W - padR).toFixed(1)} ${(H - padB).toFixed(1)} L${padL} ${(H - padB).toFixed(1)} Z`
  const activePt = hoverIdx !== null ? trend[hoverIdx] : trend[trend.length - 1]
  const activeTime = fmtTickTime(activePt?.ts)
  const hoverX = hoverIdx !== null ? xOf(hoverIdx) : null
  const hoverY = hoverIdx !== null ? yOf(activePt.e2e_ms) : null
  const hoverLeftPct = hoverX !== null ? (hoverX / W) * 100 : 0
  const hoverTopPct = hoverY !== null ? (hoverY / H) * 100 : 0
  const flipLeft = hoverLeftPct > 60

  const updateHoverFromClientX = (svgEl: SVGSVGElement, clientX: number) => {
    const rect = svgEl.getBoundingClientRect()
    if (rect.width <= 0) return
    const svgX = ((clientX - rect.left) / rect.width) * W
    const frac = Math.max(0, Math.min(1, (svgX - padL) / plotW))
    setHoverIdx(Math.round(frac * (trend.length - 1)))
  }

  return (
    <div className='flex flex-col'>
      <div className='mb-1 flex items-center justify-between text-[10.5px] tabular-nums'>
        <span className='font-medium text-slate-300'>
          {zh ? '端到端延迟曲线' : 'E2E Latency'}
        </span>
        <span className='text-cyan-300'>
          {activeTime && <span className='mr-1.5 text-slate-400'>{activeTime}</span>}
          <b>{activePt.e2e_ms} ms</b>
          {activePt.loss > 0 && (
            <span className='ml-1.5 text-rose-400'>
              {zh ? `丢 ${activePt.loss}%` : `${activePt.loss}% loss`}
            </span>
          )}
        </span>
      </div>

      <div className='relative'>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className='w-full cursor-crosshair overflow-visible select-none'
          style={{ height: compact ? 96 : 106 }}
          onPointerLeave={() => setHoverIdx(null)}
          onMouseLeave={() => setHoverIdx(null)}
          onPointerDown={(e) => updateHoverFromClientX(e.currentTarget, e.clientX)}
          onPointerMove={(e) => updateHoverFromClientX(e.currentTarget, e.clientX)}
          onMouseMove={(e) => updateHoverFromClientX(e.currentTarget, e.clientX)}
        >
          <defs>
            <linearGradient id='pixelFwdTrendGrad' x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor='#38bdf8' stopOpacity='0.34' />
              <stop offset='100%' stopColor='#38bdf8' stopOpacity='0.02' />
            </linearGradient>
          </defs>

          {/* 透明全区交互命中层, 确保曲线空白处 hover 也能丝滑触发! */}
          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            fill='transparent'
          />

          {/* Y 轴网格线 + 毫秒刻度 */}
          {yTicks.map((val, idx) => {
            const y = yOf(val)
            const isBottom = idx === yTicks.length - 1
            return (
              <g key={`${val}-${idx}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={isBottom ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.14)'}
                  strokeDasharray={isBottom ? undefined : '3 3'}
                />
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor='end'
                  fill='#94a3b8'
                  fontSize='9.5'
                  fontFamily='ui-monospace, SFMono-Regular, Menlo, monospace'
                >
                  {val}ms
                </text>
              </g>
            )
          })}

          {/* Y 轴主干线 */}
          <line
            x1={padL}
            y1={padT}
            x2={padL}
            y2={H - padB}
            stroke='rgba(148,163,184,0.28)'
            strokeWidth='1'
          />

          {/* X 轴时间刻度与小标线 */}
          {xTickIndices.map((ti, idx) => {
            const x = xOf(ti)
            const anchor =
              idx === 0 ? 'start' : idx === xTickIndices.length - 1 ? 'end' : 'middle'
            return (
              <g key={ti}>
                <line
                  x1={x}
                  y1={H - padB}
                  x2={x}
                  y2={H - padB + 3.5}
                  stroke='rgba(148,163,184,0.35)'
                  strokeWidth='1'
                />
                <text
                  x={x}
                  y={H - 3}
                  textAnchor={anchor}
                  fill='#94a3b8'
                  fontSize='9.5'
                  fontFamily='ui-monospace, SFMono-Regular, Menlo, monospace'
                >
                  {fmtTickTime(trend[ti]?.ts)}
                </text>
              </g>
            )
          })}

          <path d={area} fill='url(#pixelFwdTrendGrad)' />
          <path d={line} fill='none' stroke='#38bdf8' strokeWidth='2.1' />

          {hoverX !== null && hoverY !== null && (
            <g>
              <line
                x1={hoverX}
                y1={padT}
                x2={hoverX}
                y2={H - padB}
                stroke='rgba(125,211,252,0.58)'
                strokeWidth='1.2'
                strokeDasharray='2 2'
              />
              <line
                x1={padL}
                y1={hoverY}
                x2={hoverX}
                y2={hoverY}
                stroke='rgba(125,211,252,0.32)'
                strokeWidth='1'
                strokeDasharray='2 2'
              />
              <circle
                cx={hoverX}
                cy={hoverY}
                r='7.5'
                fill='rgba(56,189,248,0.22)'
              />
            </g>
          )}

          <circle
            cx={xOf(hoverIdx ?? trend.length - 1)}
            cy={yOf(activePt.e2e_ms)}
            r={hoverIdx !== null ? '4.2' : '3.6'}
            fill='#67e8f9'
            stroke='#0b1020'
            strokeWidth='1.6'
          />
        </svg>

        {/* 悬停跟随数值浮窗(自动避让左右边界!) */}
        {hoverIdx !== null && (
          <div
            className='pointer-events-none absolute z-30 rounded-lg border border-cyan-400/50 bg-slate-950/95 px-2.5 py-1.5 text-[10.5px] leading-tight whitespace-nowrap shadow-xl backdrop-blur-md tabular-nums'
            style={{
              top: `${Math.max(2, Math.min(46, hoverTopPct - 20))}%`,
              ...(flipLeft
                ? { right: `calc(${(100 - hoverLeftPct).toFixed(1)}% + 10px)` }
                : { left: `calc(${hoverLeftPct.toFixed(1)}% + 10px)` }),
            }}
          >
            <div className='text-[9.5px] text-slate-400'>{activeTime || '—'}</div>
            <div className='mt-0.5 flex items-baseline gap-1.5'>
              <span className={cn('text-xs font-bold', latencyTone(activePt.e2e_ms))}>
                {activePt.e2e_ms} ms
              </span>
              <span
                className={cn(
                  'text-[9.5px]',
                  activePt.loss > 0 ? 'font-medium text-rose-400' : 'text-slate-400'
                )}
              >
                {zh ? `丢包 ${activePt.loss}%` : `Loss ${activePt.loss}%`}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function fmtTrafficTick(gb: number): string {
  if (gb <= 0) return '0'
  if (gb >= 1024) {
    const tb = gb / 1024
    return `${tb >= 10 ? Math.round(tb) : Number(tb.toFixed(1))}T`
  }
  if (gb >= 1) {
    return `${gb >= 10 ? Math.round(gb) : Number(gb.toFixed(1))}G`
  }
  const mb = gb * 1024
  if (mb >= 1) return `${Math.round(mb)}M`
  return '<1M'
}

function fmtTrafficDetail(gb: number): string {
  if (gb <= 0) return '0 GB'
  if (gb >= 1024) return `${(gb / 1024).toFixed(2)} TB`
  if (gb >= 10) return `${gb.toFixed(1)} GB`
  if (gb >= 0.1) return `${gb.toFixed(2)} GB`
  const mb = gb * 1024
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`
  return `${Math.round(mb * 1024)} KB`
}

function niceTrafficMax(rawMax: number): number {
  if (rawMax <= 0) return 1
  const rough = rawMax * 1.12
  const mag = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / mag
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return nice * mag
}

function GroupTrafficChart({
  traffic,
  zh,
  compact = false,
}: {
  traffic?: ForwardChainTraffic | null
  zh: boolean
  compact?: boolean
}) {
  const groups = useMemo(() => {
    if (!traffic?.servers?.length) return []
    const list: Array<{
      group: string
      role: string
      servers: ForwardTrafficServer[]
      total: number
    }> = []
    for (const s of traffic.servers) {
      let b = list.find((x) => x.group === s.group)
      if (!b) {
        b = { group: s.group, role: s.role, servers: [], total: 0 }
        list.push(b)
      }
      b.servers.push(s)
      b.total += s.total_gb
    }
    return list
  }, [traffic])

  const [tab, setTab] = useState(0)
  const [hoverDay, setHoverDay] = useState<number | null>(null)
  const activeIdx = Math.min(tab, Math.max(0, groups.length - 1))
  const active = groups[activeIdx]
  const days = traffic?.days ?? []

  if (!active || days.length === 0) {
    return (
      <div className='flex h-24 items-center justify-center text-[11px] text-slate-500'>
        {zh ? '暂无转发组流量统计' : 'No traffic stats'}
      </div>
    )
  }

  const palette = ['#38bdf8', '#a855f7', '#34d399', '#fbbf24', '#f472b6']
  const dayTotals = days.map((_, i) =>
    active.servers.reduce((acc, s) => acc + (s.daily_gb[i] || 0), 0)
  )
  const rawMax = Math.max(...dayTotals, 0)
  const yMax = niceTrafficMax(rawMax)
  const yTicks = [yMax, yMax / 2, 0]

  const W = 380
  const H = compact ? 104 : 114
  const padL = 38
  const padR = 6
  const padT = 8
  const padB = 18
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const slot = plotW / Math.max(1, days.length)
  const barW = Math.min(24, slot * 0.56)
  const labelStep = days.length <= 8 ? 1 : Math.ceil(days.length / 6)

  const yOf = (v: number) => padT + plotH * (1 - Math.min(1, v / Math.max(1e-9, yMax)))
  const hoverCenterPct =
    hoverDay !== null ? ((padL + slot * (hoverDay + 0.5)) / W) * 100 : 50

  const hoverBreakdown =
    hoverDay !== null
      ? active.servers
          .map((srv, si) => ({
            name: srv.name,
            gb: srv.daily_gb[hoverDay] || 0,
            color: palette[si % palette.length],
          }))
          .sort((a, b) => b.gb - a.gb)
      : []

  return (
    <div className='flex flex-col'>
      <div className='mb-1 flex flex-wrap items-center justify-between gap-1 text-[10.5px]'>
        <div className='flex items-center gap-1 overflow-x-auto'>
          {groups.map((g, i) => (
            <button
              key={g.group}
              type='button'
              onClick={() => {
                setTab(i)
                setHoverDay(null)
              }}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10px] whitespace-nowrap transition-colors',
                i === activeIdx
                  ? 'bg-cyan-500/25 font-semibold text-cyan-200'
                  : 'bg-white/5 text-slate-400 hover:text-slate-200'
              )}
            >
              {g.group}
            </button>
          ))}
        </div>
        <span className='text-[10px] text-slate-300 tabular-nums'>
          {hoverDay !== null && days[hoverDay]
            ? `${days[hoverDay].slice(5)} · ${fmtTrafficDetail(dayTotals[hoverDay])}`
            : fmtGB(active.total)}
        </span>
      </div>

      <div className='relative'>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className='w-full cursor-pointer overflow-visible select-none'
          style={{ height: compact ? 96 : 106 }}
          onPointerLeave={() => setHoverDay(null)}
          onMouseLeave={() => setHoverDay(null)}
        >
          {/* Y 轴竖轴刻度标签 + 水平虚线网格 */}
          {yTicks.map((val, idx) => {
            const y = yOf(val)
            const isBottom = idx === yTicks.length - 1
            return (
              <g key={`${val}-${idx}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={isBottom ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.14)'}
                  strokeDasharray={isBottom ? undefined : '3 3'}
                />
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor='end'
                  fill='#94a3b8'
                  fontSize='9.5'
                  fontFamily='ui-monospace, SFMono-Regular, Menlo, monospace'
                >
                  {fmtTrafficTick(val)}
                </text>
              </g>
            )
          })}

          {/* Y 轴竖轴主干线 */}
          <line
            x1={padL}
            y1={padT}
            x2={padL}
            y2={H - padB}
            stroke='rgba(148,163,184,0.28)'
            strokeWidth='1'
          />

          {/* 堆叠柱形条 + X 轴日期标签 */}
          {days.map((day, i) => {
            const colX = padL + slot * i
            const cx = colX + slot / 2
            const isHovered = hoverDay === i
            let acc = 0
            return (
              <g
                key={day}
                onPointerEnter={() => setHoverDay(i)}
                onMouseEnter={() => setHoverDay(i)}
                onPointerDown={() => setHoverDay(i)}
                onClick={() => setHoverDay(i)}
              >
                {/* 整列悬停命中热区 + 柔和聚焦高亮底框 */}
                <rect
                  x={colX}
                  y={padT}
                  width={slot}
                  height={plotH}
                  rx={3}
                  fill={isHovered ? 'rgba(56, 189, 248, 0.12)' : 'transparent'}
                />
                {active.servers.map((srv, si) => {
                  const v = srv.daily_gb[i] || 0
                  if (v <= 0) return null
                  const topY = yOf(acc + v)
                  const botY = yOf(acc)
                  const bh = Math.max(1.5, botY - topY)
                  acc += v
                  return (
                    <rect
                      key={srv.name}
                      x={cx - barW / 2}
                      y={topY}
                      width={barW}
                      height={bh}
                      rx={2}
                      fill={palette[si % palette.length]}
                      opacity={hoverDay === null || isHovered ? 1 : 0.32}
                    />
                  )
                })}
                {i % labelStep === 0 && (
                  <text
                    x={cx}
                    y={H - 3}
                    textAnchor='middle'
                    fill={isHovered ? '#e0f2fe' : '#94a3b8'}
                    fontSize='9.5'
                    fontWeight={isHovered ? '700' : '400'}
                    fontFamily='ui-monospace, SFMono-Regular, Menlo, monospace'
                  >
                    {day.slice(5)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>

        {/* 悬停柱形条跟随详情浮窗(向上弹出至画布空间, 自动左右避让边界, 绝不裁切!) */}
        {hoverDay !== null && days[hoverDay] && (
          <div
            className='pointer-events-none absolute bottom-[calc(100%-2px)] z-30 min-w-[164px] rounded-xl border border-cyan-400/50 bg-slate-950/96 px-2.5 py-2 text-[10.5px] shadow-2xl backdrop-blur-xl tabular-nums'
            style={
              hoverCenterPct > 52
                ? { right: `${Math.max(0, 100 - hoverCenterPct - 14).toFixed(1)}%` }
                : { left: `${Math.max(0, hoverCenterPct - 14).toFixed(1)}%` }
            }
          >
            <div className='flex items-center justify-between gap-3 border-b border-white/10 pb-1'>
              <span className='font-medium text-slate-300'>{days[hoverDay]}</span>
              <span className='font-bold text-cyan-300'>
                {fmtTrafficDetail(dayTotals[hoverDay])}
              </span>
            </div>
            <div className='mt-1.5 space-y-1'>
              {hoverBreakdown.map((item) => (
                <div
                  key={item.name}
                  className='flex items-center justify-between gap-3 text-[10px]'
                >
                  <div className='flex min-w-0 items-center gap-1.5'>
                    <span
                      className='size-2 shrink-0 rounded-sm'
                      style={{ backgroundColor: item.color }}
                    />
                    <span className='truncate text-slate-200'>{item.name}</span>
                  </div>
                  <span className='shrink-0 font-semibold text-white'>
                    {fmtTrafficDetail(item.gb)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function PixelForwardView({
  chains,
  zh = true,
  topLeftHud,
  topRightExtra,
}: {
  chains: PixelForwardChain[]
  zh?: boolean
  topLeftHud?: ReactNode
  topRightExtra?: ReactNode
}) {
  const [chainIdx, setChainIdx] = useState(0)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [chainSearch, setChainSearch] = useState('')
  const [healthFilter, setHealthFilter] = useState<'all' | 'issue' | 'ok'>('all')
  const [sortMode, setSortMode] = useState<'default' | 'fault' | 'latency'>('default')
  const [dockCollapsed, setDockCollapsed] = useState(false)
  const [resetSignal, setResetSignal] = useState(0)
  const [inspectSel, setInspectSel] = useState<ForwardInspectSelection | null>(null)
  const [hoverCell, setHoverCell] = useState<number | null>(null)
  const [mobileTab, setMobileTab] = useState<'kpi' | 'trend' | 'traffic'>('kpi')
  const [vw, setVw] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  )

  useEffect(() => {
    const onResize = () => setVw(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  const activeIdx = Math.min(chainIdx, Math.max(0, chains.length - 1))
  const chain = chains[activeIdx]
  const isMobile = vw < 640

  const chainEntries = useMemo(
    () =>
      chains.map((item, idx) => ({
        item,
        idx,
        summary: getChainSummary(item),
      })),
    [chains]
  )

  const healthCounts = useMemo(() => {
    let fault = 0
    let warn = 0
    let ok = 0
    for (const e of chainEntries) {
      if (e.summary.health === 'fault') fault++
      else if (e.summary.health === 'warn') warn++
      else ok++
    }
    return { fault, warn, ok, issue: fault + warn }
  }, [chainEntries])

  const filteredChains = useMemo(() => {
    const q = chainSearch.trim().toLowerCase()
    const list = chainEntries.filter(({ item, summary }) => {
      if (healthFilter === 'issue' && summary.health === 'ok') return false
      if (healthFilter === 'ok' && summary.health !== 'ok') return false
      if (!q) return true
      if (item.name.toLowerCase().includes(q)) return true
      if (summary.pathText.toLowerCase().includes(q)) return true
      if (
        item.groups?.some((g) =>
          g.servers?.some((s) => s.name.toLowerCase().includes(q))
        )
      ) {
        return true
      }
      if (item.routes?.some((r) => r.name.toLowerCase().includes(q))) return true
      return false
    })
    if (sortMode === 'fault') {
      const rank: Record<ChainHealthState, number> = { fault: 0, warn: 1, ok: 2 }
      return [...list].sort(
        (a, b) =>
          rank[a.summary.health] - rank[b.summary.health] ||
          b.item.end_to_end_ms - a.item.end_to_end_ms
      )
    }
    if (sortMode === 'latency') {
      return [...list].sort((a, b) => {
        const la = a.item.end_to_end_ms > 0 ? a.item.end_to_end_ms : 99999
        const lb = b.item.end_to_end_ms > 0 ? b.item.end_to_end_ms : 99999
        return la - lb
      })
    }
    return list
  }, [chainEntries, chainSearch, healthFilter, sortMode])

  const stepChain = (delta: number) => {
    if (chains.length <= 1) return
    setChainIdx((prev) => (prev + delta + chains.length) % chains.length)
  }

  const cycleSort = () => {
    setSortMode((prev) =>
      prev === 'default' ? 'fault' : prev === 'fault' ? 'latency' : 'default'
    )
  }

  useEffect(() => {
    setInspectSel(null)
    setHoverCell(null)
  }, [activeIdx])

  const inspectBoxStyle = useMemo(() => {
    if (!inspectSel || typeof window === 'undefined') return null
    const cardW = 264
    const left = Math.max(
      12,
      Math.min(window.innerWidth - cardW - 12, inspectSel.x - cardW / 2)
    )
    const top = Math.max(
      64,
      Math.min(window.innerHeight - 280, inspectSel.y + 12)
    )
    return { left, top, width: cardW }
  }, [inspectSel])

  if (!chain) {
    return (
      <div className='relative flex h-svh w-full items-center justify-center bg-[#0b101d] text-sm text-slate-400'>
        {zh ? '暂无转发链探测数据' : 'No forward chain data'}
      </div>
    )
  }

  const cells = chain.cells ?? ''
  const availText =
    chain.availability_24h !== undefined && chain.availability_24h !== null
      ? chain.availability_24h >= 1
        ? '100%'
        : `${(chain.availability_24h * 100).toFixed(2)}%`
      : '—'
  const speedText =
    chain.speed_down != null && chain.speed_up != null
      ? formatBitSpeed((chain.speed_down ?? 0) + (chain.speed_up ?? 0))
      : fmtGB(chain.traffic?.total_gb ?? 0)

  const activeSummary = chainEntries[activeIdx]?.summary ?? getChainSummary(chain)

  const sortLabel =
    sortMode === 'fault'
      ? zh
        ? '故障优先'
        : 'Issues first'
      : sortMode === 'latency'
        ? zh
          ? '延迟升序'
          : 'Lowest ms'
        : zh
          ? '默认排序'
          : 'Default'

  // 几十条转发链通用的「右侧全高可搜索/筛选调度抽屉」(与机房视图右侧节点抽屉交互一致!)
  const dispatchDrawer = drawerOpen && (
    <div className='fixed inset-0 z-40 flex justify-end'>
      <div
        className='flex-1 bg-slate-950/45 backdrop-blur-[2px]'
        onClick={() => setDrawerOpen(false)}
      />
      <aside className='flex h-full w-[min(372px,92vw)] flex-col border-l border-cyan-400/20 bg-slate-950/94 text-slate-100 shadow-2xl backdrop-blur-xl'>
        <div className='flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-3'>
          <div className='flex items-center gap-2'>
            <Radio className='size-4 text-emerald-400' />
            <h3 className='text-sm font-bold text-white'>
              {zh ? `转发链调度 (${chains.length})` : `Forward Chains (${chains.length})`}
            </h3>
          </div>
          <div className='flex items-center gap-1.5 text-[10.5px] tabular-nums'>
            <span className='rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300'>
              {healthCounts.ok} {zh ? '正常' : 'OK'}
            </span>
            {healthCounts.issue > 0 && (
              <span className='rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300'>
                {healthCounts.issue} {zh ? '异常' : 'Issue'}
              </span>
            )}
            <button
              type='button'
              onClick={() => setDrawerOpen(false)}
              className='ml-1 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white'
              aria-label={zh ? '关闭转发链列表' : 'Close list'}
            >
              <X className='size-4' />
            </button>
          </div>
        </div>

        {/* 搜索 + 状态筛选 + 排序工具栏 */}
        <div className='space-y-2 border-b border-white/10 px-3.5 py-2.5'>
          <label className='flex h-8 items-center gap-2 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 text-xs text-slate-300 focus-within:border-cyan-400/50'>
            <Search className='size-3.5 shrink-0 text-slate-400' />
            <input
              value={chainSearch}
              onChange={(e) => setChainSearch(e.target.value)}
              placeholder={
                zh
                  ? '搜索转发链、地区组或节点名称…'
                  : 'Search chain, group or server…'
              }
              className='w-full bg-transparent text-white outline-none placeholder:text-slate-400'
            />
            {chainSearch && (
              <button
                type='button'
                onClick={() => setChainSearch('')}
                className='text-slate-400 hover:text-white'
              >
                <X className='size-3' />
              </button>
            )}
          </label>

          <div className='flex items-center justify-between gap-2 text-[11px]'>
            <div className='inline-flex items-center gap-1 rounded-lg bg-white/5 p-0.5 tabular-nums'>
              {(
                [
                  ['all', zh ? `全部 ${chains.length}` : `All ${chains.length}`],
                  ['issue', zh ? `异常 ${healthCounts.issue}` : `Issues ${healthCounts.issue}`],
                  ['ok', zh ? `正常 ${healthCounts.ok}` : `OK ${healthCounts.ok}`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type='button'
                  onClick={() => setHealthFilter(k)}
                  className={cn(
                    'rounded-md px-2 py-0.5 font-medium transition-colors',
                    healthFilter === k
                      ? k === 'issue'
                        ? 'bg-rose-500/80 text-white'
                        : 'bg-cyan-500/25 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type='button'
              onClick={cycleSort}
              className='inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[10.5px] text-slate-300 transition-colors hover:bg-white/10 hover:text-white'
            >
              <ArrowUpDown className='size-3 text-cyan-400' />
              <span>{sortLabel}</span>
            </button>
          </div>
        </div>

        {/* 高密度可滚动转发链清单(支持几十~上百条流畅检索切换) */}
        <div className='flex-1 space-y-1.5 overflow-y-auto p-3'>
          {filteredChains.length === 0 ? (
            <div className='flex h-32 items-center justify-center text-xs text-slate-500'>
              {zh ? '没有匹配的转发链' : 'No matching forward chains'}
            </div>
          ) : (
            filteredChains.map(({ item, idx, summary }) => {
              const isSelected = idx === activeIdx
              const hasMultiRoute = Boolean(item.routes && item.routes.length > 0)
              return (
                <button
                  key={`${item.name}-${idx}`}
                  type='button'
                  onClick={() => {
                    setChainIdx(idx)
                    setDrawerOpen(false)
                  }}
                  className={cn(
                    'group relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left transition-all',
                    isSelected
                      ? 'border-emerald-400/65 bg-emerald-500/12 shadow-[0_0_16px_rgba(16,185,129,0.12)]'
                      : summary.health === 'fault'
                        ? 'border-rose-500/30 bg-rose-950/15 hover:border-rose-400/50 hover:bg-rose-950/25'
                        : 'border-white/10 bg-white/[0.035] hover:border-white/20 hover:bg-white/[0.07]'
                  )}
                >
                  <div className='flex items-center justify-between gap-2'>
                    <div className='flex min-w-0 items-center gap-2'>
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          healthDotClass(summary.health)
                        )}
                      />
                      <span className='truncate text-xs font-semibold text-white'>
                        {item.name}
                      </span>
                      {hasMultiRoute && (
                        <span className='shrink-0 rounded bg-cyan-500/20 px-1 py-0.5 text-[9.5px] font-medium text-cyan-200'>
                          {zh ? `${item.routes?.length}路` : `${item.routes?.length}R`}
                        </span>
                      )}
                      <span className='shrink-0 rounded bg-white/8 px-1 py-0.5 text-[9.5px] text-slate-400 tabular-nums'>
                        {item.groups.length}{zh ? '跳' : 'H'}
                      </span>
                    </div>

                    <span
                      className={cn(
                        'shrink-0 text-xs font-bold tabular-nums',
                        summary.health === 'fault' && item.end_to_end_ms <= 0
                          ? 'text-rose-400'
                          : latencyTone(item.end_to_end_ms)
                      )}
                    >
                      {item.end_to_end_ms > 0
                        ? `${item.end_to_end_ms} ms`
                        : zh
                          ? '中断'
                          : 'DOWN'}
                    </span>
                  </div>

                  <div className='mt-1 flex items-center justify-between gap-2 text-[10.5px] tabular-nums'>
                    <span className='truncate text-slate-400'>{summary.pathText}</span>
                    <div className='flex shrink-0 items-center gap-1.5'>
                      {summary.unhealthyServers > 0 ? (
                        <span className='inline-flex items-center gap-0.5 text-[10px] font-medium text-rose-400'>
                          <AlertTriangle className='size-2.5' />
                          {zh ? `${summary.unhealthyServers}故障` : `${summary.unhealthyServers} err`}
                        </span>
                      ) : item.loss_pct > 0 ? (
                        <span className='text-[10px] text-amber-300'>
                          {zh ? `丢 ${item.loss_pct.toFixed(1)}%` : `${item.loss_pct.toFixed(1)}%`}
                        </span>
                      ) : null}
                      {summary.availPct !== null && (
                        <span className='text-[10px] text-slate-400'>
                          {summary.availPct >= 100
                            ? '100%'
                            : `${summary.availPct.toFixed(1)}%`}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )

  // 手机端: 纵向像素流水线卡片 + 底部可切换遥测选项卡(单手滑动零拥挤!)
  if (isMobile) {
    return (
      <div className='relative flex h-svh w-full flex-col overflow-hidden bg-[#0b101d] text-slate-100'>
        {/* 顶部悬浮双角 HUD */}
        <div className='z-20 flex items-center justify-between gap-2 px-2.5 pt-2.5 pb-1.5'>
          <div className='inline-flex items-center rounded-xl border border-white/12 bg-slate-950/75 px-2.5 py-1.5 text-xs backdrop-blur-md'>
            {topLeftHud}
          </div>
          <div className='inline-flex items-center gap-1 rounded-xl border border-white/12 bg-slate-950/75 p-1 text-xs backdrop-blur-md'>
            {topRightExtra}
          </div>
        </div>

        {/* 手机端固定单行「线路调度选择器」(几十条转发链也不横向溢出!) */}
        <div className='flex items-center gap-1.5 px-2.5 pb-2'>
          {chains.length > 1 && (
            <button
              type='button'
              onClick={() => stepChain(-1)}
              className='inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-slate-950/75 text-slate-300 active:bg-white/10'
              aria-label={zh ? '上一条转发链' : 'Previous chain'}
            >
              <ChevronLeft className='size-4' />
            </button>
          )}
          <button
            type='button'
            onClick={() => setDrawerOpen(true)}
            className='flex h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-cyan-400/35 bg-slate-950/85 px-2.5 text-xs shadow-sm active:bg-white/10'
          >
            <div className='flex min-w-0 items-center gap-2'>
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  healthDotClass(activeSummary.health)
                )}
              />
              <span className='truncate font-semibold text-white'>{chain.name}</span>
            </div>
            <div className='flex shrink-0 items-center gap-1.5 text-[10.5px] tabular-nums'>
              <span className={cn('font-semibold', latencyTone(chain.end_to_end_ms))}>
                {chain.end_to_end_ms > 0 ? `${chain.end_to_end_ms}ms` : '—'}
              </span>
              <span className='rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300'>
                {activeIdx + 1}/{chains.length}
              </span>
              {healthCounts.issue > 0 && (
                <span className='rounded bg-rose-500/20 px-1 py-0.5 text-[10px] text-rose-300'>
                  ⚠{healthCounts.issue}
                </span>
              )}
              <ChevronDown className='size-3.5 text-slate-400' />
            </div>
          </button>
          {chains.length > 1 && (
            <button
              type='button'
              onClick={() => stepChain(1)}
              className='inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-slate-950/75 text-slate-300 active:bg-white/10'
              aria-label={zh ? '下一条转发链' : 'Next chain'}
            >
              <ChevronRight className='size-4' />
            </button>
          )}
        </div>

        {/* 主体可滚动区: 纵向像素流水线 + 遥测面板 */}
        <div className='flex-1 space-y-3 overflow-y-auto px-2.5 pb-6'>
          {/* 纵向车间流水线 */}
          <div className='space-y-2'>
            {chain.groups.map((g, gi) => {
              const roleBorder =
                g.role === 'entry'
                  ? 'border-emerald-400/50 bg-emerald-950/25'
                  : g.role === 'exit'
                    ? 'border-pink-400/50 bg-pink-950/25'
                    : 'border-amber-400/50 bg-amber-950/25'
              const roleBadge =
                g.role === 'entry'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : g.role === 'exit'
                    ? 'bg-pink-500/20 text-pink-300'
                    : 'bg-amber-500/20 text-amber-300'
              return (
                <div key={`${g.name}-${gi}`}>
                  <div className={cn('rounded-xl border p-2.5', roleBorder)}>
                    <div className='flex items-center justify-between gap-2'>
                      <div className='flex items-center gap-1.5'>
                        <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold', roleBadge)}>
                          {zh ? ROLE_LABEL_ZH[g.role] : ROLE_LABEL_EN[g.role]}
                        </span>
                        <span className='text-xs font-bold text-white'>{g.name}</span>
                      </div>
                      <span className='text-[11px] text-slate-300 tabular-nums'>
                        {g.to_next_ms > 0 ? '→ ' + g.to_next_ms + ' ms' : '—'}
                      </span>
                    </div>
                    <div className='mt-2 space-y-1'>
                      {g.servers.map((srv) => (
                        <ForwardServerRow
                          key={srv.name}
                          server={srv}
                          role={g.role}
                          zh={zh}
                          compact
                        />
                      ))}
                    </div>
                  </div>

                  {/* 跳间连接 / 分流选路段 */}
                  {gi < chain.groups.length - 1 && (
                    <div className='my-1.5 flex flex-col items-center'>
                      {chain.routes?.length && chain.route_hop === gi ? (
                        <div className='w-full rounded-xl border border-cyan-400/35 bg-slate-900/80 p-2'>
                          <div className='mb-1.5 flex items-center gap-1 text-[10px] font-semibold text-cyan-300'>
                            <GitBranch className='size-3' />
                            <span>
                              {zh ? '选路策略 · ' : 'Routing · '}
                              {POLICY_LABEL_ZH[chain.route_policy ?? ''] ?? chain.route_policy}
                            </span>
                          </div>
                          <div className='space-y-1'>
                            {chain.routes.map((rt) => {
                              const badge = getRouteBadge(rt, chain.route_policy, zh)
                              return (
                                <div
                                  key={rt.name}
                                  className={cn(
                                    'flex items-center justify-between rounded-lg border px-2 py-1 text-[10.5px] tabular-nums',
                                    badge.rowCls
                                  )}
                                >
                                  <div className='flex min-w-0 items-center gap-1.5'>
                                    <span
                                      className={cn(
                                        'shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold',
                                        badge.cls
                                      )}
                                    >
                                      {badge.label}
                                    </span>
                                    <span className='truncate font-medium'>{rt.name}</span>
                                  </div>
                                  <span className='shrink-0'>
                                    {rt.latency_ms > 0 ? `${rt.latency_ms} ms` : '—'}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className='inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] text-cyan-300 tabular-nums'>
                          <ArrowDown className='size-3' />
                          <span>{g.to_next_ms} ms</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* 手机端选项卡式遥测卡 */}
          <div className='rounded-2xl border border-white/12 bg-slate-950/85 p-3'>
            <div className='mb-2.5 flex items-center gap-1 rounded-lg bg-white/5 p-0.5 text-[11px]'>
              {(
                [
                  ['kpi', zh ? '总览 & 24h' : 'Overview'],
                  ['trend', zh ? '延迟曲线' : 'Latency'],
                  ['traffic', zh ? '7天流量' : 'Traffic'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type='button'
                  onClick={() => setMobileTab(k)}
                  className={cn(
                    'flex-1 rounded-md py-1 font-medium transition-colors',
                    mobileTab === k
                      ? 'bg-cyan-500/25 text-cyan-200'
                      : 'text-slate-400'
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {mobileTab === 'kpi' && (
              <div className='space-y-2.5 tabular-nums'>
                <div className='grid grid-cols-2 gap-2'>
                  <div className='rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                    <div className='text-[10px] text-slate-400'>{zh ? '端到端延迟' : 'E2E'}</div>
                    <div className={cn('text-base font-bold', latencyTone(chain.end_to_end_ms))}>
                      {chain.end_to_end_ms} ms
                    </div>
                  </div>
                  <div className='rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                    <div className='text-[10px] text-slate-400'>{zh ? '丢包 / 抖动' : 'Loss'}</div>
                    <div className='text-base font-bold text-cyan-300'>
                      {chain.loss_pct.toFixed(1)}%
                    </div>
                  </div>
                  <div className='rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                    <div className='text-[10px] text-slate-400'>{zh ? '24h 可用率' : '24h Avail'}</div>
                    <div className='text-base font-bold text-amber-300'>{availText}</div>
                  </div>
                  <div className='rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                    <div className='text-[10px] text-slate-400'>{zh ? '实时速率' : 'Rate'}</div>
                    <div className='truncate text-sm font-bold text-pink-300'>{speedText}</div>
                  </div>
                </div>
                {cells && (
                  <div>
                    <div className='mb-1 flex justify-between text-[10px] text-slate-400'>
                      <span>{zh ? '近 24h 健康条（72格）' : '24h Status (72 blocks)'}</span>
                      <span>{zh ? '现在' : 'Now'}</span>
                    </div>
                    <div className='flex h-3.5 gap-[1.5px]'>
                      {[...cells].map((ch, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            'flex-1 rounded-[1px]',
                            (CELL_STATUS[ch] ?? CELL_STATUS.n).cls
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {mobileTab === 'trend' && <TrendSparkline trend={completeTrend(chain)} zh={zh} compact />}
            {mobileTab === 'traffic' && (
              <GroupTrafficChart traffic={chain.traffic} zh={zh} compact />
            )}
          </div>
        </div>

        {dispatchDrawer}
      </div>
    )
  }

  // 桌面 / iPad 端: 全屏异星工厂像素传送带画布 + 顶部双角浮岛 + 底部可折叠遥测浮坞!
  return (
    <div className='relative h-svh w-full overflow-hidden bg-[#0b101d] text-slate-100'>
      <PixelForwardCanvas
        chain={chain}
        character='cat'
        zh={zh}
        dockCollapsed={dockCollapsed}
        resetSignal={resetSignal}
        onSelectInspect={setInspectSel}
      />

      {/* 左上角悬浮 HUD 浮岛 */}
      <div className='pointer-events-none absolute top-3 left-3 z-20 flex flex-col items-start gap-1.5'>
        <div className='pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-white/12 bg-slate-950/68 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md'>
          {topLeftHud}
        </div>
      </div>

      {/* 右上角悬浮控制浮岛(固定宽度线路调度触发器 + 角色切换 + 重置视角 + 登录, 几十条转发链也绝不撑爆!) */}
      <div className='pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-xl border border-white/12 bg-slate-950/68 p-1.5 text-xs shadow-lg backdrop-blur-md'>
        <div className='inline-flex items-center rounded-lg border border-emerald-400/35 bg-emerald-500/10 p-0.5'>
          {chains.length > 1 && (
            <button
              type='button'
              onClick={() => stepChain(-1)}
              className='inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/10 hover:text-white'
              title={zh ? '上一条转发链' : 'Previous chain'}
            >
              <ChevronLeft className='size-3.5' />
            </button>
          )}
          <button
            type='button'
            onClick={() => setDrawerOpen((v) => !v)}
            className={cn(
              'inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium whitespace-nowrap transition-colors',
              drawerOpen
                ? 'bg-emerald-500/25 text-white'
                : 'text-emerald-100 hover:bg-white/10'
            )}
            title={zh ? '打开全部转发链调度列表（支持搜索与筛选）' : 'Open forward chain list'}
          >
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                healthDotClass(activeSummary.health)
              )}
            />
            <span className='max-w-[120px] truncate md:max-w-[165px]'>
              {chain.name}
            </span>
            <span className='rounded bg-white/10 px-1 py-0.2 text-[10px] text-slate-200 tabular-nums'>
              {activeIdx + 1}/{chains.length}
            </span>
            {healthCounts.issue > 0 && (
              <span className='hidden items-center gap-0.5 rounded bg-rose-500/25 px-1 py-0.2 text-[10px] text-rose-200 tabular-nums md:inline-flex'>
                ⚠{healthCounts.issue}
              </span>
            )}
            <ListFilter className='size-3 shrink-0 text-emerald-300' />
          </button>
          {chains.length > 1 && (
            <button
              type='button'
              onClick={() => stepChain(1)}
              className='inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/10 hover:text-white'
              title={zh ? '下一条转发链' : 'Next chain'}
            >
              <ChevronRight className='size-3.5' />
            </button>
          )}
        </div>

        <button
          type='button'
          onClick={() => setResetSignal((n) => n + 1)}
          className='inline-flex h-7 items-center rounded-lg border border-white/10 bg-white/5 px-2 text-slate-300 transition-colors hover:text-white'
          title={zh ? '重置车间视角' : 'Reset view'}
        >
          <RotateCcw className='size-3' />
        </button>

        {topRightExtra}
      </div>

      {/* 点击车间平台 / 分流器弹出的轻量详情卡 */}
      {inspectSel && inspectBoxStyle && (
        <aside
          className='absolute z-30 rounded-xl border border-cyan-400/45 bg-slate-950/92 p-3 text-xs text-slate-100 shadow-2xl backdrop-blur-xl'
          style={inspectBoxStyle}
        >
          <div className='flex items-center justify-between gap-2 border-b border-white/10 pb-2'>
            <div className='flex min-w-0 items-center gap-1.5'>
              {inspectSel.kind === 'splitter' ? (
                <>
                  <GitBranch className='size-3.5 shrink-0 text-cyan-400' />
                  <h4 className='truncate font-bold text-white'>
                    {zh ? '选路策略 · 候选路线' : 'Route Policy & Paths'}
                  </h4>
                </>
              ) : (
                <>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                      inspectSel.role === 'entry'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : inspectSel.role === 'exit'
                          ? 'bg-pink-500/20 text-pink-300'
                          : 'bg-amber-500/20 text-amber-300'
                    )}
                  >
                    {zh ? ROLE_LABEL_ZH[inspectSel.role] : ROLE_LABEL_EN[inspectSel.role]}
                  </span>
                  <h4 className='truncate font-bold text-white'>{inspectSel.groupName}</h4>
                </>
              )}
            </div>
            <button
              type='button'
              onClick={() => setInspectSel(null)}
              className='rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white'
            >
              <X className='size-3.5' />
            </button>
          </div>

          {inspectSel.kind === 'splitter' ? (
            <div className='mt-2 space-y-1.5 tabular-nums'>
              <div className='text-[10.5px] text-slate-400'>
                {POLICY_LABEL_ZH[inspectSel.policy] ?? inspectSel.policy}
                {inspectSel.failoverMs ? ` · 阈值 ${inspectSel.failoverMs}ms` : ''}
              </div>
              {inspectSel.routes.map((rt) => {
                const badge = getRouteBadge(rt, inspectSel.policy, zh)
                return (
                  <div
                    key={rt.name}
                    className={cn('rounded-lg border px-2 py-1.5', badge.rowCls)}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <div className='flex items-center gap-1.5'>
                        <span
                          className={cn(
                            'shrink-0 rounded px-1 py-0.5 text-[9px] font-bold',
                            badge.cls
                          )}
                        >
                          {badge.label}
                        </span>
                        <span className='font-semibold text-white'>{rt.name}</span>
                      </div>
                      <span className={cn('font-semibold', latencyTone(rt.latency_ms))}>
                        {rt.latency_ms > 0 ? `${rt.latency_ms} ms` : '—'}
                      </span>
                    </div>
                    <div className='mt-1 flex items-center justify-between text-[10px] text-slate-400'>
                      <span>
                        {rt.via.length ? `经 ${rt.via.join(' → ')}` : zh ? '直连下一组' : 'Direct'}
                      </span>
                      {rt.loss_pct > 0 && (
                        <span className='text-rose-400'>丢 {rt.loss_pct}%</span>
                      )}
                    </div>
                    {rt.selected_by && rt.selected_by.length > 0 && (
                      <div className='mt-1 truncate text-[9.5px] text-cyan-300'>
                        {zh ? '入口在走：' : 'By: '}
                        {rt.selected_by.join('、')}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className='mt-2 space-y-1.5 tabular-nums'>
              <div className='flex items-center justify-between text-[10.5px] text-slate-400'>
                <span>{zh ? '本组 → 下一跳均延迟' : 'Avg to next'}</span>
                <span className={cn('font-semibold', latencyTone(inspectSel.toNextMs))}>
                  {inspectSel.toNextMs > 0 ? `${inspectSel.toNextMs} ms` : '—'}
                </span>
              </div>
              {inspectSel.servers.map((srv) => (
                <ForwardServerRow
                  key={srv.name}
                  server={srv}
                  role={inspectSel.role}
                  inferred={inspectSel.isInferredMid}
                  zh={zh}
                />
              ))}
            </div>
          )}
        </aside>
      )}

      {/* 底部可折叠深空玻璃遥测浮坞(KPI + 72格 24h 健康条 + 延迟曲线 + 7天分组堆叠流量!) */}
      <div className='pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center'>
        <section
          className={cn(
            'pointer-events-auto relative rounded-2xl border border-cyan-400/25 bg-slate-950/84 shadow-2xl backdrop-blur-xl',
            dockCollapsed ? 'w-auto max-w-[760px]' : 'w-full max-w-[1380px]'
          )}
        >
          {dockCollapsed ? (
            <div className='flex items-center justify-between gap-4 px-4 py-2 text-xs tabular-nums'>
              <div className='flex flex-wrap items-center gap-3'>
                <span className='font-bold text-white'>{chain.name}</span>
                <span className={cn('font-semibold', latencyTone(chain.end_to_end_ms))}>
                  {zh ? '端到端' : 'E2E'} {chain.end_to_end_ms} ms
                </span>
                <span className='text-cyan-300'>
                  {zh ? '丢包' : 'Loss'} {chain.loss_pct.toFixed(1)}%
                </span>
                <span className='text-amber-300'>
                  24h {availText}
                </span>
                <span className='hidden text-pink-300 md:inline'>{speedText}</span>
              </div>
              <button
                type='button'
                onClick={() => setDockCollapsed(false)}
                className='inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition-colors hover:bg-cyan-500/25'
              >
                <ChevronUp className='size-3.5' />
                <span>{zh ? '展开遥测面板' : 'Expand Dock'}</span>
              </button>
            </div>
          ) : (
            <div className='relative px-4 py-3'>
              <button
                type='button'
                onClick={() => setDockCollapsed(true)}
                className='absolute -top-3.5 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-cyan-400/35 bg-slate-950/95 px-3 py-0.5 text-[10px] font-medium text-cyan-200 shadow-md transition-colors hover:border-cyan-300 hover:bg-slate-900 hover:text-white'
              >
                <ChevronDown className='size-3' />
                <span>{zh ? '收起遥测' : 'Hide Dock'}</span>
              </button>

              <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
                {/* 左列: 4 KPI + 72格 24h 健康条 */}
                <div className='flex flex-col justify-between gap-2.5 lg:col-span-5'>
                  <div className='grid grid-cols-4 gap-2 tabular-nums'>
                    <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                      <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                        <Activity className='size-3 text-emerald-400' />
                        {zh ? '端到端' : 'E2E'}
                      </div>
                      <div className={cn('mt-0.5 text-base font-bold', latencyTone(chain.end_to_end_ms))}>
                        {chain.end_to_end_ms}
                        <span className='ml-0.5 text-[10px] font-normal text-slate-400'>ms</span>
                      </div>
                    </div>

                    <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                      <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                        <Gauge className='size-3 text-cyan-400' />
                        {zh ? '丢包/抖动' : 'Loss'}
                      </div>
                      <div className='mt-0.5 text-base font-bold text-cyan-300'>
                        {chain.loss_pct.toFixed(1)}%
                        {chain.jitter_ms != null && (
                          <span className='ml-1 text-[9.5px] font-normal text-slate-400'>
                            ±{chain.jitter_ms.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                      <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                        <ShieldCheck className='size-3 text-amber-400' />
                        {zh ? '24h可用' : '24h'}
                      </div>
                      <div className='mt-0.5 text-base font-bold text-amber-300'>
                        {availText}
                      </div>
                    </div>

                    <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                      <div className='text-[10px] text-slate-400'>
                        {zh ? '实时带宽' : 'Bandwidth'}
                      </div>
                      <div className='mt-0.5 truncate text-sm font-bold text-pink-300'>
                        {speedText}
                      </div>
                    </div>
                  </div>

                  {/* 72 格 24 小时健康状态条 */}
                  {cells && (
                    <div>
                      <div className='mb-1 flex items-center justify-between text-[10px] text-slate-400 tabular-nums'>
                        <span>
                          {zh ? '链路状态（24 小时 / 72 格）' : 'Link Status (24h / 72 cells)'}
                        </span>
                        <span className='text-slate-200'>
                          {hoverCell !== null
                            ? `${fmtCellAgo(cells.length - 1 - hoverCell, zh)} · ${
                                (CELL_STATUS[cells[hoverCell]] ?? CELL_STATUS.n)[
                                  zh ? 'labelZh' : 'labelEn'
                                ]
                              }`
                            : zh
                              ? '悬停查看时段状态'
                              : 'Hover cell for details'}
                        </span>
                      </div>
                      <div
                        className='flex h-3.5 gap-[1.5px]'
                        onPointerLeave={() => setHoverCell(null)}
                      >
                        {[...cells].map((ch, idx) => (
                          <span
                            key={idx}
                            onPointerEnter={() => setHoverCell(idx)}
                            className={cn(
                              'flex-1 rounded-[1.5px] transition-transform',
                              (CELL_STATUS[ch] ?? CELL_STATUS.n).cls,
                              hoverCell === idx && 'scale-y-125 ring-1 ring-white'
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 中列: 端到端延迟曲线 */}
                <div className='border-white/10 lg:col-span-4 lg:border-l lg:pl-4'>
                  <TrendSparkline trend={completeTrend(chain)} zh={zh} />
                </div>

                {/* 右列: 近 7 天分组堆叠流量柱状图 */}
                <div className='border-white/10 pr-12 lg:col-span-3 lg:border-l lg:pl-4 lg:pr-0'>
                  <GroupTrafficChart traffic={chain.traffic} zh={zh} />
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {dispatchDrawer}
    </div>
  )
}
