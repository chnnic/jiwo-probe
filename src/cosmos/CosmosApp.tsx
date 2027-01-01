// 深空星海主题（主题名 cosmos）。界面移植自 Obsidian Cosmos（MIT，来源说明见 NOTICE.md）：
// 星空背景、地球、图表、下拉和胶囊组件是上游的代码，页面按本站的主控数据重新接了一遍。
// 节点状态（首页）、节点详情、转发链、网络质量都在这一个外壳里切换，弹层和下拉也都是这套主题自己的样子。
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Eye, EyeOff, SlidersHorizontal } from 'lucide-react'
import type { ProbePayload, ProbeServer, ThemeName } from '../types'
import { ThemeSelect } from '../ThemePicker'
import { PasskeyLogin } from '../PasskeyLogin'
import { Twemoji } from '../Twemoji'
import { ProbeLicenseBar } from '../components/ProbeLicenseBar'
import { applyAppearance, effectiveCosmosMode, getThemeOverride, setCosmosMode, useProbe, type CosmosMode } from '../use-probe'
import { isStale, staleDataLabel, snapshotHintLabel } from '../stale-data'
import { useSnapshotHint } from '../use-snapshot-hint'
import { computeRemainingValue, formatMoney } from '../value'
import { upcomingExpiries } from '../renewal'
import { CosmicWebGL, type NavDirection } from './CosmicWebGL'
import { usePopupPosition } from './popupPosition'
import {
  COSMOS_ACCENTS, COSMOS_ACCENT_KEY, COSMOS_MOTIONS, COSMOS_MOTION_KEY, ThemeSettings, applySettings, buildSettings, readAccent, readMotion, saveSetting,
  type CosmosAccent, type CosmosMotion,
} from './cosmos-settings'
import { attentionList, cosmosOverview, reasonText, type CosmosIssue, type CosmosOverview } from './cosmos-model'
import { openNode, readPref, writePref } from './cosmos-ui'
import CosmosHome from './CosmosHome'
import './aura.css'
import './cosmos-jiwo.css'

const CosmosNode = lazy(() => import('./CosmosNode'))
const CosmosForward = lazy(() => import('./CosmosForward'))
const CosmosQuality = lazy(() => import('./CosmosQuality'))

type Route = { page: 'home' } | { page: 'node'; index: number } | { page: 'forward' } | { page: 'network' }
const HIDE_CASH_KEY = 'jiwo-cosmos-hide-cash'

function readRoute(hash = location.hash): Route {
  const node = /^#\/server\/(\d+)$/.exec(hash)
  if (node) return { page: 'node', index: Number(node[1]) }
  return hash === '#/forward' ? { page: 'forward' } : hash === '#/network' ? { page: 'network' } : { page: 'home' }
}

const routeKey = (route: Route) => route.page === 'node' ? `node:${route.index}` : route.page
const routeDepth = (route: Route) => route.page === 'node' ? 1 : 0

function BrandMark() {
  const uid = useId().replace(/:/g, '')
  return <svg viewBox="0 0 24 24" className="aura-brand-mark" aria-hidden="true">
    <defs>
      <linearGradient id={`czRing-${uid}`} x1="100%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="var(--cz-brand-hi)" stopOpacity="0.98" /><stop offset="48%" stopColor="var(--cz-brand)" stopOpacity="0.62" /><stop offset="100%" stopColor="var(--cz-brand)" stopOpacity="0.14" />
      </linearGradient>
      <linearGradient id={`czCrescent-${uid}`} x1="100%" y1="0%" x2="15%" y2="90%">
        <stop offset="0%" stopColor="var(--cz-brand-hi)" stopOpacity="1" /><stop offset="55%" stopColor="var(--cz-brand)" stopOpacity="0.94" /><stop offset="100%" stopColor="var(--cz-brand-lo)" stopOpacity="0.35" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="9.4" fill="none" stroke={`url(#czRing-${uid})`} strokeWidth="1.25" />
    <circle cx="12" cy="12" r="6.7" fill={`url(#czCrescent-${uid})`} />
    <circle cx="10.45" cy="13.35" r="6.15" fill="var(--bg)" />
    <circle cx="18.6" cy="5.4" r="1.25" fill="var(--cz-brand-hi)" />
  </svg>
}

