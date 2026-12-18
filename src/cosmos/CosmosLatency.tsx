// 深空星海主题的「延迟与丢包」面板，以及历史接口的取数和面板外框。
// 节点详情页（CosmosNode）和网络质量页（CosmosQuality）共用。
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Globe } from 'lucide-react'
import type { ProbePingSeries, ProbeServer } from '../types'
import { probeBucketLabel, probeRangeBucketSec, type ProbeRange } from '../probe-ranges'
import { historyPingSeries, isIpv6Ping } from '../ping-groups'
import { InteractiveChart } from './InteractiveChart'
import { SlidingPillGroup } from './SlidingPillGroup'
import { LINE_COLORS, useSeriesPalette } from './seriesPalette'
import { bucketTimes, latencyStats, latencyTone, ribbonGrade } from './cosmos-model'

type PingPayload = { success: boolean; generated_at?: number; bucket_sec?: number; series?: ProbePingSeries; all_series?: ProbePingSeries[] }
export type History<T> = { data?: T; loading: boolean; error: boolean }
const MAX_COMPARE = 6

/** 主控的历史接口；切换服务器、时间范围或指标时重新取，上一次没回来的请求直接作废。重新取的时候先留着旧数据，图不闪 */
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

export function Panel({ icon, title, meta, actions, className = '', children }: { icon: ReactNode; title: string; meta?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return <section className={`aura-panel ${className}`}>
    <div className="aura-panel-head">
      <div className="aura-panel-title"><span className="aura-title-ico">{icon}</span><span>{title}</span>{meta && <span className="aura-panel-meta">{meta}</span>}</div>
      {actions}
    </div>
    {children}
  </section>
}

export function ChartNote({ state, empty }: { state: History<unknown>; empty: boolean }) {
  const text = state.loading && empty ? '正在加载历史数据…' : state.error ? '历史数据暂不可用，换一个时间范围再试' : empty ? '这个时间范围内还没有记录' : ''
  return text ? <div className="aura-net-empty tone-muted" role="status">{text}</div> : null
}

export function RangePills({ range, setRange, options, label }: { range: ProbeRange; setRange: (range: ProbeRange) => void; options: { key: ProbeRange; label: string }[]; label: string }) {
  return <SlidingPillGroup activeKey={range} className="aura-pills aura-node-range-pills" role="radiogroup" ariaLabel={label}>
    {options.map((item) => <button key={item.key} type="button" role="radio" aria-checked={item.key === range} className={`aura-pill-btn ${item.key === range ? 'is-active' : ''}`} onClick={() => setRange(item.key)}>{item.key}</button>)}
  </SlidingPillGroup>
}

/**
 * 一台服务器的「延迟与丢包」面板：历史曲线、各线路的统计和监控目标。
 * 节点详情页的「节点网络」页签和网络质量页的展开行共用；extra 是放在指标按钮前面的附加操作。
 */
export function LatencyPanel({ server, index, range, setRange, options, className = '', extra }: {
  server: ProbeServer; index: number; range: ProbeRange; setRange: (range: ProbeRange) => void; options: { key: ProbeRange; label: string }[]; className?: string; extra?: ReactNode
}) {
  const ping = useSeries<PingPayload>(index, range, 'ping', true)
  const [metric, setMetric] = useState<'latency' | 'loss'>('latency')
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => { setSelected([]) }, [index])
  const lines = useMemo(() => ping.data ? historyPingSeries(ping.data.series, ping.data.all_series, '综合') : [], [ping.data])
  const key = (line: ProbePingSeries) => line.key || line.label
  const targets = useMemo(() => lines.filter((line) => line.key !== '__avg__' && !/^__/.test(line.key || '')), [lines])
  const average = lines.find((line) => line.key === '__avg__')
  const valid = selected.filter((id) => targets.some((line) => key(line) === id))
  // 没选目标时看总览：综合线 + 前几条线路
  const shown = valid.length ? targets.filter((line) => valid.includes(key(line))) : [...(average ? [average] : []), ...targets.slice(0, average ? 3 : 4)]
  const colors = useSeriesPalette(`${index}`, shown.map(key))
  const bucket = ping.data?.bucket_sec || probeRangeBucketSec(range)
  const length = Math.max(0, ...lines.map((line) => line.buckets.length))
  const times = useMemo(() => bucketTimes(length, ping.data?.generated_at ?? Math.floor(Date.now() / 1000), bucket), [length, ping.data?.generated_at, bucket])
  const pad = (values: (number | null)[]) => [...Array.from({ length: length - values.length }, () => null), ...values]
  const series = shown.map((line) => ({
    id: key(line), label: line.label, color: colors.get(key(line)) || LINE_COLORS[0],
    data: pad(line.buckets.map((item) => { const value = metric === 'latency' ? item.ms : item.loss; return typeof value === 'number' && value >= 0 ? value : null })),
  }))
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length >= MAX_COMPARE ? current : [...current, id])
  const empty = !lines.length
  const live = new Map((server.ping || []).map((item) => [item.key || item.label, item]))

  return <Panel icon={<Globe size={13} className="tone-gold" />} title="延迟与丢包" className={`cz-net-panel ${className}`} meta={`每点 ${probeBucketLabel(bucket)}`}
      actions={<div className="aura-net-controls">
        {extra}
        <SlidingPillGroup activeKey={metric} className="aura-pills aura-net-ctl-metric" role="radiogroup" ariaLabel="指标">
          <button type="button" role="radio" aria-checked={metric === 'latency'} className={`aura-pill-btn ${metric === 'latency' ? 'is-active' : ''}`} onClick={() => setMetric('latency')}>延迟</button>
          <button type="button" role="radio" aria-checked={metric === 'loss'} className={`aura-pill-btn ${metric === 'loss' ? 'is-active' : ''}`} onClick={() => setMetric('loss')}>丢包</button>
        </SlidingPillGroup>
        <span className="aura-net-ctl-sep" aria-hidden="true" />
        <RangePills range={range} setRange={setRange} options={options} label="历史时间范围" />
      </div>}>
      <ChartNote state={ping} empty={empty} />
      {!empty && <div className="aura-node-nq-workspace" aria-busy={ping.loading}>
        <div className="aura-node-nq-main">
          <div className="cz-chart-cell">
            <InteractiveChart series={series} timestamps={times} selectionKey={`${index}:${range}:${metric}`} selectedSeriesIds={valid} tooltipLimit={6} timeScale
              formatVal={(value) => metric === 'latency' ? `${value.toFixed(value < 10 ? 1 : 0)} ms` : `${value.toFixed(1)} %`} minScale={metric === 'loss' ? 5 : 20}
              yExponent={metric === 'latency' ? 0.7 : 1} emptyState={<div className="aura-net-empty tone-muted">选中的线路在这个时间范围内没有记录</div>} />
          </div>
          <div className="aura-node-net-stats"><div className="aura-net-stats-row">
            {shown.map((line) => {
              const stats = latencyStats(line.buckets)
              return <div key={key(line)} className="aura-net-stat">
                <span className="aura-net-stat-label" title={line.label}><span className="aura-net-stat-name" style={{ color: colors.get(key(line)) }}>{line.label}</span><span className="aura-net-stat-tag">{metric === 'latency' ? 'P95' : '丢包'}</span></span>
                <strong className={metric === 'latency' ? `tone-${latencyTone(stats.p95)}` : stats.loss !== undefined && stats.loss >= 3 ? 'tone-warn' : ''}>
                  {metric === 'latency' ? stats.p95 === undefined ? '—' : `${stats.p95.toFixed(0)} ms` : stats.loss === undefined ? '—' : `${stats.loss.toFixed(1)} %`}
                </strong>
              </div>
            })}
          </div></div>
        </div>
        <div className="aura-node-nq-targets-section">
          <div className="aura-node-nq-side-head">
            <span>监控目标 ({targets.length})</span>
            <div className="aura-node-nq-side-btns"><button type="button" className={`aura-mini-chip ${valid.length ? '' : 'is-active'}`} aria-pressed={!valid.length} onClick={() => setSelected([])}>总览</button></div>
          </div>
          <div className="aura-node-nq-target-grid">
            {targets.map((line) => {
              const id = key(line)
              const active = valid.includes(id)
              const now = live.get(id)
              const ms = now?.current_ms ?? line.current_ms, loss = now?.loss_pct ?? line.loss_pct
              const stats = latencyStats(line.buckets)
              const recent = line.buckets.slice(-24)
              const atLimit = !active && valid.length >= MAX_COMPARE
              return <button key={id} type="button" className={`aura-node-nq-target-card ${active ? 'is-active' : ''}`} aria-pressed={active} disabled={atLimit}
                title={atLimit ? `最多同时对比 ${MAX_COMPARE} 个目标` : active ? `${line.label} · 点击取消对比` : `${line.label} · 点击加入对比（最多 ${MAX_COMPARE} 个）`} onClick={() => toggle(id)}>
                <div className="aura-node-nq-trow-top">
                  <span className="aura-node-nq-tname-wrap">
                    <span className={`aura-nq-target-dot ${active ? 'is-active' : ''}`} style={active ? { color: colors.get(id) } : undefined} aria-hidden="true" />
                    <span className="aura-nq-target-name">{line.label}</span>
                    {isIpv6Ping(line) && <span className="aura-nq-proto-tag">IPv6</span>}
                  </span>
                  <strong className={`cz-target-ms tone-${metric === 'latency' ? latencyTone(ms) : loss >= 3 ? 'warn' : 'good'}`}>
                    {metric === 'latency' ? ms >= 0 ? `${ms.toFixed(0)} ms` : '超时' : loss >= 0 ? `${loss.toFixed(1)} %` : '—'}
                  </strong>
                </div>
                <div className="aura-node-nq-trow-bot">
                  <span className="aura-node-nq-tmeta">丢包 {loss >= 0 ? `${loss.toFixed(1)} %` : '—'}{stats.jitter !== undefined ? ` · 抖动 ${stats.jitter.toFixed(1)} ms` : ''}</span>
                  {recent.length > 0 && <span className="aura-node-nq-mini24" aria-hidden="true">
                    {recent.map((item, slot) => { const grade = ribbonGrade(item); return <span key={slot} className={`aura-node-nq-mini24-bar ${grade === 'missing' ? '' : grade === 'bad' ? 'is-bad' : grade === 'warn' ? 'is-warn' : 'is-good'}`} /> })}
                  </span>}
                </div>
              </button>
            })}
          </div>
        </div>
      </div>}
    </Panel>
}
