// Pane 主题：厚玻璃面板 + 点阵图表。页面结构与材质参考 Komari Pane 和 Solid Glass（来源说明见 NOTICE.md），
// 代码是照本站数据重新写的：卡片、列表、详情、转发链、地图都是这套主题自己的，不套用其他主题的页面。
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowDown, ArrowDownWideNarrow, ArrowUp, Check, ChevronDown, Globe, LayoutGrid, List, Monitor, Moon, Radio, Search, Sun, TriangleAlert } from 'lucide-react'
import type { ProbePayload, ProbeServer, ThemeName } from '../types'
import { ThemeSelect } from '../ThemePicker'
import { PasskeyLogin } from '../PasskeyLogin'
import { Twemoji } from '../Twemoji'
import { ProviderLogo } from '../ProviderLogo'
import { LazyCard } from '../LazyCard'
import { ProbeLicenseBar } from '../components/ProbeLicenseBar'
import { returnRouteLines } from '../return-routes'
import { applyAppearance, getPaneMode, getThemeOverride, setPaneMode, useProbe } from '../use-probe'
import { useNetworkSpeed } from '../use-network-speed'
import { bytes, hasLeadingFlag, regionFlag, regionLabel } from '../server-format'
import { sharedTrafficUnit } from '../traffic-display'
import { expiryTimestamp, isPermanent } from '../renewal'
import { MAX_CONTROLLER_PING_TARGETS, pingTargetOptions, resolvePingGroups } from '../ping-groups'
import { formatCapacity } from '../probe-overview'
import {
  PANE_SORT_KEYS, PANE_SORT_LABELS, cpuPct, diskPct, groupTabs, loadInfo, mapMarkers, memPct, meterTone, niceSpeedMax, paneStatus, quotaPct,
  selectPaneServers, statusCounts, uptimeShort, utcOffsetLabel, type PaneEvent, type PaneGroupKey, type PaneSortKey, type PaneStatus,
} from './pane-model'
import { recordPaneFrame, type PaneSample } from './pane-live'
import { PaneSchemeContext, PaneSlats } from './PaneSlats'
import { NodeName, Speed, clock, latencyTone, openDetail, pad, readPref, writePref } from './pane-ui'
import './pane.css'

const PaneMap = lazy(() => import('./PaneMap'))
const PaneForward = lazy(() => import('./PaneForward'))

type Mode = 'dark' | 'light' | 'system'
type View = 'cards' | 'table'
const STATUS_LABEL: Record<PaneStatus, string> = { online: '在线', high: '高载', offline: '离线' }