/** 顶栏的弹层：点外面、按 Esc、切页时关掉；关的时候留 170ms 播完收起动画 */
function usePopover(resetKey: string) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const panel = usePopupPosition(open && mounted, 10)
  useEffect(() => { setOpen(false); setMounted(false) }, [resetKey])
  useEffect(() => {
    if (open) { setMounted(true); return }
    const timer = window.setTimeout(() => setMounted(false), 170)
    return () => window.clearTimeout(timer)
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      wrap.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  return { open, mounted, wrap, panel, toggle: () => setOpen((value) => !value), close: () => setOpen(false) }
}

function Popover({ state, label, className = '', children }: { state: ReturnType<typeof usePopover>; label: string; className?: string; children: ReactNode }) {
  if (!state.mounted) return null
  return <div className={`aura-popover ${className} ${state.open ? '' : 'is-closing'}`} ref={state.panel} inert={!state.open} role="dialog" aria-label={label}>{children}</div>
}

/** 顶栏右侧：在线台数（点开看集群读数和需关注的节点）、剩余价值合计 */
function TelemetryDock({ data, overview, issues, error, fromSnapshot, routeId }: { data: ProbePayload; overview: CosmosOverview; issues: CosmosIssue[]; error?: string; fromSnapshot: boolean; routeId: string }) {
  const servers = data.servers || []
  const health = usePopover(routeId)
  const asset = usePopover(routeId)
  const [hideCash, setHideCash] = useState(() => readPref(HIDE_CASH_KEY, '0') === '1')
  const offline = servers.flatMap((server, index) => server.online ? [] : [{ index, name: server.name || `服务器 ${index + 1}` }])
  const busiest = useMemo(() => servers
    .flatMap((server, index) => server.online && typeof server.cpu_pct === 'number' ? [{ index, name: server.name || `服务器 ${index + 1}`, cpu: server.cpu_pct }] : [])
    .sort((a, b) => b.cpu - a.cpu).slice(0, 5), [servers])
  const warned = issues.filter((issue) => issue.reasons[0].kind !== 'offline')
  const tone = error ? 'is-bad' : overview.total > 0 && overview.online === 0 ? 'is-bad' : overview.offline > 0 || issues.some((issue) => issue.reasons[0].level === 'bad') ? 'is-warn' : ''
  const badge = error ? '连接中断' : fromSnapshot ? '稍早的数据' : overview.total === 0 ? '暂无节点' : overview.online === 0 ? '节点全部离线' : overview.offline > 0 || issues.length > 0 ? '部分告警' : '全网正常'
  const values = useMemo(() => {
    if (data.show_price === false) return undefined
    const totals = new Map<string, { amount: number; isCny: boolean; count: number }>()
    for (const server of servers) {
      const value = computeRemainingValue(server)
      if (!value) continue
      const entry = totals.get(value.currency) || { amount: 0, isCny: value.isCny, count: 0 }
      entry.amount += value.value
      entry.count++
      totals.set(value.currency, entry)
    }
    return totals.size ? [...totals].map(([currency, entry]) => ({ currency, ...entry })).sort((a, b) => b.count - a.count) : undefined
  }, [servers, data.show_price])
  const expiries = useMemo(() => upcomingExpiries(servers, Date.now(), 4), [servers])
  const mask = (text: string) => hideCash ? text.replace(/[\d.,]+/, '•••••') : text

  return <div className="aura-hdr-dock">
    <div ref={health.wrap} className="aura-health-wrap">
      <button type="button" className={`aura-hdr-seg ${health.open ? 'is-open' : ''}`} aria-expanded={health.open} aria-haspopup="dialog" title={`集群遥测 · ${badge}`}
        onClick={() => { asset.close(); health.toggle() }}>
        <span className={`aura-dot is-pulse ${tone}`} />
        <span className="aura-hdr-stat"><strong className="aura-hdr-num">{overview.online}</strong><span className="aura-hdr-dim">/{overview.total}</span><span className="aura-hdr-lbl">在线</span></span>
      </button>
      <Popover state={health} label="集群实时遥测">
        <div className="aura-popover-head"><span className="aura-popover-title">集群实时遥测</span><span className={`aura-popover-badge ${tone}`}>{badge}</span></div>
        <div className="aura-popover-metrics cz-metrics-3">
          <div className="aura-popover-metric"><div className="aura-popover-k">CPU 均值</div><div className="aura-popover-v">{overview.cpuAvg === undefined ? '—' : `${overview.cpuAvg.toFixed(1)}%`}</div></div>
          <div className="aura-popover-metric"><div className="aura-popover-k">内存均值</div><div className="aura-popover-v">{overview.memAvg === undefined ? '—' : `${overview.memAvg.toFixed(1)}%`}</div></div>
          <div className="aura-popover-metric"><div className="aura-popover-k">平均延迟</div><div className="aura-popover-v">{overview.latencyMs === undefined ? '—' : `${overview.latencyMs.toFixed(0)} ms`}</div></div>
        </div>
        <div className="aura-popover-list">
          <div className="aura-popover-sub">{offline.length ? '离线节点' : '当前最高 CPU 负载'}</div>
          {(offline.length ? offline.slice(0, 6) : busiest).map((item) => <button key={item.index} type="button" className="aura-popover-item" onClick={() => { health.close(); openNode(item.index) }}>
            <span className="aura-popover-item-name"><Twemoji>{item.name}</Twemoji></span>
            {'cpu' in item ? <span className="aura-popover-item-val tone-gold">{(item.cpu as number).toFixed(1)}%</span> : <span className="aura-popover-item-val tone-bad">OFFLINE</span>}
          </button>)}
        </div>
        {warned.length > 0 && <div className="aura-popover-list">
          <div className="aura-popover-sub">需关注 · {warned.length} 台</div>
          {warned.slice(0, 5).map((issue) => <button key={issue.index} type="button" className="aura-popover-item" onClick={() => { health.close(); openNode(issue.index) }}>
            <span className="aura-popover-item-name"><Twemoji>{issue.name}</Twemoji></span>
            <span className={`aura-popover-item-val tone-${issue.reasons[0].level}`}>{reasonText(issue.reasons[0])}</span>
          </button>)}
        </div>}
        <div className="aura-popover-footnote">{error ? `连接中断，显示最近的数据：${error}` : '主控推送新数据时页面自动更新'}</div>
      </Popover>
    </div>
    {values && <>
      <span className="aura-hdr-sep" aria-hidden="true" />
      <div ref={asset.wrap} className="aura-health-wrap">
        <button type="button" className={`aura-hdr-seg ${asset.open ? 'is-open' : ''}`} aria-expanded={asset.open} aria-haspopup="dialog" title="各服务器剩余价值合计"
          onClick={() => { health.close(); asset.toggle() }}>
          <span className="aura-hdr-lbl">剩余</span>
          {/* 金额要包一层 span：原主题把 .aura-hdr-value 做成网格，只把 span 放进第一格；裸文字会掉到第二行，手机宽度下整颗按钮往下偏 */}
          <strong className="aura-hdr-value"><span>{mask(formatMoney(values[0].amount, values[0].currency, values[0].isCny))}</span></strong>
        </button>
        <Popover state={asset} label="剩余价值">
          <div className="aura-popover-head">
            <span className="aura-popover-title">剩余价值</span>
            <button type="button" className="aura-hdr-eye" aria-pressed={hideCash} title={hideCash ? '显示金额' : '隐藏金额'} aria-label={hideCash ? '显示金额' : '隐藏金额'}
              onClick={() => setHideCash((value) => { writePref(HIDE_CASH_KEY, value ? '0' : '1'); return !value })}>{hideCash ? <EyeOff size={13} /> : <Eye size={13} />}</button>
          </div>
          <div className="aura-popover-metrics">
            {values.map((value) => <div key={value.currency} className="aura-popover-metric">
              <div className="aura-popover-k">{value.currency} · {value.count} 台</div>
              <div className="aura-popover-v">{mask(formatMoney(value.amount, value.currency, value.isCny))}</div>
            </div>)}
          </div>
          {expiries.length > 0 && <div className="aura-popover-list">
            <div className="aura-popover-sub">最近到期</div>
            {expiries.map((item, slot) => <div key={slot} className="aura-popover-item cz-popover-row">
              <span className="aura-popover-item-name"><Twemoji>{item.name}</Twemoji></span>
              <span className={`aura-popover-item-val ${item.days <= 7 ? 'tone-bad' : item.days <= 30 ? 'tone-warn' : 'tone-muted'}`}>{item.days < 0 ? `已过期 ${-item.days} 天` : item.days === 0 ? '今日到期' : `${item.days} 天后`}</span>
            </div>)}
          </div>}
          <div className="aura-popover-footnote">按到期日和续费周期折算，只算填了价格的服务器</div>
        </Popover>
      </div>
    </>}
  </div>
}

/** 主色和动效：访客本机的选择 */
const COSMOS_MODES: { key: CosmosMode; label: string }[] = [{ key: 'dark', label: '深色' }, { key: 'light', label: '浅色' }, { key: 'auto', label: '自动' }]

function SettingsMenu({ accent, motion, mode, onAccent, onMotion, onMode, routeId }: {
  accent: CosmosAccent; motion: CosmosMotion; mode: CosmosMode
  onAccent: (value: CosmosAccent) => void; onMotion: (value: CosmosMotion) => void; onMode: (value: CosmosMode) => void; routeId: string
}) {
  const menu = usePopover(routeId)
  return <div ref={menu.wrap} className="aura-health-wrap">
    <button type="button" className={`aura-hdr-action cz-hdr-icon ${menu.open ? 'is-open' : ''}`} aria-expanded={menu.open} aria-haspopup="dialog" title="外观设置" aria-label="外观设置" onClick={menu.toggle}>
      <SlidersHorizontal size={13} />
    </button>
    <Popover state={menu} label="外观设置" className="cz-settings">
      <div className="aura-popover-head"><span className="aura-popover-title">外观</span></div>
      <div className="aura-popover-sub">明暗</div>
      <div className="cz-swatches" role="radiogroup" aria-label="明暗">
        {COSMOS_MODES.map((item) => <button key={item.key} type="button" role="radio" aria-checked={mode === item.key} className={`cz-swatch ${mode === item.key ? 'is-active' : ''}`}
          title={item.key === 'auto' ? '跟随系统的浅色 / 深色' : undefined} onClick={() => onMode(item.key)}>{item.label}</button>)}
      </div>
      <div className="aura-popover-sub">主色</div>
      <div className="cz-swatches" role="radiogroup" aria-label="主色">
        {COSMOS_ACCENTS.map((item) => <button key={item.key} type="button" role="radio" aria-checked={accent === item.key} className={`cz-swatch ${accent === item.key ? 'is-active' : ''}`} onClick={() => onAccent(item.key)}>
          <i style={{ background: item.color }} aria-hidden="true" />{item.label}
        </button>)}
      </div>
      <div className="aura-popover-sub">动效</div>
      <div className="cz-swatches" role="radiogroup" aria-label="动效">
        {COSMOS_MOTIONS.map((item) => <button key={item.key} type="button" role="radio" aria-checked={motion === item.key} className={`cz-swatch ${motion === item.key ? 'is-active' : ''}`} title={item.hint} onClick={() => onMotion(item.key)}>{item.label}</button>)}
      </div>
      <div className="aura-popover-footnote">{COSMOS_MOTIONS.find((item) => item.key === motion)?.hint}。只保存在这台设备上。</div>
    </Popover>
  </div>
}

function Header({ data, route, overview, issues, error, fromSnapshot, forwardEnabled, qualityEnabled, accent, motion, mode, onAccent, onMotion, onMode, onThemeChange }: {
  data: ProbePayload; route: Route; overview: CosmosOverview; issues: CosmosIssue[]; error?: string; fromSnapshot: boolean; forwardEnabled: boolean; qualityEnabled: boolean
  accent: CosmosAccent; motion: CosmosMotion; mode: CosmosMode
  onAccent: (value: CosmosAccent) => void; onMotion: (value: CosmosMotion) => void; onMode: (value: CosmosMode) => void; onThemeChange: (name: ThemeName | null) => void
}) {
  const title = data.title?.trim() || 'Jiwo Probe'
  const nav = useRef<HTMLElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const progress = useRef<HTMLSpanElement>(null)
  // 主菜单：节点状态 / 转发链 / 网络质量；主控没开转发链、或没有一台服务器配了延迟监控时，对应的那一项不出现
  const items = [
    { key: 'home', label: '节点状态', href: '#/' },
    ...(forwardEnabled ? [{ key: 'forward', label: '转发链', href: '#/forward' }] : []),
    ...(qualityEnabled ? [{ key: 'network', label: '网络质量', href: '#/network' }] : []),
  ]
  const active = route.page === 'forward' || route.page === 'network' ? route.page : 'home'
  // 导航的选中底块：量一次选中项的位置，位移交给 CSS 过渡（只动 transform）
  useLayoutEffect(() => {
    const place = () => {
      const element = nav.current?.querySelector<HTMLElement>('.aura-nav-link.is-active')
      if (!element || !thumb.current) return
      thumb.current.style.transform = `translate3d(${element.offsetLeft}px, ${element.offsetTop}px, 0)`
      thumb.current.style.width = `${element.offsetWidth}px`
      thumb.current.style.height = `${element.offsetHeight}px`
      thumb.current.style.opacity = '1'
    }
    place()
    const observer = new ResizeObserver(place)
    if (nav.current) observer.observe(nav.current)
    return () => observer.disconnect()
  }, [active, items.length])
  // 顶栏底边的阅读进度线：滚动时按帧更新一次 transform
  useEffect(() => {
    let frame = 0
    const sync = () => {
      frame = 0
      const scroller = document.scrollingElement || document.documentElement
      const max = scroller.scrollHeight - scroller.clientHeight
      if (progress.current) progress.current.style.transform = `scaleX(${max > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / max)).toFixed(4) : 0})`
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    sync()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    return () => { if (frame) cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule) }
  }, [])
  const routeId = routeKey(route)
  return <header className="aura-header">
    <div className="aura-header-inner">
      <div className="aura-header-left">
        <a href="#/" className="aura-brand" aria-label={title}>
          {data.logo ? <img src={data.logo} alt="" className="aura-brand-img" /> : <BrandMark />}
          <span><Twemoji>{title}</Twemoji></span>
        </a>
        <nav ref={nav} className="aura-nav" aria-label="主导航">
          <span ref={thumb} className="aura-nav-thumb" aria-hidden="true" />
          {items.map((item) => <a key={item.key} href={item.href} className={`aura-nav-link ${active === item.key ? 'is-active' : ''}`} aria-current={active === item.key ? 'location' : undefined}><span>{item.label}</span></a>)}
        </nav>
      </div>
      <div className="aura-header-right">
        <TelemetryDock data={data} overview={overview} issues={issues} error={error} fromSnapshot={fromSnapshot} routeId={routeId} />
        <SettingsMenu accent={accent} motion={motion} mode={mode} onAccent={onAccent} onMotion={onMotion} onMode={onMode} routeId={routeId} />
        <ThemeSelect value={getThemeOverride()} onChange={onThemeChange} buttonClassName="aura-hdr-action cz-hdr-theme" />
        <PasskeyLogin buttonClassName="aura-hdr-action cz-hdr-icon" iconSize={13} />
      </div>
    </div>
    <span ref={progress} className="cw-scroll-rail" aria-hidden="true" />
  </header>
}

/** 连接中断超过 20 秒，或正在显示稍早的数据时，顶栏下出一条提示 */
function ConnectionBanner({ error, updatedAt, fromSnapshot }: { error?: string; updatedAt?: number; fromSnapshot: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  const watching = !!error || fromSnapshot
  useEffect(() => {
    if (!watching) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [watching])
  // 快照提示按「这份快照显示了多久」计时，不按数据年龄：数据本来就是旧的，按年龄算会一打开就提示
  const snapshotHint = useSnapshotHint(fromSnapshot, updatedAt)
  if (updatedAt === undefined) return null
  const stale = isStale(error, updatedAt, now)
  if (!stale && !snapshotHint) return null
  return <div className={`aura-conn-banner ${stale ? 'is-bad' : 'is-warn'}`} role="status" aria-live="polite">
    <span className={`aura-dot is-pulse ${stale ? 'is-bad' : 'is-warn'}`} />
    <span>{stale ? staleDataLabel(now - updatedAt, updatedAt) : snapshotHintLabel(updatedAt)}</span>
  </div>
}

export default function CosmosApp({ data, error, onThemeChange }: { data: ProbePayload; error?: string; onThemeChange: (name: ThemeName | null) => void }) {
  const servers: ProbeServer[] = data.servers || []
  const { updatedAt, fromSnapshot } = useProbe()
  const [accent, setAccent] = useState<CosmosAccent>(readAccent)
  const [motion, setMotion] = useState<CosmosMotion>(readMotion)
  const [route, setRoute] = useState<Route>(() => readRoute())
  const [navDir, setNavDir] = useState<NavDirection>('init')
  const lastRoute = useRef(route)
  useEffect(() => {
    const onHashChange = () => {
      const next = readRoute()
      const previous = lastRoute.current
      if (routeKey(next) === routeKey(previous)) return
      setNavDir(routeDepth(next) > routeDepth(previous) ? 'deep' : routeDepth(next) < routeDepth(previous) ? 'back' : 'peer')
      lastRoute.current = next
      setRoute(next)
      // 详情页之间切换不动滚动位置；进出详情页的滚动位置由外壳（App.tsx）记和恢复
      if (next.page === 'forward' || previous.page === 'forward' || next.page === 'network' || previous.page === 'network') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  // 明暗：实际生效的是 <html> 上的 dark 类（applyAppearance 按访客选择、主控主题名后缀、系统设置算出来）
  const [, setSchemeTick] = useState(0)
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return
    const listener = () => { if (effectiveCosmosMode() === 'auto') { applyAppearance(); setSchemeTick((value) => value + 1) } }
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  const light = !document.documentElement.classList.contains('dark')
  const mode: CosmosMode = effectiveCosmosMode()
  const settings = useMemo(() => buildSettings(accent, motion, { showGlobe: data.show_globe !== false, light }), [accent, motion, data.show_globe, light])
  useLayoutEffect(() => applySettings(settings), [settings])
  const overview = useMemo(() => cosmosOverview(servers), [servers])
  const issues = useMemo(() => attentionList(servers), [servers])
  const forwardEnabled = data.show_forward !== false && (!!data.show_forward || !!data.forward?.length)
  const qualityEnabled = useMemo(() => servers.some((server) => !!server.ping?.length), [servers])
  const shown: Route = (route.page === 'forward' && !forwardEnabled) || (route.page === 'network' && !qualityEnabled) ? { page: 'home' } : route
  const node = shown.page === 'node' ? servers[shown.index] : undefined
  const title = data.title?.trim() || 'Jiwo Probe'

  return <ThemeSettings.Provider value={settings}>
    <div className="aura-app">
      <CosmicWebGL routeKey={routeKey(shown)} navDir={navDir} pageTransitions={!settings.staticMotion} />
      <Header data={data} route={shown} overview={overview} issues={issues} error={error} fromSnapshot={fromSnapshot} forwardEnabled={forwardEnabled} qualityEnabled={qualityEnabled}
        accent={accent} motion={motion} mode={mode} onThemeChange={onThemeChange}
        onMode={(value) => { setCosmosMode(value); setSchemeTick((tick) => tick + 1) }}
        onAccent={(value) => { saveSetting(COSMOS_ACCENT_KEY, value); setAccent(value) }}
        onMotion={(value) => { saveSetting(COSMOS_MOTION_KEY, value); setMotion(value) }} />
      <ConnectionBanner error={error} updatedAt={updatedAt} fromSnapshot={fromSnapshot} />
      <div key={shown.page} className="cw-page-stage">
        {shown.page === 'home' && <CosmosHome data={data} overview={overview} issues={issues} reveal={navDir !== 'init'} />}
        {shown.page === 'node' && (node
          ? <Suspense fallback={<main className="aura-main aura-node-page" />}><CosmosNode data={data} server={node} index={shown.index} reveal={navDir !== 'init'} /></Suspense>
          : <main className="aura-main"><div className="aura-panel cz-notfound"><strong>没有这台服务器</strong><a className="aura-pill-btn is-active" href="#/">返回节点状态</a></div></main>)}
        {shown.page === 'forward' && <Suspense fallback={<main className="aura-main" />}><CosmosForward data={data} reveal={navDir !== 'init'} /></Suspense>}
        {shown.page === 'network' && <Suspense fallback={<main className="aura-main" />}><CosmosQuality data={data} reveal={navDir !== 'init'} /></Suspense>}
      </div>
      <footer className="aura-footer">
        <div className="aura-footer-inner">
          <div className="aura-footer-left"><span className="aura-footer-dot" aria-hidden="true" /><span className="cz-footer-site"><Twemoji>{title}</Twemoji></span></div>
          <div className="aura-footer-links">
            <a href="https://github.com/chnnic/jiwo-probe" target="_blank" rel="noreferrer">Powered by Jiwo Probe</a>
            <a href="https://github.com/CarterLeo652/dstatus-theme-obsidian-cosmos" target="_blank" rel="noreferrer">界面移植自 Obsidian Cosmos</a>
          </div>
        </div>
      </footer>
      <ProbeLicenseBar badges={data.license_badge} storageKey="jiwo-cosmos-license-anim" className="probe-license-bar cz-license" toggleClassName="probe-license-toggle" />
    </div>
  </ThemeSettings.Provider>
}
