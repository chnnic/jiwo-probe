import { useId, useMemo, useState, type PointerEvent } from 'react'
import { Activity, ChevronDown, RotateCcw } from 'lucide-react'
import type { ProbeBucket, ProbePingSeries } from '../types'
import type { ReturnRouteLine } from '../return-routes'
import type { CardTrendHistory } from '../charts/PingTrendDialog'
import { useCardPingControls } from '../CardPingGroups'
import { useProbe } from '../use-probe'
import { TrendDialog } from '../deferred'
import { latencyTone } from '../cosmos/cosmos-model'
import { detailHistory, latencyText, lossLevel, lossText, matchedRoute, pingWindow, plotPing, uniqueV6Rows } from './ping-trends'
import { usePingHistory } from './use-ping-history'

type Mode = 'latency' | 'loss'
type Trend = { key: string; label: string; mode: Mode; history: CardTrendHistory }
type Frame = ReturnType<typeof pingWindow>
export type Pick = { index: number; slot: number }

function clock(time: number) {
  const date = new Date(time)
  return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
}

export function Axis({ times, bucketSec }: { times: number[]; bucketSec: number }) {
  if (!times.length) return null
  const end = times[times.length - 1]
  const start = end - times.length * bucketSec * 1000
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const tick = (time: number) => {
    const date = new Date(time)
    if (new Date(end).toDateString() !== today.toDateString()) return `${date.getMonth() + 1}/${date.getDate()} ${clock(time)}`
    if (new Date(start).toDateString() === yesterday.toDateString()) return (time === end ? '今日 ' : '昨日 ') + clock(time)
    return clock(time)
  }
  return <div className="st-net-axis" aria-hidden="true">
    <span>{tick(start)}</span>
    <span>{clock((start + end) / 2)}</span>
    <span>{tick(end)}</span>
  </div>
}

export function RemainingRoutes({ lines }: { lines: ReturnRouteLine[] }) {
  if (!lines.length) return null
  return <div className="st-routes">
    {lines.map(line => <span key={line.carrier} title={line.title}>{line.label}
      {line.known && <b data-premium={line.premium}>{line.routeType}{line.same ? ' 4·6' : ''}</b>}
      {line.v6 && !line.same && <b data-premium={line.v6.premium}>v6 {line.v6.routeType}</b>}
      {!line.known && !line.v6 && <b>未知</b>}
    </span>)}
  </div>
}

/** 一条线路的延迟曲线加丢包柱；转发链卡片的端到端走势也用它 */
export function Pair({ row, times, label, open, index, pick, onPick, configured }: {
  row: (ProbeBucket | undefined)[]; times: number[]; label: string; open: (mode: Mode) => void
  index: number; pick?: Pick; onPick: (picked?: Pick) => void; configured: boolean
}) {
  const uid = useId()
  const plot = useMemo(() => plotPing(row), [row])
  if (!plot.hasSamples) return <div className="st-net-missing">{configured ? '暂无该线路历史' : '暂无探测目标'}</div>
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    const slot = Math.max(0, Math.min(row.length - 1, Math.floor((event.clientX - rect.left) / rect.width * row.length)))
    if (pick?.index !== index || pick.slot !== slot) onPick({ index, slot })
  }
  const slot = pick && pick.slot < row.length ? pick.slot : undefined
  const left = slot === undefined ? 0 : (slot + .5) / row.length * 100
  const b = slot === undefined ? undefined : row[slot]
  return <div className="st-net-pair" onPointerMove={move} onPointerLeave={() => onPick()}>
    <button type="button" className="st-net-latency" aria-label={label + ' 延迟趋势'} onClick={() => open('latency')}>
      <svg viewBox="0 0 360 32" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={uid} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
            <stop stopColor="currentColor" stopOpacity=".19" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
          </linearGradient>
        </defs>
        <path d={plot.area} fill={'url(#' + uid + ')'} />
        <path d={plot.line} fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <path d={plot.timeouts} stroke="var(--md-bad-fill)" strokeWidth="2.4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {plot.peak !== undefined
        ? <span className="st-net-peak" style={{ left: plot.peakX * 100 + '%' }} data-left={plot.peakX > .5}>
            <i />峰值 {latencyText(plot.peak)}
          </span>
        : <span className="st-net-timeout" data-timeout={!!plot.timeouts}>{plot.timeouts ? '探测超时' : '暂无延迟数据'}</span>}
    </button>
    <button type="button" className="st-net-loss" aria-label={label + ' 丢包率趋势'} onClick={() => open('loss')}>
      <svg viewBox="0 0 360 16" preserveAspectRatio="none" aria-hidden="true">
        {Object.entries(plot.bars).map(([level, path]) => path && <path key={level} data-loss={level} d={path} />)}
      </svg>
    </button>
    {slot !== undefined && <i className="st-net-guide" style={{ left: left + '%' }} />}
    {slot !== undefined && pick?.index === index &&
      <span className="st-net-tip" style={{ left: left + '%' }} data-left={left > 50}>
        {clock(times[slot])} · {latencyText(b?.ms, b?.loss)} · {lossText(b?.loss)}
      </span>}
  </div>
}