/** 当天的写时分秒，更早的写「月-日 时:分」 */
function eventTime(time: number, now: number): string {
  const date = new Date(time)
  return new Date(now).toDateString() === date.toDateString() ? clock(time) : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function PaneApp({ data, error, onThemeChange }: { data: ProbePayload; error?: string; onThemeChange: (name: ThemeName | null) => void }) {
  const servers = data.servers || []
  const { updatedAt, fromSnapshot } = useProbe()
  const [mode, setMode] = useState<Mode>(() => getPaneMode() ?? 'system')
  const [, setSchemeTick] = useState(0)
  // 跟随系统时，系统切换明暗立刻生效
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return
    const listener = () => { if (getPaneMode() === null) { applyAppearance(); setSchemeTick((value) => value + 1) } }
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  const dark = document.documentElement.classList.contains('dark')
  const live = recordPaneFrame(servers, !fromSnapshot)
  const counts = useMemo(() => statusCounts(servers), [servers])
  const markers = useMemo(() => mapMarkers(servers), [servers])
  const forwardEnabled = data.show_forward !== false && (!!data.show_forward || !!data.forward?.length)
  const showMap = data.show_globe !== false && markers.length > 0
  const title = data.title?.trim() || 'Jiwo Probe'
  return (
    <PaneSchemeContext.Provider value={dark}>
      <div className="pn-app">
        <header className="pn-header">
          <StatusPill counts={counts} error={error} updatedAt={updatedAt} fromSnapshot={fromSnapshot} />
          <nav className="pn-header-controls" aria-label="外观与登录">
            <div className="pn-tray" role="radiogroup" aria-label="明暗模式">
              {([['dark', '深色', Moon], ['light', '浅色', Sun], ['system', '自动（主控写了明暗就跟随主控，否则跟随系统）', Monitor]] as const).map(([key, label, Icon]) => (
                <button key={key} type="button" role="radio" className="pn-tab pn-tab-icon" aria-checked={mode === key} aria-label={label} title={label}
                  onClick={() => { setPaneMode(key === 'system' ? null : key); setMode(key) }}><Icon size={14} /></button>
              ))}
            </div>
            <ThemeSelect value={getThemeOverride()} onChange={onThemeChange} buttonClassName="pn-ctl pn-ctl-square" />
            <PasskeyLogin buttonClassName="pn-ctl pn-ctl-square" iconSize={15} />
          </nav>
        </header>
        <main className="pn-main">
          <div className="pn-hero">
            <h1 className="pn-wordmark" title={title}>{data.logo && <img src={data.logo} alt="" />}<Twemoji>{title}</Twemoji></h1>
            <section className="pn-overview" data-map={showMap || undefined} aria-label="概览">
              {showMap && <div className="pn-panel pn-overview-map">
                <div className="pn-panel-head">
                  <h2><Globe size={15} />全球节点分布</h2>
                  <MapClock />
                  <p className="pn-legend">{(['online', 'high', 'offline'] as const).map((status) => <span key={status}><i className="pn-dot" data-tone={status} />{STATUS_LABEL[status]}</span>)}</p>
                </div>
                <Suspense fallback={<div className="pn-map pn-map-pending" />}><PaneMap markers={markers} onOpen={openDetail} /></Suspense>
              </div>}
              <NetworkPanel servers={servers} samples={live.samples} />
              <EventsPanel events={live.events} />
            </section>
          </div>
          {forwardEnabled && <Suspense fallback={null}><PaneForward data={data} /></Suspense>}
          <NodesPanel servers={servers} />
        </main>
        <footer className="pn-footer">
          <span>Powered by <a href="https://github.com/chnnic/jiwo-probe" target="_blank" rel="noreferrer">Jiwo Probe</a></span>
          <span>界面参考 <a href="https://github.com/PRSSTRA/komari-theme-pane" target="_blank" rel="noreferrer">Komari Pane</a> · <a href="https://github.com/deeplethe/solid-glass" target="_blank" rel="noreferrer">Solid Glass</a></span>
        </footer>
        <ProbeLicenseBar badges={data.license_badge} storageKey="jiwo-pane-license-anim" className="probe-license-bar pn-license" toggleClassName="probe-license-toggle" />
      </div>
    </PaneSchemeContext.Provider>
  )
}

// 左上角状态胶囊：在线台数 + 连接状态，点开看三种状态的台数和最近同步时间
function StatusPill({ counts, error, updatedAt, fromSnapshot }: { counts: ReturnType<typeof statusCounts>; error?: string; updatedAt?: number; fromSnapshot: boolean }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  const online = counts.online + counts.high
  const tone = error ? 'offline' : counts.offline > 0 || counts.high > 0 ? 'high' : 'online'
  const link = error ? '连接中断' : fromSnapshot ? '稍早的数据' : '实时'
  return <div className="pn-status" ref={root}>
    <button type="button" className="pn-ctl pn-status-pill" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
      <i className="pn-dot" data-tone={tone} /><span><b className="pn-mono">{online}/{counts.total}</b> 在线</span><small>{link}</small><ChevronDown size={13} />
    </button>
    {open && <div className="pn-pop pn-status-menu" role="dialog" aria-label="探针状态">
      <dl>
        {(['online', 'high', 'offline'] as const).map((status) => <div key={status}><dt><i className="pn-dot" data-tone={status} />{STATUS_LABEL[status]}</dt><dd className="pn-mono">{counts[status]}</dd></div>)}
        <div><dt>最近同步</dt><dd className="pn-mono">{updatedAt ? clock(updatedAt) : '—'}</dd></div>
        <div><dt>数据通道</dt><dd>{link}</dd></div>
      </dl>
      <p>{error ? `连接中断，显示最近数据：${error}` : '主控推送新数据时页面自动更新，不需要手动刷新。'}</p>
    </div>}
  </div>
}

// 本地时区 + 时分秒，每秒只刷新这一小块
function MapClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <span className="pn-clock pn-mono"><span>{utcOffsetLabel(now.getTimezoneOffset())}</span><time dateTime={now.toISOString()}>{clock(now.getTime())}</time></span>
}

