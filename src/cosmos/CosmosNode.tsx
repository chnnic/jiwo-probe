// 深空星海主题的节点详情页：和首页同一个外壳里的整页，不是弹层。
// 结构照 Obsidian Cosmos 的 NodePage（来源说明见 NOTICE.md）：节点切换器 + 页签（概况 / 网络 / 回程与解锁）。
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Activity, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Cpu, Globe, HardDrive, LockOpen, MemoryStick, Network, ReceiptText, Route, Server } from 'lucide-react'
import type { ProbePayload, ProbePingSeries, ProbeServer } from '../types'
import { useNetworkSpeed } from '../use-network-speed'
import { ProbeHistoryDaysContext, useProbeRange } from '../use-probe-range'
import { probeBucketLabel, probeRangeBucketSec, type ProbeRange } from '../probe-ranges'
import { bytes, logicalCpus, regionLabel } from '../server-format'
import { historyPingSeries, isIpv6Ping } from '../ping-groups'
import { formatCapacity } from '../probe-overview'
import { CYCLE_LABELS, isPermanent } from '../renewal'
import { computeMonthlyTrafficCost, computeRemainingValue, formatMoney } from '../value'
import { isOneTimeTraffic, trafficPeriodText, trafficResetText, trafficRuleLabel } from '../traffic-display'
import { connectionCount, normalizeUnlocks, unlockCategories, unlockService, unlockStatus } from '../unlocks'
import { returnRouteLines, returnRoutesHidden } from '../return-routes'
import { ProviderLogo } from '../ProviderLogo'
import { Twemoji } from '../Twemoji'
import { serverHealth } from '../server-health'
import { InteractiveChart } from './InteractiveChart'
import { SlidingPillGroup } from './SlidingPillGroup'
import { LINE_COLORS, useSeriesPalette } from './seriesPalette'
import {
  alignSystemSeries, barTone, bucketTimes, cpuPct, dskPct, latencyStats, latencyTone, loadInfo, loadTone, quotaPct, ramPct, reasonText, ribbonGrade, serverReasons, uptimeLong,
  type CosmosSystemSeries,
} from './cosmos-model'
import { Flag, MetricRing, SmoothBar, nodeHref, openNode, serverName, usePageReveal } from './cosmos-ui'

type PingPayload = { success: boolean; generated_at?: number; bucket_sec?: number; series?: ProbePingSeries; all_series?: ProbePingSeries[] }
type SystemPayload = { success: boolean; bucket_sec?: number; series?: CosmosSystemSeries }
type History<T> = { data?: T; loading: boolean; error: boolean }
type Tab = 'overview' | 'network' | 'access'
const MAX_COMPARE = 6

