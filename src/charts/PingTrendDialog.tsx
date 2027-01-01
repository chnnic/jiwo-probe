import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MoveHorizontal, ZoomIn, ZoomOut } from 'lucide-react'
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ProbePingSeries } from '../types'
import { PING_IPV6_AVERAGE, historyPingSeries, inPingChartGroup, isIpv6Ping, isPingAverage, pingTargetOptions, type PingChartGroup } from '../ping-groups'
import { useProbeRange } from '../use-probe-range'
import { probeBucketLabel, probeRangeBucketSec } from '../probe-ranges'
import { formatAxisDateTime, lossScale, formatLossTick } from '../server-format'
import { HorizontalChart } from './HorizontalChart'

const colors = ['#8b5cf6', '#0ea5e9', '#22c55e', '#f59e0b', '#ef4444', '#ec4899']

export type CardTrendHistory = { range: '24h' | '6h' | '1h'; series: ProbePingSeries[]; generatedAt: number; bucketSec: number }

export function TrendDialog({ serverIndex, initial, targetKey, cardTarget, title, mode, close, preloaded }: {
  serverIndex: number; initial: ProbePingSeries[]; targetKey: string; cardTarget?: string
  title: string; mode: 'latency' | 'loss'; close: () => void; preloaded?: CardTrendHistory
}) {
  const { range, setRange, options: ranges } = useProbeRange(preloaded?.range)
  const [group, chooseGroup] = useState<PingChartGroup>(cardTarget === '__avg_cn__' ? 'cn' : cardTarget === '__avg_intl__' ? 'idc' : cardTarget === PING_IPV6_AVERAGE.key ? 'v6' : 'all')
  // 从双趋势图点进来先单独看这一条，可用图例叠加其他目标。
  const [hiddenOverride, setHidden] = useState<Set<string> | undefined>(() => preloaded ? undefined : new Set())
  const setGroup = (next: PingChartGroup) => {
    if (preloaded && group !== next) setHidden(new Set())
    chooseGroup(next)
  }
  const [series, setSeries] = useState<ProbePingSeries[]>(preloaded?.series ?? initial)
  const [loading, setLoading] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [isFit, setIsFit] = useState(true)
  const chartRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const trigger = document.activeElement as HTMLElement | null
    dialog.showModal()
    return () => {
      dialog.close()
      trigger?.focus({ preventScroll: true })
    }
  }, [])
  const [timeMeta, setTimeMeta] = useState({
    generatedAt: preloaded?.generatedAt ?? Math.floor(Date.now() / 1000),
    bucketSec: preloaded?.bucketSec ?? 300,
  })

  const hasIpv6 = series.some(isIpv6Ping)
  const groupSeries = useMemo(() => {
    if (cardTarget) {
      // 卡片指定的范围平均由真实线路重新计算，切换时间范围后也不退回全部平均。
      const averageKey = group === 'cn' ? '__avg_cn__' : group === 'idc' ? '__avg_intl__' : group === 'v6' ? PING_IPV6_AVERAGE.key : '__avg__'
      if (preloaded && series.length === 1 && series[0].key === averageKey) return [{ item: series[0], index: 0 }]
      return pingTargetOptions(series).filter(option => option.series && (option.key === averageKey || (!isPingAverage(option.key) && inPingChartGroup(option.series, group))))
        .map((option, index) => ({ item: option.series!, index }))
    }
    return series.map((item, index) => ({ item, index })).filter(({ item }) => inPingChartGroup(item, group))
  }, [series, group, cardTarget, preloaded])
  const hidden = useMemo(() => hiddenOverride ?? new Set(groupSeries.map(({ item }) => item.key || item.label).filter(key => key !== targetKey)),
    [hiddenOverride, groupSeries, targetKey])
  const displaySeries = useMemo(
    () => groupSeries.filter(({ item }) => !hidden.has(item.key || item.label)),
    [groupSeries, hidden],
  )
  const toggleHidden = (key: string) => {
    setHidden((prev) => {
      const next = new Set(prev ?? hidden)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  useEffect(() => {
    if (preloaded?.range === range) {
      setSeries(preloaded.series)
      setTimeMeta({ generatedAt: preloaded.generatedAt, bucketSec: preloaded.bucketSec })
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setSeries([])
    void fetch(`/api/series?server=${serverIndex}&range=${range}&all=1`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<{
          success: boolean
          series?: ProbePingSeries
          all_series?: ProbePingSeries[]
          generated_at?: number
          bucket_sec?: number
        }>
      })
      .then((payload) => {
        if (controller.signal.aborted) return
        if (payload.success) {
          setSeries(historyPingSeries(payload.series, payload.all_series))
          setTimeMeta({
            generatedAt: payload.generated_at ?? Math.floor(Date.now() / 1000),
            bucketSec: payload.bucket_sec ?? probeRangeBucketSec(range),
          })
        }
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) console.error(error)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [range, serverIndex, preloaded])

  const count = preloaded ? Math.max(0, ...displaySeries.map(({ item }) => item.buckets.length)) : displaySeries[0]?.item.buckets.length || 0
  const rows = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => {
        const ts =
          timeMeta.generatedAt -
          (timeMeta.generatedAt % timeMeta.bucketSec) -
          (count - 1 - index) * timeMeta.bucketSec
        const row: Record<string, string | number | null> = {
          time: formatAxisDateTime(ts, !!preloaded || range === '1h'),
          ts,
        }
        for (const { item } of displaySeries) {
          const bucket = item.buckets[cardTarget ? item.buckets.length - count + index : index]
          const value = mode === 'loss' ? bucket?.loss : bucket?.ms
          row[item.key || item.label] = value !== undefined && value >= 0 ? value : null
        }
        return row
      }),
    [displaySeries, mode, timeMeta, range, cardTarget, count],
  )
  // 只按丢包读数缩放，避免把秒级时间戳当作丢包率。
  const dynamicLossScale = useMemo(() => lossScale(preloaded ? rows.map(({ ts, ...values }) => values) : rows), [rows, preloaded])
  const hasReadings = !preloaded || rows.some(row => displaySeries.some(({ item }) => row[item.key || item.label] != null))
  const timedOut = !hasReadings && mode === 'latency' && displaySeries.some(({ item }) => item.buckets.some(b => b?.ms < 0 && b.loss >= 0))
  const seconds = count * timeMeta.bucketSec
  const requested = parseInt(range, 10) * (range.endsWith('d') ? 86400 : 3600)
  const lineColor = (key: string, index: number) => {
    if (preloaded && key === targetKey) return 'var(--primary)'
    return key === '__avg__' ? 'var(--foreground, #2f2350)' : colors[index % colors.length]
  }
  const fitZoom = () => {
    const el = chartRef.current
    if (!el || !rows.length) return
    const target = el.clientWidth / (rows.length * 82)
    setZoom(Math.max(0.05, Math.min(8, target)))
    setIsFit(true)
  }
  // 每个时间范围默认适应屏幕宽度；用户手动 +/- 后不再自动覆盖（与详情页 PingTrendChart 一致）
  useEffect(() => {
    if (!loading && displaySeries.length) {
      const raf = requestAnimationFrame(fitZoom)
      return () => cancelAnimationFrame(raf)
    }
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, loading])

  const content = (
      <section className="modal" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>
            {title} · {mode === 'loss' ? '丢包率趋势' : '延迟趋势'}
            {preloaded && !loading && seconds > 0 && seconds < requested && <small>实际近 {probeBucketLabel(seconds)}</small>}
          </h2>
          <button aria-label="关闭" onClick={close}>
            ×
          </button>
        </header>
        <div className="ranges">
          {ranges.map((item) => (
            <button type="button" className={range === item.key ? 'active' : ''} onClick={() => setRange(item.key)} key={item.key}>
              {item.label}
            </button>
          ))}
          <span className="ranges-sep" />
          <button type="button" className={group === 'all' ? 'active' : ''} onClick={() => setGroup('all')}>
            全部
          </button>
          <button type="button" className={group === 'cn' ? 'active' : ''} onClick={() => setGroup('cn')}>
            内地
          </button>
          <button type="button" className={group === 'idc' ? 'active' : ''} onClick={() => setGroup('idc')}>
            海外
          </button>
          {hasIpv6 && (
            <button type="button" className={group === 'v6' ? 'active' : ''} onClick={() => setGroup('v6')}>
              IPv6
            </button>
          )}
          <span className="ranges-sep" />
          <button
            type="button"
            className="zoom-btn"
            aria-label="缩小横轴"
            title={`缩小横轴（当前 ${Math.round(zoom * 100)}%）`}
            onClick={() => {
              setZoom((value) => Math.max(0.05, Math.round((value - 0.1) * 10) / 10))
              setIsFit(false)
            }}
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            className={`zoom-btn${isFit ? ' active' : ''}`}
            aria-label="适应屏幕宽度"
            title="适应屏幕宽度"
            onClick={fitZoom}
          >
            <MoveHorizontal size={13} />
          </button>
          <button
            type="button"
            className="zoom-btn"
            aria-label="放大横轴"
            title={`放大横轴（当前 ${Math.round(zoom * 100)}%）`}
            onClick={() => {
              setZoom((value) => Math.min(8, Math.round((value + 0.1) * 10) / 10))
              setIsFit(false)
            }}
          >
            <ZoomIn size={13} />
          </button>
        </div>
        <div className="chart" ref={chartRef}>
          {loading && <div className="loading-overlay">加载中…</div>}
          {!loading && !hasReadings && <div className="chart-empty">
            {timedOut ? '该时段探测超时' : groupSeries.length && !displaySeries.length && hiddenOverride ? '请选择要查看的线路' : '该时段暂无探测数据'}
          </div>}
          {!loading && !preloaded && !displaySeries.length && (
            <div className="chart-empty">
              该服务器未配置{group === 'cn' ? '内地' : group === 'v6' ? ' IPv6 ' : '海外'}探测点
            </div>
          )}
          {hasReadings && <HorizontalChart fixedAxis={!preloaded || !isFit} width={preloaded && isFit ? 120 : Math.max(120, rows.length * 82 * zoom)}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <XAxis dataKey="time" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={28} />
                <YAxis
                  width={preloaded && !isFit ? 68 : 52}
                  tick={{ fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  unit={mode === 'loss' ? undefined : 'ms'}
                  domain={mode === 'loss' ? [0, dynamicLossScale.max] : undefined}
                  ticks={mode === 'loss' ? dynamicLossScale.ticks : undefined}
                  tickFormatter={mode === 'loss' ? (value) => formatLossTick(Number(value)) : undefined}
                />
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 8 }}
                  formatter={(value, _name, item) => {
                    const lines = cardTarget ? groupSeries.map(entry => entry.item) : series
                    const label = lines.find(line => (line.key || line.label) === item.dataKey)?.label || String(item.dataKey)
                    const text = preloaded && mode === 'loss' ? formatLossTick(Number(value))
                      : `${Number(value).toFixed(mode === 'loss' ? 1 : 0)}${mode === 'loss' ? '%' : 'ms'}`
                    return [text, label]
                  }}
                  labelFormatter={(_value, payload) => formatAxisDateTime(Number((payload?.[0]?.payload as { ts?: number } | undefined)?.ts ?? 0), true)}
                />
                {displaySeries.map(({ item, index }) => {
                  const key = item.key || item.label
                  const active = key === targetKey
                  const isolated = !!preloaded && rows.some((row, i) =>
                    row[key] != null && rows[i - 1]?.[key] == null && rows[i + 1]?.[key] == null)
                  return <Line key={key} type="monotone" dataKey={key} name={item.label} stroke={lineColor(key, index)}
                    strokeWidth={active ? 2.5 : 1} strokeOpacity={active ? 1 : 0.45} dot={isolated ? { r: 2 } : false}
                    connectNulls={false} isAnimationActive={false} />
                })}
              </LineChart>
            </ResponsiveContainer>
          </HorizontalChart>}
        </div>
        {groupSeries.length > 0 && (
          <div className="legend">
            {groupSeries.map(({ item, index }) => {
              const key = item.key || item.label
              const off = hidden.has(key)
              return (
                <button
                  type="button"
                  className={`${key === targetKey ? 'active' : ''}${off ? ' off' : ''}`}
                  key={key}
                  onClick={() => toggleHidden(key)}
                  title={off ? '点击显示' : '点击隐藏'}
                >
                  <i
                    style={{
                      background: lineColor(key, index),
                    }}
                  />
                  {item.label}
                </button>
              )
            })}
          </div>
        )}
      </section>
  )
  return createPortal(preloaded
    ? <dialog ref={dialogRef} className="modal-backdrop ping-trend-dialog" aria-label={title + (mode === 'loss' ? ' 丢包率趋势' : ' 延迟趋势')}
        onMouseDown={close} onCancel={event => { event.preventDefault(); close() }}>{content}</dialog>
    : <div className="modal-backdrop" role="presentation" onMouseDown={close}>{content}</div>,
    document.body,
  )
}