function NetworkPanel({ servers, samples }: { servers: ProbeServer[]; samples: PaneSample[] }) {
  const networkSpeed = useNetworkSpeed()
  const { networkSpeedUnit } = useProbe()
  const total = useMemo(() => servers.reduce((sum, server) => sum + (server.traffic_used ?? server.traffic_used_total ?? 0), 0), [servers])
  const up = useMemo(() => samples.map((sample) => sample.up), [samples])
  const down = useMemo(() => samples.map((sample) => sample.down), [samples])
  const times = useMemo(() => samples.map((sample) => Math.round(sample.at / 1000)), [samples])
  const last = samples[samples.length - 1]
  const rows = [
    { key: 'up', label: '上行', Icon: ArrowUp, values: up, current: last?.up ?? 0 },
    { key: 'down', label: '下行', Icon: ArrowDown, values: down, current: last?.down ?? 0 },
  ] as const
  return <div className="pn-panel pn-overview-network">
    <div className="pn-panel-head"><h2><Activity size={15} />网络与流量</h2><span className="pn-head-meta">本期合计 <b className="pn-mono">{bytes(total, true, sharedTrafficUnit(servers))}</b></span></div>
    {rows.map(({ key, label, Icon, values, current }) => {
      const max = niceSpeedMax(Math.max(0, ...values), networkSpeedUnit)
      return <section className="pn-net-row" key={key} aria-label={`全站${label}`}>
        <p className="pn-net-head"><span><Icon size={12} />{label}</span><strong className="pn-mono"><Speed text={networkSpeed(current)} /></strong></p>
        <div className="pn-chart">
          <PaneSlats values={values} times={times} max={max} tone={key} label={`全站${label}走势`} format={networkSpeed} height={84} live />
          <p className="pn-axis pn-mono"><span>{networkSpeed(max).replace(' ', '')}</span><span>{networkSpeed(max / 2).replace(' ', '')}</span><span /></p>
        </div>
        <p className="pn-timeline pn-mono"><span>{samples.length ? clock(samples[0].at) : '--:--:--'}</span><span>{last ? clock(last.at) : '--:--:--'}</span></p>
      </section>
    })}
  </div>
}

function EventsPanel({ events }: { events: PaneEvent[] }) {
  const [filter, setFilter] = useState<'all' | 'alert'>('all')
  const visible = filter === 'alert' ? events.filter((event) => event.tone !== 'ok') : events
  const alerts = events.filter((event) => event.tone !== 'ok').length
  const now = Date.now()
  return <div className="pn-panel pn-overview-events">
    <div className="pn-panel-head">
      <h2><Radio size={15} />实时事件{alerts > 0 && <span className="pn-count pn-mono"><i className="pn-dot" data-tone="offline" />{alerts}</span>}</h2>
      <div className="pn-tray" role="radiogroup" aria-label="事件筛选">
        <button type="button" role="radio" className="pn-tab" aria-checked={filter === 'all'} onClick={() => setFilter('all')}><List size={13} />全部</button>
        <button type="button" role="radio" className="pn-tab" aria-checked={filter === 'alert'} onClick={() => setFilter('alert')}><TriangleAlert size={13} />异常</button>
      </div>
    </div>
    {visible.length ? <ol className="pn-events">{visible.map((event) => {
      const flag = hasLeadingFlag(event.name) ? '' : regionFlag(event.region)
      return <li key={event.id}><button type="button" onClick={() => openDetail(event.index)}>
        <i className="pn-dot" data-tone={event.tone === 'danger' ? 'offline' : event.tone === 'warn' ? 'high' : 'online'} />
        <span className="pn-event-name">{flag && <Twemoji className="pn-flag">{flag}</Twemoji>}<Twemoji>{event.name}</Twemoji></span>
        <time className="pn-mono">{eventTime(event.at, now)}</time>
        <span className="pn-event-detail">{event.title}{event.detail && ` · ${event.detail}`}</span>
      </button></li>
    })}</ol> : <p className="pn-empty">{events.length ? '没有异常事件' : '一切正常，暂无事件'}</p>}
  </div>
}

