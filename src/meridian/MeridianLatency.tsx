// 子午线主题的「延迟与丢包」：一台服务器各探测点的历史曲线。详情抽屉和网络质量页的展开行共用。
import { useEffect, useMemo, useState } from 'react'
import type { ProbePingSeries, ProbeServer } from '../types'
import { probeBucketLabel, probeRangeBucketSec, type ProbeRange, type ProbeRangeOption } from '../probe-ranges'
import { historyPingSeries, isIpv6Ping } from '../ping-groups'
import { useSeries } from '../use-series'
import { bucketTimes, latencyStats, latencyTone } from '../cosmos/cosmos-model'
import { MeridianChart } from './MeridianChart'
import { Segmented } from './meridian-ui'

type PingPayload = { success: boolean; generated_at?: number; bucket_sec?: number; series?: ProbePingSeries; all_series?: ProbePingSeries[] }
const MAX_COMPARE = 6
const LINE_VARS = ['var(--md-line-1)', 'var(--md-line-2)', 'var(--md-line-3)', 'var(--md-line-4)', 'var(--md-line-5)', 'var(--md-line-6)']

export function RangePills({ range, setRange, options }: { range: ProbeRange; setRange: (range: ProbeRange) => void; options: ProbeRangeOption[] }) {
  return <Segmented label="历史时间范围" value={range} onChange={setRange} options={options.map((item) => ({ key: item.key, label: item.key.replace(/^(\d+)/, '$1 '), title: item.label }))} />
}

export function historyNote(loading: boolean, error: boolean, empty: boolean): string {
  return loading && empty ? '正在加载历史数据…' : error ? '历史数据暂不可用，换一个时间范围再试' : empty ? '这个时间范围内还没有记录' : ''
}

export function MeridianLatency({ server, index, range, initialTarget, showLoss }: { initialTarget?: string; showLoss?: boolean; server: ProbeServer; index: number; range: ProbeRange }) {
  const ping = useSeries<PingPayload>(index, range, 'ping', true)
  const [metric, setMetric] = useState<'latency' | 'loss'>(showLoss ? 'loss' : 'latency')
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => { setSelected(initialTarget ? [initialTarget] : []) }, [index, initialTarget])
  const lines = useMemo(() => ping.data ? historyPingSeries(ping.data.series, ping.data.all_series, '综合') : [], [ping.data])
  const key = (line: ProbePingSeries) => line.key || line.label
  const targets = useMemo(() => lines.filter((line) => !/^__/.test(line.key || '')), [lines])
  const average = lines.find((line) => line.key === '__avg__')
  const valid = selected.filter((id) => targets.some((line) => key(line) === id))
  // 没选探测点时看总览：综合线 + 前几条线路
  const shown = valid.length ? targets.filter((line) => valid.includes(key(line))) : [...(average ? [average] : []), ...targets.slice(0, average ? 3 : 4)]
  const bucket = ping.data?.bucket_sec || probeRangeBucketSec(range)
  const length = Math.max(0, ...lines.map((line) => line.buckets.length))
  const times = useMemo(() => bucketTimes(length, ping.data?.generated_at ?? Math.floor(Date.now() / 1000), bucket), [length, ping.data?.generated_at, bucket])
  const pad = (values: (number | null)[]) => [...Array.from({ length: length - values.length }, () => null), ...values]
  const series = shown.map((line, slot) => ({
    label: line.label, color: LINE_VARS[slot % LINE_VARS.length], area: shown.length === 1,
    data: pad(line.buckets.map((item) => { const value = metric === 'latency' ? item.ms : item.loss; return typeof value === 'number' && value >= 0 ? value : null })),
  }))
  const colorOf = new Map(shown.map((line, slot) => [key(line), LINE_VARS[slot % LINE_VARS.length]]))
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length >= MAX_COMPARE ? current : [...current, id])
  const live = new Map((server.ping || []).map((item) => [item.key || item.label, item]))
  const note = historyNote(ping.loading, ping.error, !lines.length)

  return <div className="md-latency" aria-busy={ping.loading}>
    <div className="md-latency-bar">
      <Segmented label="指标" value={metric} onChange={setMetric} options={[{ key: 'latency', label: '延迟' }, { key: 'loss', label: '丢包' }]} />
      <span className="md-muted">每点 {probeBucketLabel(bucket)}</span>
    </div>
    {note ? <p className="md-empty" role="status">{note}</p> : <>
      <MeridianChart series={series} times={times} height={170} max={metric === 'loss' ? Math.max(5, ...series.flatMap((item) => item.data.map((value) => value ?? 0))) : undefined}
        format={(value) => metric === 'latency' ? `${value.toFixed(value < 10 ? 1 : 0)} ms` : `${value.toFixed(1)}%`} empty="选中的探测点在这个时间范围内没有记录" />
      <div className="md-targets">
        <button type="button" className={`md-target ${valid.length ? '' : 'is-active'}`} aria-pressed={!valid.length} onClick={() => setSelected([])}><b>总览</b><span>综合 + 前几条</span></button>
        {targets.map((line) => {
          const id = key(line)
          const active = valid.includes(id)
          const now = live.get(id)
          const ms = now?.current_ms ?? line.current_ms, loss = now?.loss_pct ?? line.loss_pct
          const stats = latencyStats(line.buckets)
          const atLimit = !active && valid.length >= MAX_COMPARE
          return <button key={id} type="button" className={`md-target ${active ? 'is-active' : ''}`} aria-pressed={active} disabled={atLimit}
            title={atLimit ? `最多同时对比 ${MAX_COMPARE} 个探测点` : `${line.label} · 点击${active ? '取消' : '加入'}对比`} onClick={() => toggle(id)}>
            <b><i style={{ background: colorOf.get(id) || 'var(--md-line-soft)' }} aria-hidden="true" />{line.label}{isIpv6Ping(line) && <em>IPv6</em>}</b>
            <span className={`is-${ms >= 0 ? latencyTone(ms) : 'bad'}`}>{ms >= 0 ? `${ms.toFixed(0)} ms` : '超时'} · 丢包 {loss >= 0 ? `${loss.toFixed(1)}%` : '—'}{stats.jitter !== undefined ? ` · 抖动 ${stats.jitter.toFixed(1)}` : ''}</span>
          </button>
        })}
      </div>
    </>}
  </div>
}
