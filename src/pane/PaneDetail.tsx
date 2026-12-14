// Pane 主题的服务器详情：一块最厚的玻璃浮在页面上。负载与延迟历史用点阵图，其余是分块的规格读数。
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Activity, ArrowDown, ArrowUp, BarChart3, Check, ChevronDown, Cpu, Link2, LockOpen, ReceiptText, Route, Wifi, X } from 'lucide-react'
import type { ProbePingSeries, ProbeServer } from '../types'
import { useProbe } from '../use-probe'
import { useNetworkSpeed } from '../use-network-speed'
import { useProbeRange } from '../use-probe-range'
import { probeBucketLabel, probeRangeBucketSec, type ProbeRange } from '../probe-ranges'
import { bytes, regionLabel } from '../server-format'
import { historyPingSeries } from '../ping-groups'
import { formatCapacity } from '../probe-overview'
import { CYCLE_LABELS, isPermanent } from '../renewal'
import { computeMonthlyTrafficCost, computeRemainingValue, formatMoney } from '../value'
import { isOneTimeTraffic, trafficBase, trafficPeriodText, trafficRuleLabel } from '../traffic-display'
import { connectionCount, normalizeUnlocks, unlockCategories, unlockService, unlockStatus } from '../unlocks'
import { returnRouteLines } from '../return-routes'
import { ProviderLogo } from '../ProviderLogo'
import { serverHealth } from '../server-health'
import {
  alignSystemSeries, bucketTimes, cpuPct, loadInfo, memPct, niceMax, niceSpeedMax, paneStatus, pingColumns, quotaPct, uptimeShort,
  type PaneSystemSeries,
} from './pane-model'
import { PaneSlats, type SlatTone } from './PaneSlats'
import { NodeName, Speed, latencyTone } from './pane-ui'
import './pane.css'

type PingPayload = { success: boolean; generated_at?: number; bucket_sec?: number; series?: ProbePingSeries; all_series?: ProbePingSeries[] }
type SystemPayload = { success: boolean; bucket_sec?: number; series?: PaneSystemSeries }
type History<T> = { data?: T; loading: boolean; error: boolean }