function NodesPanel({ servers }: { servers: ProbeServer[] }) {
  const [group, setGroup] = useState<PaneGroupKey>('all')
  const [query, setQuery] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(() => readPref('jiwo-pane-online', '0') === '1')
  const [view, setView] = useState<View>(() => readPref('jiwo-pane-view', 'cards') === 'table' ? 'table' : 'cards')
  const [sort, setSort] = useState<PaneSortKey>(() => { const saved = readPref('jiwo-pane-sort', 'default'); return (PANE_SORT_KEYS as string[]).includes(saved) ? saved as PaneSortKey : 'default' })
  const tabs = useMemo(() => groupTabs(servers), [servers])
  // 分组里的服务器没了（比如主控换了列表）就回到「全部」
  const activeGroup = tabs.some((tab) => tab.key === group) ? group : 'all'
  const visible = useMemo(() => selectPaneServers(servers, { group: activeGroup, query, onlineOnly, sort }), [servers, activeGroup, query, onlineOnly, sort])
  return <section className="pn-panel pn-nodes" aria-label="服务器">
    <div className="pn-toolbar">
      <div className="pn-tray pn-group-tabs" role="tablist" aria-label="按大洲分组">
        {tabs.map((tab) => <button key={tab.key} type="button" role="tab" className="pn-tab" aria-selected={activeGroup === tab.key} onClick={() => setGroup(tab.key)}>{tab.label}<small className="pn-mono">{tab.count}</small></button>)}
      </div>
      <div className="pn-toolbar-controls">
        <label className="pn-field pn-search"><Search size={14} /><input type="search" aria-label="搜索服务器" placeholder="搜索节点、地区、CPU、服务商…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <button type="button" className="pn-ctl pn-toggle" aria-pressed={onlineOnly} onClick={() => { setOnlineOnly(!onlineOnly); writePref('jiwo-pane-online', onlineOnly ? '0' : '1') }}>
          {onlineOnly ? <Check size={13} /> : <i className="pn-dot" data-tone="online" />}仅看在线
        </button>
        <div className="pn-tray" role="radiogroup" aria-label="视图">
          <button type="button" role="radio" className="pn-tab" aria-checked={view === 'cards'} aria-label="卡片视图" onClick={() => { setView('cards'); writePref('jiwo-pane-view', 'cards') }}><LayoutGrid size={14} /><span>卡片</span></button>
          <button type="button" role="radio" className="pn-tab" aria-checked={view === 'table'} aria-label="列表视图" onClick={() => { setView('table'); writePref('jiwo-pane-view', 'table') }}><List size={14} /><span>列表</span></button>
        </div>
        <label className="pn-field pn-sort"><ArrowDownWideNarrow size={14} />
          <select aria-label="排序" value={sort} onChange={(event) => { const next = event.target.value as PaneSortKey; setSort(next); writePref('jiwo-pane-sort', next) }}>
            {PANE_SORT_KEYS.map((key) => <option key={key} value={key}>{PANE_SORT_LABELS[key]}</option>)}
          </select><ChevronDown size={13} />
        </label>
      </div>
    </div>
    {!visible.length ? <p className="pn-empty">{servers.length ? '没有符合条件的服务器' : '暂无服务器数据，等待主控上报'}</p>
      : view === 'cards' ? <div className="pn-card-grid">{visible.map(({ server, index }) => (
        <LazyCard key={index} className="pn-card pn-node" name={server.name || `服务器 ${index + 1}`} estimatedHeight={344}><PaneCard server={server} index={index} /></LazyCard>
      ))}</div>
      : <PaneTable rows={visible} />}
  </section>
}

function useDetailLink(index: number) {
  return {
    onClick: () => openDetail(index),
    onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDetail(index) } },
    role: 'button' as const,
    tabIndex: 0,
  }
}

function Meter({ label, percent, detail, value }: { label: string; percent?: number; detail?: string; /** 没有上限可比时（不限流量）直接写数值，占用条留空 */ value?: string }) {
  const tone = meterTone(percent)
  return <div className="pn-meter">
    <p><span>{label}</span><strong className="pn-mono" data-tone={tone}>{value ?? (percent === undefined ? '–' : `${percent.toFixed(percent >= 99.95 || label !== 'CPU' ? 0 : 1)}%`)}</strong>{detail && <small className="pn-mono">{detail}</small>}</p>
    {value === undefined
      ? <span className="pn-well" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent === undefined ? undefined : Math.round(percent)}>
        <i data-tone={tone} style={{ transform: `scaleX(${Math.max(0, Math.min(100, percent ?? 0)) / 100})` }} />
      </span>
      : <span className="pn-well" aria-hidden="true" />}
  </div>
}

function StatusBadge({ server }: { server: ProbeServer }) {
  const status = paneStatus(server)
  return <span className="pn-badge pn-mono" data-tone={status} title={status === 'offline' ? '离线' : `已运行 ${uptimeShort(server.uptime)}${status === 'high' ? '，负载偏高' : ''}`}>
    <i className="pn-dot" data-tone={status} />{status === 'offline' ? '离线' : uptimeShort(server.uptime)}
  </span>
}