/** 主控的历史接口；切换服务器、时间范围或指标时重新取，上一次没回来的请求直接作废。重新取的时候先留着旧数据，图不闪 */
function useSeries<T extends { success: boolean }>(index: number, range: ProbeRange, metric: 'ping' | 'system', enabled: boolean): History<T> {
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

const size = (value?: number, unit?: string) => typeof value === 'number' && Number.isFinite(value) ? bytes(Math.max(0, value), true, unit) : '—'
const percent = (value: number | undefined) => value === undefined ? '—' : `${value.toFixed(1)}%`
const TONE_COLOR = { good: 'var(--good)', warn: 'var(--ember, #ff8a3d)', bad: 'var(--signal, #ff4d12)' } as const

function Panel({ icon, title, meta, actions, className = '', children }: { icon: ReactNode; title: string; meta?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return <section className={`aura-panel ${className}`}>
    <div className="aura-panel-head">
      <div className="aura-panel-title"><span className="aura-title-ico">{icon}</span><span>{title}</span>{meta && <span className="aura-panel-meta">{meta}</span>}</div>
      {actions}
    </div>
    {children}
  </section>
}

function KV({ rows, columns = 2 }: { rows: [string, ReactNode][]; columns?: 2 | 4 }) {
  return <div className={`aura-kv-grid aura-kv-grid-${columns}`}>
    {rows.map(([label, value]) => <div className="aura-kv-item" key={label}><div className="aura-kv-k">{label}</div><div className="aura-kv-v">{value}</div></div>)}
  </div>
}

function ChartNote({ state, empty }: { state: History<unknown>; empty: boolean }) {
  const text = state.loading && empty ? '正在加载历史数据…' : state.error ? '历史数据暂不可用，换一个时间范围再试' : empty ? '这个时间范围内还没有记录' : ''
  return text ? <div className="aura-net-empty tone-muted" role="status">{text}</div> : null
}

function RangePills({ range, setRange, options, label }: { range: ProbeRange; setRange: (range: ProbeRange) => void; options: { key: ProbeRange; label: string }[]; label: string }) {
  return <SlidingPillGroup activeKey={range} className="aura-pills aura-node-range-pills" role="radiogroup" ariaLabel={label}>
    {options.map((item) => <button key={item.key} type="button" role="radio" aria-checked={item.key === range} className={`aura-pill-btn ${item.key === range ? 'is-active' : ''}`} onClick={() => setRange(item.key)}>{item.key}</button>)}
  </SlidingPillGroup>
}

/** 顶部一行：返回、上一台 / 下一台、节点下拉、页签 */
function Subbar({ servers, index, tab, tabs, onTab }: { servers: ProbeServer[]; index: number; tab: Tab; tabs: { key: Tab; label: string; icon: ReactNode }[]; onTab: (tab: Tab) => void }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const server = servers[index]
  useEffect(() => { setOpen(false) }, [index])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    wrap.current?.querySelector<HTMLElement>('.aura-node-sw-item.is-active')?.scrollIntoView({ block: 'nearest' })
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  const step = (delta: number) => openNode((index + delta + servers.length) % servers.length)
  return <div className="aura-node-subbar">
    <div className="aura-node-subbar-left">
      <a className="aura-pill-btn cw-back-btn aura-node-back-btn" href="#/" title="返回首页"><ArrowLeft size={13} className="cw-back-ico" /><span className="aura-node-back-txt">首页</span></a>
      <div className="aura-node-switcher" ref={wrap}>
        <button type="button" className="aura-node-sw-arrow" aria-label="上一台" title="上一台" disabled={servers.length < 2} onClick={() => step(-1)}><ChevronLeft size={14} /></button>
        <button type="button" className={`aura-node-sw-trigger ${open ? 'is-open' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="aura-node-sw-id"><span className={`aura-dot ${server.online ? 'is-pulse' : 'is-bad'}`} /><Flag server={server} size={13} /><span className="aura-node-sw-name"><Twemoji>{serverName(server, index)}</Twemoji></span></span>
          <ChevronDown size={13} className="aura-node-sw-chevron" />
        </button>
        <button type="button" className="aura-node-sw-arrow" aria-label="下一台" title="下一台" disabled={servers.length < 2} onClick={() => step(1)}><ChevronRight size={14} /></button>
        <div className={`aura-node-sw-menu ${open ? 'is-open' : ''}`} role="listbox" aria-label="切换节点" inert={!open}>
          {servers.map((item, slot) => <a key={slot} href={nodeHref(slot)} role="option" aria-selected={slot === index} className={`aura-node-sw-item ${slot === index ? 'is-active' : ''}`}>
            <span className={`aura-dot ${item.online ? '' : 'is-bad'}`} /><Flag server={item} size={12} /><span className="aura-node-sw-item-name"><Twemoji>{serverName(item, slot)}</Twemoji></span>
          </a>)}
        </div>
      </div>
    </div>
    {tabs.length > 1 && <SlidingPillGroup activeKey={tab} className="aura-pills aura-node-tabs" role="tablist" ariaLabel="详情页签">
      {tabs.map((item) => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={`aura-pill-btn ${tab === item.key ? 'is-active' : ''}`} onClick={() => onTab(item.key)}>
        <span className="aura-node-tab-ico">{item.icon}</span>{item.label}
      </button>)}
    </SlidingPillGroup>}
  </div>
}

function HeroCard({ server, index, showHealthScore }: { server: ProbeServer; index: number; showHealthScore: boolean }) {
  const remaining = computeRemainingValue(server)
  const reasons = serverReasons(server).filter((reason) => reason.kind !== 'offline')
  const health = showHealthScore ? serverHealth(server) : undefined
  const meta = [regionLabel(server) || server.region_country, [server.os, server.arch && `(${server.arch})`].filter(Boolean).join(' '), server.in_docker ? 'Docker' : '', server.online ? `已运行 ${uptimeLong(server.uptime)}` : ''].filter(Boolean)
  const currency = server.renewal_currency || 'CNY'
  const cycle = CYCLE_LABELS[server.renewal_cycle || 'month']
  const price = typeof server.renewal_price_cny === 'number' ? formatMoney(server.renewal_price_cny, 'CNY', true, true)
    : typeof server.renewal_price === 'number' ? formatMoney(server.renewal_price, currency, currency === 'CNY', true) : ''
  const original = typeof server.renewal_price_cny === 'number' && server.renewal_price !== undefined && currency !== 'CNY' ? `${currency} ${server.renewal_price}` : ''
  const cores = logicalCpus(server)
  const specs = [cores ? `${cores}C` : '', server.mem_total ? bytes(server.mem_total, false) : '', server.disk_total ? bytes(server.disk_total, false) : ''].filter(Boolean)
  const showOffer = !!server.provider_name || !!price || server.expires_at || isPermanent(server)
  return <div className="aura-beam-shell">
    <section className="aura-node-hero-card">
      <div className="aura-node-hero-top">
        <div className="aura-node-hero-id">
          <span className="aura-node-os-fallback" aria-hidden="true"><Server size={18} /></span>
          <div className="aura-node-hero-titles">
            <div className="aura-node-title-line"><Flag server={server} size={18} /><h1 className="aura-page-title"><Twemoji>{serverName(server, index)}</Twemoji></h1>
              {reasons[0] && <span className={`aura-proto-pill cz-reason tone-${reasons[0].level}`} title={reasons.map(reasonText).join(' / ')}>{reasonText(reasons[0])}</span>}
            </div>
            <div className="aura-node-hero-sub">
              {meta.map((item, slot) => <span key={slot} className="cz-hero-meta">{slot > 0 && <span className="aura-hero-meta-sep" aria-hidden="true">·</span>}<span className="aura-hero-meta-seg">{item}</span></span>)}
            </div>
          </div>
        </div>
        <div className="aura-detail-meta">
          {health && <span className="aura-detail-val-badge" title={health.issues.join('、') || '各项正常'}>健康 {health.score} · {health.label}</span>}
          {remaining && <span className="aura-detail-val-badge" title="按到期日和续费周期折算">剩余 {formatMoney(remaining.value, remaining.currency, remaining.isCny)}</span>}
          <span className={`aura-badge-live ${server.online ? '' : 'is-off'}`}><span className={`aura-dot ${server.online ? 'is-pulse' : 'is-bad'}`} />{server.online ? 'ONLINE' : 'OFFLINE'}</span>
        </div>
      </div>
      {showOffer && <div className="aura-node-offer-bar">
        <div className="aura-node-offer-left">
          {server.provider_name && (server.provider_url
            ? <a className="aura-node-merchant" href={server.provider_url} target="_blank" rel="noreferrer nofollow"><ProviderLogo path={server.provider_logo} size={14} />{server.provider_name}</a>
            : <strong className="aura-node-merchant"><ProviderLogo path={server.provider_logo} size={14} />{server.provider_name}</strong>)}
          {specs.map((item) => <span key={item} className="aura-tag-chip">{item}</span>)}
          {server.traffic_limit ? <span className="aura-tag-chip is-gold">{bytes(server.traffic_limit, false, server.traffic_unit)} 流量</span> : null}
        </div>
        <div className="aura-node-offer-right">
          <div className="aura-node-price-box">
            {price && <span className="aura-node-price-main">{price}<small> / {cycle}</small></span>}
            <span className="aura-node-price-ref">{[original, isPermanent(server) ? '长期有效' : server.expires_at ? `到期 ${server.expires_at.slice(0, 10)}` : ''].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
      </div>}
    </section>
  </div>
}

function TelCard({ label, meta, big, sub, ring, foot, children }: { label: string; meta?: ReactNode; big?: ReactNode; sub?: ReactNode; ring?: ReactNode; foot: [string, string]; children?: ReactNode }) {
  return <div className="aura-tel-card">
    <div className="aura-tel-head"><span className="aura-tel-k">{label}</span>{meta && <span className="aura-tel-meta">{meta}</span>}</div>
    {children ?? <div className="aura-tel-body"><div className="aura-tel-main"><span className="aura-tel-big">{big}</span>{sub && <span className="aura-tel-sub">{sub}</span>}</div>{ring}</div>}
    <div className="aura-tel-foot"><span>{foot[0]}</span><span className="aura-tel-mono">{foot[1]}</span></div>
  </div>
}

function Overview({ server, index, system, range, setRange, options }: { server: ProbeServer; index: number; system: History<SystemPayload>; range: ProbeRange; setRange: (range: ProbeRange) => void; options: { key: ProbeRange; label: string }[] }) {
  const networkSpeed = useNetworkSpeed()
  const history = useMemo(() => alignSystemSeries(system.data?.series || {}), [system.data])
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const load = loadInfo(server)
  const cores = logicalCpus(server)
  const quota = quotaPct(server)
  const today = server.daily_traffic?.length ? [...server.daily_traffic].sort((a, b) => a.date.localeCompare(b.date)).at(-1) : undefined
  const daily = useMemo(() => [...(server.daily_traffic || [])].sort((a, b) => a.date.localeCompare(b.date)).slice(-30), [server.daily_traffic])
  const dailyMax = Math.max(1, ...daily.map((row) => row.total))
  const [hovered, setHovered] = useState<number | null>(null)
  const monthly = computeMonthlyTrafficCost(server)
  const ringColor = (value: number | undefined, normal: string) => { const tone = loadTone(value); return tone === 'good' ? normal : TONE_COLOR[tone] }
  const empty = !history.times.length
  const pick = hovered !== null ? daily[hovered] : undefined
  const selection = `${index}:${range}`

  return <div className="aura-tab-pane cw-page-enter">
    <div className="aura-tel-grid-4">
      <TelCard label="CPU" meta={cores ? `${cores} 核` : undefined} big={percent(cpu)} sub={server.cpu_model || '未上报型号'} ring={<MetricRing pct={cpu} color={ringColor(cpu, 'var(--gold)')} label="CPU" />}
        foot={['负载', load ? `${load.values.map((value) => value.toFixed(2)).join(' / ')}${load.pct !== undefined ? ` · ${load.pct.toFixed(0)}%` : ''}` : '—']} />
      <TelCard label="内存" meta={server.mem_total ? bytes(server.mem_total, false) : undefined} big={percent(mem)} sub={server.mem_total ? formatCapacity(server.mem_used || 0, server.mem_total) : '未上报'} ring={<MetricRing pct={mem} color={ringColor(mem, 'var(--ice)')} label="MEM" />}
        foot={['可用', server.mem_total ? bytes(Math.max(0, server.mem_total - (server.mem_used || 0)), true) : '—']} />
      <TelCard label="磁盘" meta={server.disk_total ? bytes(server.disk_total, false) : undefined} big={percent(disk)} sub={server.disk_total ? formatCapacity(server.disk_used || 0, server.disk_total) : '未上报'} ring={<MetricRing pct={disk} color={ringColor(disk, 'var(--nebula)')} label="DSK" />}
        foot={['可用', server.disk_total ? bytes(Math.max(0, server.disk_total - (server.disk_used || 0)), true) : '—']} />
      <TelCard label="网络" meta={`TCP ${connectionCount(server.tcp_connections)} · UDP ${connectionCount(server.udp_connections)}`}
        foot={[quota !== undefined ? `账期 ${quota.toFixed(0)}%` : '周期流量', `${size(server.traffic_used ?? server.traffic_used_total, server.traffic_unit)}${server.traffic_limit ? ` / ${bytes(server.traffic_limit, false, server.traffic_unit)}` : ''}`]}>
        <div className="aura-tel-net-speeds">
          <div className="aura-tel-speed-row"><span className="tone-gold" title="下行">↓</span><strong>{server.online ? networkSpeed(server.download_speed) : '—'}</strong></div>
          <div className="aura-tel-speed-row"><span className="tone-ice" title="上行">↑</span><strong>{server.online ? networkSpeed(server.upload_speed) : '—'}</strong></div>
        </div>
      </TelCard>
    </div>

    <Panel icon={<Activity size={13} className="tone-gold" />} title="资源与网速趋势" meta={system.data?.bucket_sec ? `每点 ${probeBucketLabel(system.data.bucket_sec)}` : undefined}
      actions={<RangePills range={range} setRange={setRange} options={options} label="历史时间范围" />}>
      <ChartNote state={system} empty={empty} />
      {!empty && <div className="aura-detail-grid cz-chart-grid" aria-busy={system.loading}>
        <div className="cz-chart-cell"><div className="cz-chart-k">CPU 使用率</div>
          <InteractiveChart series={[{ id: 'cpu', label: 'CPU', color: LINE_COLORS[0], data: history.cpu }]} timestamps={history.times} selectionKey={selection} maxFixed={100} formatVal={(value) => `${value.toFixed(1)}%`} timeScale /></div>
        <div className="cz-chart-cell"><div className="cz-chart-k">内存使用率</div>
          <InteractiveChart series={[{ id: 'mem', label: '内存', color: LINE_COLORS[1], data: history.mem }]} timestamps={history.times} selectionKey={selection} maxFixed={100} formatVal={(value) => `${value.toFixed(1)}%`} timeScale /></div>
        <div className="cz-chart-cell cz-chart-wide"><div className="cz-chart-k">网速</div>
          <InteractiveChart series={[{ id: 'down', label: '下行', color: LINE_COLORS[0], data: history.down }, { id: 'up', label: '上行', color: LINE_COLORS[1], data: history.up }]} timestamps={history.times} selectionKey={selection}
            formatVal={(value) => networkSpeed(value)} yExponent={0.6} timeScale /></div>
      </div>}
    </Panel>

    <Panel icon={<Activity size={13} className="tone-good" />} title="周期流量" meta={[trafficPeriodText(server), trafficResetText(server)].filter(Boolean).join(' · ') || undefined}>
      <KV columns={4} rows={[
        ['本期已用', <>{size(server.traffic_used ?? server.traffic_used_total, server.traffic_unit)}{quota !== undefined && <span className={`cz-kv-note tone-${loadTone(quota)}`}> · {quota.toFixed(1)}%</span>}</>],
        ['总额度', server.traffic_limit ? bytes(server.traffic_limit, false, server.traffic_unit) : '不限量'],
        ['下载 / 上传', <span className="aura-kv-traffic-pair"><span className="cw-nowrap tone-gold">↓ {size(server.traffic_used_down, server.traffic_unit)}</span><span className="aura-kv-pair-sep" aria-hidden="true">·</span><span className="cw-nowrap tone-ice">↑ {size(server.traffic_used_up, server.traffic_unit)}</span></span>],
        ['今日用量', today ? `${size(today.total, server.traffic_unit)}${server.daily_traffic_estimated ? '（估算）' : ''}` : '—'],
      ]} />
      {quota !== undefined && <div className="cz-quota-bar"><SmoothBar pct={quota} tone={barTone(quota, 'gold')} variant="quota" /></div>}
      <div className="aura-precision-note" role="note">计费口径：{trafficRuleLabel(server)}</div>
      {daily.length > 0 && <div className="cw-thist-box">
        <div className="cw-thist-head"><span className="cw-thist-lbl" role="status">{pick ? `${pick.date} · ${size(pick.total, server.traffic_unit)}（↓ ${size(pick.downlink, server.traffic_unit)} / ↑ ${size(pick.uplink, server.traffic_unit)}）` : `近 ${daily.length} 日每日流量`}</span></div>
        <div className="cw-thist-wrap"><div className="cw-thist-stage">
          <div className="cw-thist-bars" role="group" aria-label="每日流量" style={{ '--bucket-count': daily.length } as CSSProperties} onPointerLeave={() => setHovered(null)}>
            {daily.map((row, slot) => {
              const share = row.total > 0 ? Math.round(row.downlink / row.total * 100) : 0
              return <div key={row.date} className={`cw-thist-col ${slot === daily.length - 1 ? 'is-cur' : ''} ${hovered === slot ? 'is-hovered' : ''}`} tabIndex={0}
                aria-label={`${row.date} ${size(row.total, server.traffic_unit)}`} onPointerEnter={() => setHovered(slot)} onFocus={() => setHovered(slot)} onBlur={() => setHovered(null)}>
                {row.total > 0 ? <div className="cw-thist-bar" style={{ height: `${Math.max(2, Math.round(row.total / dailyMax * 100))}%` }}>
                  <span className="cw-thist-out" style={{ height: `${100 - share}%` }} /><span className="cw-thist-in" style={{ height: `${share}%` }} />
                </div> : <span className="tone-muted">–</span>}
              </div>
            })}
          </div>
        </div></div>
        <div className="cw-thist-axis"><span>{daily[0].date.slice(5)}</span><span>{daily[daily.length - 1].date.slice(5)}</span></div>
      </div>}
    </Panel>

    <div className="aura-detail-grid">
      <Panel icon={<Cpu size={13} className="tone-ice" />} title="系统信息" meta={server.arch}>
        <KV rows={[
          ['处理器', server.cpu_model || '未上报'],
          ['核心', server.cpu_threads || server.cpu_cores ? [server.cpu_threads && `${server.cpu_threads} 逻辑`, server.cpu_cores && `${server.cpu_cores} 物理`].filter(Boolean).join(' / ') : '未上报'],
          ['操作系统', server.os || '未上报'],
          ['内核', server.kernel || '未上报'],
          ['地区', regionLabel(server) || server.region_country || '未标注'],
          ['在线时长', server.online ? uptimeLong(server.uptime) : '离线'],
        ]} />
      </Panel>
      <Panel icon={<ReceiptText size={13} className="tone-gold" />} title="续费与账单">
        <KV rows={[
          ['到期时间', isPermanent(server) ? '永久' : server.expires_at?.slice(0, 10) || '未设置'],
          ['续费周期', isPermanent(server) ? '永久' : CYCLE_LABELS[server.renewal_cycle || 'month']],
          ['每月每 TB', monthly ? `${formatMoney(Math.max(monthly.perTB, monthly.perTB > 0 ? 0.01 : 0), monthly.currency, monthly.isCny, true)} / TB` : isOneTimeTraffic(server) ? '不适用（一次性流量）' : '—'],
          ['流量统计', trafficRuleLabel(server)],
        ]} />
      </Panel>
    </div>
  </div>
}

function NetworkTab({ server, index, range, setRange, options }: { server: ProbeServer; index: number; range: ProbeRange; setRange: (range: ProbeRange) => void; options: { key: ProbeRange; label: string }[] }) {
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

  return <div className="aura-tab-pane cw-page-enter">
    <Panel icon={<Globe size={13} className="tone-gold" />} title="延迟与丢包" className="cz-net-panel" meta={`每点 ${probeBucketLabel(bucket)}`}
      actions={<div className="aura-net-controls">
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
  </div>
}

const CARRIER_FULL = { telecom: '中国电信', unicom: '中国联通', mobile: '中国移动' } as const

function AccessTab({ server }: { server: ProbeServer }) {
  const unlocks = useMemo(() => normalizeUnlocks(server.unlocks), [server.unlocks])
  const routes = returnRoutesHidden(server) ? [] : returnRouteLines(server).lines.filter((line) => line.known || line.v6)
  return <div className="aura-tab-pane cw-page-enter">
    {routes.length > 0 && <Panel icon={<Route size={13} className="tone-gold" />} title="三网回程">
      <div className="cz-routes">
        {routes.map((line) => <div key={line.carrier} className="cz-route-row" title={line.title}>
          <span className="cz-route-name">{CARRIER_FULL[line.carrier]}</span>
          <span className="cz-route-types">
            {line.known && <span className="cw-cn-route" data-tier={line.premium ? 'premium' : 'optimized'}>{line.routeType}{line.v6 && line.same && <small className="cz-route-fam">4·6</small>}</span>}
            {line.v6 && !line.same && <span className="cw-cn-route" data-tier={line.v6.premium ? 'premium' : 'optimized'}><small className="cz-route-fam">v6</small>{line.v6.routeType}</span>}
          </span>
          <span className="cz-route-region tone-muted">{line.route?.region || line.v6?.region || ''}</span>
        </div>)}
      </div>
    </Panel>}
    {unlocks.length > 0 && <Panel icon={<LockOpen size={13} className="tone-good" />} title="解锁检测" meta={`${unlocks.length} 项`}>
      {unlockCategories.map((category) => {
        const items = unlocks.filter((item) => unlockService(item.service).category === category.key)
        return items.length ? <div className="cz-unlocks" key={category.key}>
          <h3 className="aura-panel-sub">{category.label}</h3>
          <div className="cz-unlock-grid">{items.map((item) => {
            const state = unlockStatus(item)
            const service = unlockService(item.service)
            return <span key={item.service} className="cz-unlock" data-tone={state.tone} title={`${service.label}：${state.label}${item.region && state.tone !== 'info' ? `（${item.region}）` : ''}`}>
              <span className="cz-unlock-name">{service.label}</span><em>{state.tone === 'ok' ? item.region || '已解锁' : state.label}</em>
            </span>
          })}</div>
        </div> : null
      })}
    </Panel>}
  </div>
}

export default function CosmosNode({ data, server, index, reveal }: { data: ProbePayload; server: ProbeServer; index: number; reveal: boolean }) {
  return <ProbeHistoryDaysContext.Provider value={data.history_days}><NodePage data={data} server={server} index={index} reveal={reveal} /></ProbeHistoryDaysContext.Provider>
}

function NodePage({ data, server, index, reveal }: { data: ProbePayload; server: ProbeServer; index: number; reveal: boolean }) {
  const revealClass = usePageReveal(reveal)
  const servers = data.servers || []
  const { range, setRange, options } = useProbeRange()
  const [tab, setTab] = useState<Tab>('overview')
  const hasNetwork = !!server.ping?.length
  const hasAccess = normalizeUnlocks(server.unlocks).length > 0 || (!returnRoutesHidden(server) && returnRouteLines(server).lines.some((line) => line.known || line.v6))
  const tabs = [
    { key: 'overview' as Tab, label: '概况', icon: <HardDrive size={12} /> },
    ...(hasNetwork ? [{ key: 'network' as Tab, label: '节点网络', icon: <Network size={12} /> }] : []),
    ...(hasAccess ? [{ key: 'access' as Tab, label: '回程与解锁', icon: <MemoryStick size={12} /> }] : []),
  ]
  // 换到没有这个页签的服务器时退回概况
  const active = tabs.some((item) => item.key === tab) ? tab : 'overview'
  const system = useSeries<SystemPayload>(index, range, 'system', active === 'overview')
  return <main className={`aura-main aura-node-page ${revealClass}`}>
    <Subbar servers={servers} index={index} tab={active} tabs={tabs} onTab={setTab} />
    <HeroCard server={server} index={index} showHealthScore={data.show_health_score === true} />
    {active === 'overview' && <Overview server={server} index={index} system={system} range={range} setRange={setRange} options={options} />}
    {active === 'network' && <NetworkTab server={server} index={index} range={range} setRange={setRange} options={options} />}
    {active === 'access' && <AccessTab server={server} />}
  </main>
}