/** 主控的历史接口；切换服务器、时间范围或指标时重新取，上一次没回来的请求直接作废 */
function useSeries<T extends { success: boolean }>(index: number, range: ProbeRange, metric: 'ping' | 'system', enabled: boolean): History<T> {
  const [state, setState] = useState<History<T>>({ loading: true, error: false })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setState({ loading: true, error: false })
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

const PING_TONES: SlatTone[] = ['a', 'b', 'c', 'd', 'e', 'f']
const CARRIERS = { telecom: '电信', unicom: '联通', mobile: '移动' } as const
/** unit 只有流量才传：服务器的流量进制（traffic_unit） */
const size = (value?: number, unit?: string) => typeof value === 'number' && Number.isFinite(value) ? bytes(value, true, unit) : '—'

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="pn-well-list">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

function Placeholder({ state, empty }: { state: History<unknown>; empty: boolean }) {
  if (state.loading) return <p className="pn-chart-note" role="status">加载历史数据…</p>
  if (state.error) return <p className="pn-chart-note" role="status">历史数据暂不可用，请切换时间范围重试。</p>
  return empty ? <p className="pn-chart-note">暂无历史记录，等待主控上报。</p> : null
}

/** 横轴只标两端：最早一格和最新一格的时间 */
function Timeline({ times, multiDay }: { times: number[]; multiDay: boolean }) {
  const format = (time?: number) => time ? new Date(time * 1000).toLocaleString('zh-CN', { ...(multiDay ? { month: '2-digit', day: '2-digit' } as const : {}), hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  return <p className="pn-timeline pn-mono"><span>{format(times[0])}</span><span>{format(times[times.length - 1])}</span></p>
}

export default function PaneDetail({ server, index, onClose, showHealthScore = false }: { server: ProbeServer; index: number; onClose: () => void; showHealthScore?: boolean }) {
  const dialog = useRef<HTMLElement>(null)
  const id = useId()
  const networkSpeed = useNetworkSpeed()
  const { networkSpeedUnit } = useProbe()
  const { range, setRange, options } = useProbeRange()
  const [tab, setTab] = useState<'load' | 'ping'>('load')
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  // 系统历史同时喂给负载图和网速图，一直取；延迟历史切到那一页才取
  const system = useSeries<SystemPayload>(index, range, 'system', true)
  const ping = useSeries<PingPayload>(index, range, 'ping', tab === 'ping')
  const history = useMemo(() => alignSystemSeries(system.data?.series || {}), [system.data])
  const multiDay = range.endsWith('d')
  const status = paneStatus(server)
  const name = server.name || `服务器 ${index + 1}`

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.current?.querySelector<HTMLButtonElement>('.pn-detail-close')?.focus({ preventScroll: true })
    return () => { document.body.style.overflow = overflow; previousFocus?.focus({ preventScroll: true }) }
  }, [])

  const lines = useMemo(() => ping.data ? historyPingSeries(ping.data.series, ping.data.all_series) : [], [ping.data])
  const pingBucket = ping.data?.bucket_sec || probeRangeBucketSec(range)
  const shownLines = expanded ? lines : lines.slice(0, 3)
  const pingMax = useMemo(() => niceMax(Math.max(0, ...shownLines.flatMap((line) => line.buckets.map((bucket) => bucket.ms))), 50), [shownLines])

  const quota = server.traffic_limit ? quotaPct(server) : undefined
  const load = loadInfo(server)
  const monthly = computeMonthlyTrafficCost(server)
  const remaining = computeRemainingValue(server)
  const currency = server.renewal_currency || 'CNY'
  const cycle = CYCLE_LABELS[server.renewal_cycle || 'month']
  const price = typeof server.renewal_price_cny === 'number'
    ? `${formatMoney(server.renewal_price_cny, 'CNY', true, true)} / ${cycle}${server.renewal_price !== undefined && currency !== 'CNY' ? `（${currency} ${server.renewal_price}）` : ''}`
    : typeof server.renewal_price === 'number' ? `${formatMoney(server.renewal_price, currency, currency === 'CNY', true)} / ${cycle}` : ''
  const daily = useMemo(() => [...(server.daily_traffic || [])].sort((a, b) => a.date.localeCompare(b.date)), [server.daily_traffic])
  const dailyTotals = useMemo(() => daily.map((row) => row.total), [daily])
  // 每日流量的刻度上限取整到这台服务器的 GB（十进制 1000³，否则 1024³）
  const dailyMax = useMemo(() => {
    const gb = trafficBase(server.traffic_unit) ** 3
    return niceMax(Math.max(0, ...dailyTotals) / gb, 1) * gb
  }, [dailyTotals, server.traffic_unit])
  const dailyTimes = useMemo(() => daily.map((row) => Math.round(Date.parse(`${row.date}T12:00:00`) / 1000)), [daily])
  const unlocks = useMemo(() => normalizeUnlocks(server.unlocks), [server.unlocks])
  // 有 IPv4 或 IPv6 结果的运营商才列出来
  const routes = returnRouteLines(server).lines.filter((line) => line.route?.route_type || line.v6)
  const health = showHealthScore ? serverHealth(server) : undefined
  const place = [regionLabel(server) || server.region_country, [server.os, server.arch && `(${server.arch})`].filter(Boolean).join(' ')].filter(Boolean).join(' · ')

  const billingRows: [string, ReactNode][] = [
    ...(trafficPeriodText(server) ? [['流量周期', trafficPeriodText(server)] as [string, ReactNode]] : []),
    ['本期用量', `${size(server.traffic_used, server.traffic_unit)} / ${server.traffic_limit ? bytes(server.traffic_limit, false, server.traffic_unit) : '不限'}`],
    ['本期 上行 / 下行', `${size(server.traffic_used_up, server.traffic_unit)} / ${size(server.traffic_used_down, server.traffic_unit)}`],
    ['计费口径', trafficRuleLabel(server)],
    ['到期时间', isPermanent(server) ? '永久' : server.expires_at || '未设置'],
    ...(price ? [['续费价格', price] as [string, ReactNode]] : []),
    ...(monthly ? [['每月每 TB', `${formatMoney(Math.max(monthly.perTB, monthly.perTB > 0 ? 0.01 : 0), monthly.currency, monthly.isCny, true)} / TB`] as [string, ReactNode]]
      : isOneTimeTraffic(server) ? [['每月每 TB', '不适用（一次性流量）'] as [string, ReactNode]] : []),
    ...(remaining ? [['剩余价值（估算）', formatMoney(remaining.value, remaining.currency, remaining.isCny)] as [string, ReactNode]] : []),
  ]
  const systemRows: [string, ReactNode][] = [
    ['处理器', server.cpu_model || '未上报'],
    ['核心', server.cpu_threads || server.cpu_cores ? [server.cpu_threads && `${server.cpu_threads} 逻辑`, server.cpu_cores && `${server.cpu_cores} 物理`].filter(Boolean).join(' / ') : '未上报'],
    ['操作系统', server.os || '未上报'],
    ['内核', server.kernel || '未上报'],
    ['内存', server.mem_total ? formatCapacity(server.mem_used || 0, server.mem_total) : '未上报'],
    ['负载 1m / 5m / 15m', server.loadavg ? server.loadavg.split(/\s+/).slice(0, 3).join(' / ') + (load?.pct !== undefined ? `（${load.pct.toFixed(0)}%）` : '') : '未上报'],
    ['服务商', <><ProviderLogo path={server.provider_logo} size={13} />{server.provider_name || '未标注'}</>],
    ...(health ? [['健康评分', `${health.score} · ${health.label}`] as [string, ReactNode]] : []),
  ]

  return createPortal(<div className="pn-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="pn-pop pn-detail" ref={dialog} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
      if (event.key !== 'Tab') return
      const elements = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select, [tabindex="0"]')].filter((element) => element.getClientRects().length)
      const first = elements[0], last = elements[elements.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }}>
      <header className="pn-detail-head">
        <div>
          <h2 id={`${id}-title`}><NodeName server={server} index={index} /><span className="pn-badge" data-tone={status}><i className="pn-dot" data-tone={status} />{status === 'offline' ? '离线' : status === 'high' ? '高载' : '在线'}</span></h2>
          {place && <p>{place}</p>}
        </div>
        <button type="button" className="pn-ghost" onClick={() => {
          void navigator.clipboard?.writeText(location.href).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600) }).catch(() => { /* 剪贴板不可用时不提示 */ })
        }}>{copied ? <Check size={14} /> : <Link2 size={14} />}{copied ? '已复制' : '复制链接'}</button>
        <button type="button" className="pn-ghost pn-detail-close" aria-label="关闭详情" onClick={onClose}><X size={16} /></button>
      </header>

      <div className="pn-kpis">
        <div className="pn-inset"><span>在线时长</span><strong className="pn-mono">{server.online ? uptimeShort(server.uptime) : '离线'}</strong></div>
        <div className="pn-inset"><span>本期流量{quota !== undefined && <small className="pn-mono">{quota.toFixed(0)}%</small>}</span><strong className="pn-mono">{size(server.traffic_used, server.traffic_unit)}{server.traffic_limit ? ` / ${bytes(server.traffic_limit, false, server.traffic_unit)}` : ''}</strong></div>
        <div className="pn-inset"><span>磁盘</span><strong className="pn-mono">{server.disk_total ? formatCapacity(server.disk_used || 0, server.disk_total) : '—'}</strong></div>
        <div className="pn-inset"><span>TCP / UDP</span><strong className="pn-mono">{connectionCount(server.tcp_connections)} / {connectionCount(server.udp_connections)}</strong></div>
      </div>

      <section className="pn-card pn-detail-chart">
        <div className="pn-detail-chart-head">
          <div className="pn-tray" role="tablist" aria-label="历史图表">
            <button type="button" role="tab" className="pn-tab" aria-selected={tab === 'load'} onClick={() => setTab('load')}><BarChart3 size={14} />负载历史</button>
            <button type="button" role="tab" className="pn-tab" aria-selected={tab === 'ping'} onClick={() => setTab('ping')}><Wifi size={14} />Ping 延迟</button>
          </div>
          <div className="pn-tray" role="radiogroup" aria-label="历史时间范围">
            {options.map((item) => <button key={item.key} type="button" role="radio" className="pn-tab pn-mono" aria-checked={item.key === range} onClick={() => setRange(item.key)}>{item.key}</button>)}
          </div>
        </div>
        {tab === 'load' ? <>
          <p className="pn-series-legend">
            <span><i className="pn-swatch" data-tone="cpu" />CPU<b className="pn-mono">{cpuPct(server) === undefined || !server.online ? '—' : `${cpuPct(server)!.toFixed(1)}%`}</b></span>
            <span><i className="pn-swatch" data-tone="ram" />内存<b className="pn-mono">{memPct(server) === undefined || !server.online ? '—' : `${memPct(server)!.toFixed(1)}%`}</b>{server.mem_total ? <small className="pn-mono">{formatCapacity(server.mem_used || 0, server.mem_total)}</small> : null}</span>
          </p>
          <Placeholder state={system} empty={!history.times.length} />
          {!system.loading && !system.error && history.times.length > 0 && <>
            {([['cpu', 'CPU 使用率', history.cpu], ['ram', '内存使用率', history.mem]] as const).map(([tone, label, values]) => (
              <div className="pn-chart" key={tone}>
                <PaneSlats values={values} times={history.times} max={100} tone={tone} label={`${name} ${label}历史`} format={(value) => `${value.toFixed(1)}%`} height={70} />
                <p className="pn-axis pn-mono"><span>100%</span><span>50</span><span>0</span></p>
              </div>
            ))}
            <Timeline times={history.times} multiDay={multiDay} />
          </>}
        </> : <>
          <Placeholder state={ping} empty={!lines.length} />
          {!ping.loading && !ping.error && lines.length > 0 && <>
            <p className="pn-chart-note">每格 {probeBucketLabel(pingBucket)}；红格是那一格有丢包或超时，空白是没有记录。</p>
            {shownLines.map((line, slot) => {
              const columns = pingColumns(line.buckets)
              const times = bucketTimes(line.buckets.length, ping.data?.generated_at ?? Math.floor(Date.now() / 1000), pingBucket)
              const tone = PING_TONES[slot % PING_TONES.length]
              return <div className="pn-ping-line" key={line.key || line.label}>
                <p className="pn-series-legend"><span><i className="pn-swatch" data-tone={tone} />{line.label}
                  <b className="pn-mono" data-tone={latencyTone(line.current_ms, line.loss_pct)}>{line.current_ms >= 0 ? `${line.current_ms.toFixed(0)}ms` : '超时'}</b>
                  <small className="pn-mono" data-tone={line.loss_pct > 0 ? 'bad' : undefined}>丢包 {line.loss_pct.toFixed(1)}%</small></span></p>
                <div className="pn-chart">
                  <PaneSlats values={columns.values} flags={columns.flags} times={times} max={pingMax} tone={tone} label={`${name} 到 ${line.label} 的延迟历史`} format={(value) => `${value.toFixed(0)}ms`} height={52} />
                  <p className="pn-axis pn-mono"><span>{pingMax}ms</span><span /><span>0</span></p>
                </div>
              </div>
            })}
            {lines.length > 3 && <button type="button" className="pn-ctl pn-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '只看前 3 条' : `展开全部 ${lines.length} 条`}<ChevronDown size={13} /></button>}
          </>}
        </>}
      </section>

      <div className="pn-detail-grid">
        <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><Activity size={15} />网络与流量</h3><span className="pn-head-meta pn-mono"><ArrowUp size={11} />{size(server.traffic_used_up ?? server.cumulative_up, server.traffic_unit)}<ArrowDown size={11} />{size(server.traffic_used_down ?? server.cumulative_down, server.traffic_unit)}</span></div>
          {([['up', '上行', ArrowUp, history.up, server.upload_speed], ['down', '下行', ArrowDown, history.down, server.download_speed]] as const).map(([tone, label, Icon, values, current]) => {
            const max = niceSpeedMax(Math.max(0, ...values.map((value) => value ?? 0)), networkSpeedUnit)
            return <section className="pn-net-row" key={tone} aria-label={`${label}网速`}>
              <p className="pn-net-head"><span><Icon size={12} />{label}</span><strong className="pn-mono"><Speed text={networkSpeed(server.online ? current : 0)} /></strong></p>
              <div className="pn-chart">
                <PaneSlats values={values} times={history.times} max={max} tone={tone} label={`${name} ${label}网速历史`} format={networkSpeed} height={58} />
                <p className="pn-axis pn-mono"><span>{networkSpeed(max).replace(' ', '')}</span><span /><span>0</span></p>
              </div>
            </section>
          })}
          <Timeline times={history.times} multiDay={multiDay} />
        </section>
        <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><Cpu size={15} />系统信息</h3>{server.arch && <span className="pn-head-meta pn-mono">{server.arch}</span>}</div>
          <Rows rows={systemRows} />
        </section>
        <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><ReceiptText size={15} />流量与账单</h3></div>
          <Rows rows={billingRows} />
        </section>
        <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><BarChart3 size={15} />每日流量</h3>{daily.length > 0 && <span className="pn-head-meta">近 {daily.length} 日{server.daily_traffic_estimated ? ' · 估算' : ''}</span>}</div>
          {daily.length ? <>
            <div className="pn-chart">
              <PaneSlats values={dailyTotals} times={dailyTimes} max={dailyMax} tone="ink" label={`${name} 每日流量`} format={(value) => bytes(value, true, server.traffic_unit)} height={96} />
              <p className="pn-axis pn-mono"><span>{bytes(dailyMax, false, server.traffic_unit).replace(' ', '')}</span><span /><span>0</span></p>
            </div>
            <p className="pn-timeline pn-mono"><span>{daily[0].date.slice(5)}</span><span>{daily[daily.length - 1].date.slice(5)}</span></p>
          </> : <p className="pn-chart-note">暂无每日流量记录。</p>}
        </section>
        {routes.length > 0 && <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><Route size={15} />三网回程</h3></div>
          <Rows rows={routes.map((line) => [
            `中国${CARRIERS[line.carrier]}`,
            // IPv6 回程：和 IPv4 同线只标「4·6」，不同线接「v6 线路」
            <>{line.route?.route_type ? line.routeType : '—'}{line.v6 && (line.same ? <i className="pn-route-both" title="IPv4、IPv6 同一线路">4·6</i> : <small>v6 {line.v6.routeType}</small>)}{(line.route?.region || line.v6?.region) && <small>{line.route?.region || line.v6?.region}</small>}</>,
          ])} />
        </section>}
        {unlocks.length > 0 && <section className="pn-card pn-detail-block">
          <div className="pn-panel-head"><h3><LockOpen size={15} />解锁检测</h3></div>
          {unlockCategories.map((category) => {
            const items = unlocks.filter((item) => unlockService(item.service).category === category.key)
            return items.length ? <div className="pn-unlocks" key={category.key}><h4>{category.label}</h4><p>{items.map((item) => {
              const state = unlockStatus(item)
              return <span key={item.service} className="pn-tag" data-unlock={state.tone} title={`${unlockService(item.service).label}：${state.label}${item.region && state.tone !== 'info' ? `（${item.region}）` : ''}`}>{unlockService(item.service).label}<em>{state.tone === 'ok' ? item.region || '✓' : state.label}</em></span>
            })}</p></div> : null
          })}
        </section>}
      </div>
    </section>
  </div>, document.body)
}