function readSavedTargets(key: string): Array<string | null> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    return Array.isArray(value) ? value.slice(0, MAX_CONTROLLER_PING_TARGETS).map((item) => typeof item === 'string' ? item : null) : []
  } catch { return [] }
}

/** 卡片上的延迟组：目标按主控探测点 / 后台变量解析（见 ping-groups.ts），访客在其他主题里选过的目标同样生效 */
export function useCardPing(server: ProbeServer, index: number) {
  const { pingGroups: config } = useProbe()
  const options = useMemo(() => pingTargetOptions(server.ping || []), [server.ping])
  const storageKey = `jiwo-ping-groups-v1:${JSON.stringify([server.name || `#${index}`, config])}`
  const saved = useMemo(() => readSavedTargets(storageKey), [storageKey])
  return useMemo(() => options.some((option) => option.series) ? resolvePingGroups(options, config, saved) : [], [options, config, saved])
}

function CardPing({ server, index }: { server: ProbeServer; index: number }) {
  const groups = useCardPing(server, index)
  if (!groups.length) return null
  return <dl className="pn-ping" data-count={groups.length}>{groups.map((group, slot) => {
    const series = group.target?.series
    const ms = series?.current_ms, loss = series?.loss_pct
    return <div key={slot} title={group.fallback ? `${group.requested || '默认目标'} 未命中，使用 ${group.target?.label}` : group.target?.label}>
      <dt>{group.target?.label || '未配置'}</dt>
      <dd className="pn-mono" data-tone={series ? latencyTone(ms, loss) : undefined}>
        {!series ? '—' : ms === undefined || ms < 0 ? '超时' : <>{ms.toFixed(0)}<small>ms</small></>}
        {series && loss !== undefined && loss > 0 && <em>{loss.toFixed(loss >= 10 ? 0 : 1)}%</em>}
      </dd>
    </div>
  })}</dl>
}

function expiryText(server: ProbeServer): { text: string; tone?: 'bad' | 'warn' } | undefined {
  if (isPermanent(server)) return { text: '永久' }
  const at = expiryTimestamp(server)
  if (at === undefined) return undefined
  const days = Math.ceil((at - Date.now()) / 86400000)
  return days < 0 ? { text: `过期 ${-days} 天`, tone: 'bad' } : { text: days === 0 ? '今天到期' : `${days} 天`, tone: days <= 7 ? 'bad' : days <= 30 ? 'warn' : undefined }
}