export function StarTideNetwork({ serverIndex, serverName, ping: snapshot, routes }: {
  serverIndex: number; serverName?: string; ping: ProbePingSeries[]; routes: ReturnRouteLine[]
}) {
  const { data, updatedAt } = useProbe()
  const ping = useMemo(() => snapshot.map(line => {
    if (!Array.isArray(line.buckets)) return { ...line, buckets: [] }
    return line.buckets.length > 12 ? { ...line, buckets: line.buckets.slice(-12) } : line
  }), [snapshot])
  const { shown: groups, name, v6, targetLabel, familySwitch, overrides, update } = useCardPingControls({ serverIndex, serverName, ping })
  const shown = useMemo(() => v6 ? uniqueV6Rows(groups) : groups, [v6, groups])
  const { ref, history } = usePingHistory(serverIndex, name)
  const [trend, setTrend] = useState<Trend>()
  const [pick, setPick] = useState<Pick>()
  const frame = useMemo(() => pingWindow(shown.map(group => group.target), history, updatedAt ?? Date.now()), [shown, history, updatedAt])
  const matched = shown.map(group => matchedRoute(group.target, routes, data?.tri_isp))
  const remaining = routes.filter(line => !matched.some(item => item?.line === line))
  return <>
    <div className="st-net card-ping-groups" ref={ref} data-group-count={shown.length}>
      <header className="st-net-header">
        <h3 title={frame.useHistory ? '按主控历史记录显示' : '24 小时历史尚不可用，显示当前快照的实际范围'}>
          网络质量 <span>· {frame.label}</span>
        </h3>
        <div className="st-net-key" title="丢包率大于 0% 时，低于 1% 为黄色，1% 至不足 5% 为橙色，5% 及以上为红色">
          <Activity size={13} aria-hidden="true" />延迟
          <i aria-hidden="true" />丢包
        </div>
        {overrides.some(Boolean) && <button type="button" className="st-net-reset" title="恢复后台默认目标" aria-label={name + ' 恢复后台默认目标'}
          onClick={() => update([])}><RotateCcw size={13} /></button>}
        {familySwitch}
      </header>
      {shown.map((group, index) => {
        const target = group.target
        const current = target?.series
        const ms = current?.current_ms, loss = current?.loss_pct
        const latency = latencyText(ms, loss)
        const route = matched[index]
        const label = group.label || '未配置'
        const full = name + ' 第 ' + (index + 1) + ' 组 ' + label
        const open = (mode: Mode) => {
          if (!target || !current) return
          setTrend({ key: target.key, label, mode, history: detailHistory(target.key, ping, history, updatedAt ?? Date.now()) })
        }
        return <section key={index} className="st-net-line" data-target={target?.key} data-fallback={group.fallback} aria-label={full}>
          <div className="st-net-row">
            <div className="st-net-name">
              <span className="st-net-target" title={label}>
                <b>{v6 ? label.replace(/\s+IPv6$/i, '') : label}</b>
                {!v6 && <><ChevronDown size={12} aria-hidden="true" />{targetLabel(group, index)}</>}
              </span>
              {route && <span className="st-net-route" title={route.line.label + '回程 · ' + route.line.title}>
                <b data-premium={route.premium}>{route.type}</b>
                {route.line.same && <small>4·6</small>}
              </span>}
            </div>
            <button type="button" className="st-net-current" disabled={!current} data-latency={latency === '超时' ? 'bad' : latencyTone(ms)}
              aria-label={full + ' 当前延迟 ' + latency} onClick={() => open('latency')}>{latency}</button>
            <button type="button" className="st-net-current" disabled={!current} data-loss={lossLevel(loss)}
              aria-label={full + ' 当前丢包率 ' + lossText(loss)} onClick={() => open('loss')}>{lossText(loss)}</button>
          </div>
          <Pair row={frame.rows[index]} times={frame.times} index={index} label={full} open={open} configured={!!current} pick={pick} onPick={setPick} />
        </section>
      })}
      {frame.label !== '暂无历史' && <Axis {...frame} />}
    </div>
    <RemainingRoutes lines={remaining} />
    {trend && <TrendDialog serverIndex={serverIndex} initial={ping} targetKey={trend.key} cardTarget={trend.key}
      title={trend.label} mode={trend.mode} preloaded={trend.history} close={() => setTrend(undefined)} />}
  </>
}