const PaneCard = memo(function PaneCard({ server, index }: { server: ProbeServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const link = useDetailLink(index)
  const name = server.name || `服务器 ${index + 1}`
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? memPct(server) : undefined
  const load = server.online ? loadInfo(server) : undefined
  const quota = server.traffic_limit ? quotaPct(server) : undefined
  const used = server.traffic_used ?? server.traffic_used_total
  const expiry = expiryText(server)
  const { lines: routeLines, hasV6 } = returnRouteLines(server)
  const routes = routeLines.filter((line) => line.known || line.v6)
  return (
    <article className="pn-card pn-node" data-status={paneStatus(server)} {...link} aria-label={`${name}${server.online ? '' : '（离线）'}，查看详情`}>
      <header><NodeName server={server} index={index} /><StatusBadge server={server} /></header>
      <Meter label="CPU" percent={cpu} detail={load ? `Load ${load.load1.toFixed(2)}` : undefined} />
      <Meter label="内存" percent={mem} detail={server.mem_total ? formatCapacity(server.mem_used || 0, server.mem_total) : undefined} />
      <Meter label="磁盘" percent={diskPct(server)} detail={server.disk_total ? formatCapacity(server.disk_used || 0, server.disk_total) : undefined} />
      {/* 不限流量的服务器没有占比可算：照样占一行，写本期已用流量 */}
      {quota !== undefined
        ? <Meter label="流量" percent={quota} detail={`${bytes(server.traffic_used, true, server.traffic_unit)} / ${bytes(server.traffic_limit, false, server.traffic_unit)}`} />
        : <Meter label="流量" value={used === undefined ? '–' : bytes(used, true, server.traffic_unit)} detail="不限" />}
      <div className="pn-inset pn-traffic pn-mono">
        <span><ArrowUp size={11} /><Speed text={networkSpeed(server.online ? server.upload_speed : 0)} /></span>
        <span><ArrowDown size={11} /><Speed text={networkSpeed(server.online ? server.download_speed : 0)} /></span>
        <span className="is-total"><ArrowUp size={11} />{bytes(server.traffic_used_up ?? server.cumulative_up, true, server.traffic_unit)}</span>
        <span className="is-total"><ArrowDown size={11} />{bytes(server.traffic_used_down ?? server.cumulative_down, true, server.traffic_unit)}</span>
      </div>
      <CardPing server={server} index={index} />
      {(server.provider_name || routes.length > 0 || expiry) && <footer className="pn-tags">
        {server.provider_name && <span className="pn-tag"><ProviderLogo path={server.provider_logo} size={12} />{server.provider_name}</span>}
        {/* 每家一个标签。这台有 IPv6 回程时：同线写「4·6 线路」，不同线写「v4 线路 | v6 线路」，只有一种就只标那一种；各按自己是不是精品线路上色。没有 IPv6 的服务器只写线路名 */}
        {routes.map((line) => <span key={line.carrier} className="pn-tag" data-premium={(!hasV6 && line.premium) || undefined} title={`${line.label}回程${line.v6 ? ` · IPv4 ${line.routeType} · IPv6 ${line.v6.routeType}` : ''}`}>
          {hasV6
            ? <>
                {line.known && <i data-premium={line.premium || undefined}><small>{line.same ? '4·6' : 'v4'}</small>{line.routeType}</i>}
                {line.v6 && !line.same && <i data-premium={line.v6.premium || undefined}><small>v6</small>{line.v6.routeType}</i>}
              </>
            : line.routeType}
        </span>)}
        {expiry && <span className="pn-tag" data-tone={expiry.tone} title="到期时间">{expiry.text}</span>}
      </footer>}
    </article>
  )
})

function TableBar({ percent }: { percent?: number }) {
  const tone = meterTone(percent)
  return <span className="pn-table-meter"><strong className="pn-mono" data-tone={tone}>{percent === undefined ? '–' : `${percent.toFixed(0)}%`}</strong><span className="pn-well"><i data-tone={tone} style={{ transform: `scaleX(${Math.max(0, Math.min(100, percent ?? 0)) / 100})` }} /></span></span>
}

const PaneRow = memo(function PaneRow({ server, index }: { server: ProbeServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const link = useDetailLink(index)
  const status = paneStatus(server)
  const groups = useCardPing(server, index)
  const best = groups.map((group) => group.target?.series).find((series) => series && series.current_ms >= 0)
  const place = [regionLabel(server), server.provider_name].filter(Boolean).join(' · ')
  return <tr data-status={status} {...link} role="row" aria-label={`${server.name || `服务器 ${index + 1}`}，查看详情`}>
    <th scope="row"><i className="pn-dot" data-tone={status} /><span><NodeName server={server} index={index} />{place && <small>{place}</small>}</span></th>
    <td><TableBar percent={server.online ? cpuPct(server) : undefined} /></td>
    <td><TableBar percent={server.online ? memPct(server) : undefined} /></td>
    <td><TableBar percent={diskPct(server)} /></td>
    <td className="pn-mono pn-pair"><span><ArrowUp size={11} /><Speed text={networkSpeed(server.online ? server.upload_speed : 0)} /></span><span><ArrowDown size={11} /><Speed text={networkSpeed(server.online ? server.download_speed : 0)} /></span></td>
    <td className="pn-mono pn-pair"><span><ArrowUp size={11} />{bytes(server.traffic_used_up ?? server.cumulative_up, true, server.traffic_unit)}</span><span><ArrowDown size={11} />{bytes(server.traffic_used_down ?? server.cumulative_down, true, server.traffic_unit)}</span></td>
    <td className="pn-mono" data-tone={best ? latencyTone(best.current_ms, best.loss_pct) : undefined}>{best ? <>{best.current_ms.toFixed(0)}<small>ms</small></> : '–'}</td>
    <td className="pn-mono pn-uptime">{status === 'offline' ? '离线' : uptimeShort(server.uptime)}</td>
  </tr>
})

function PaneTable({ rows }: { rows: { server: ProbeServer; index: number }[] }) {
  return <div className="pn-table-scroll"><table className="pn-table">
    <thead><tr><th scope="col">节点 / 区域</th><th scope="col">CPU</th><th scope="col">内存</th><th scope="col">磁盘</th><th scope="col">实时速率</th><th scope="col">本期流量</th><th scope="col">延迟</th><th scope="col">在线时长</th></tr></thead>
    <tbody>{rows.map(({ server, index }) => <PaneRow key={index} server={server} index={index} />)}</tbody>
  </table></div>
}
