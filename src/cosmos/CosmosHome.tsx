// 深空星海主题的首页：星图概览（在线台数、地球、地区）、读数条、工具栏、卡片 / 列表。
// 结构照 Obsidian Cosmos 的 HomePage / CommandHero（来源说明见 NOTICE.md）。
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Activity, ChevronDown, ChevronRight, LayoutGrid, List, Search, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { Twemoji } from '../Twemoji'
import { useNetworkSpeed } from '../use-network-speed'
import { bytes } from '../server-format'
import { sharedTrafficUnit } from '../traffic-display'
import { useProbe } from '../use-probe'
import { setPingFamily, usePingFamily } from '../ping-family'
import { isIpv6Ping } from '../ping-groups'
import { StarMapGlobe } from './StarMapGlobe'
import { SlidingPillGroup } from './SlidingPillGroup'
import { TitaniumSelect } from './TitaniumSelect'
import { ChartPoint } from './ChartPoint'
import { buildSmoothSeries } from './spline'
import { useThemeSettings } from './cosmos-settings'
import {
  COSMOS_SORT_KEYS, COSMOS_SORT_LABELS, cosmosRegions, groupTabs, reasonText, selectServers,
  type CosmosGroupKey, type CosmosIssue, type CosmosOverview, type CosmosSortKey, type CosmosStatusFilter,
} from './cosmos-model'
import { nodeHref, readPref, usePageReveal, writePref } from './cosmos-ui'
import { NodeGrid, NodeTable, type NetMode } from './CosmosCard'

const VIEW_KEY = 'jiwo-cosmos-view'
const NET_KEY = 'jiwo-cosmos-net'
const SORT_KEY = 'jiwo-cosmos-sort'
const WAVE_SLOTS = 40
const REGION_MAP = { view: '3d' as const, arcs: true, speed: true, hideMobile: false }

// 全站合计网速的最近 40 个样本：记在模块里，切到详情页再回来曲线还在
const waveIn: number[] = []
const waveOut: number[] = []
let waveStamp: ProbeServer[] | undefined

function recordWave(servers: ProbeServer[], overview: CosmosOverview, live: boolean) {
  if (!live || waveStamp === servers) return
  waveStamp = servers
  waveIn.push(overview.speedIn)
  waveOut.push(overview.speedOut)
  if (waveIn.length > WAVE_SLOTS) { waveIn.shift(); waveOut.shift() }
}

/** 合计网速的小波形：每来一份数据重画一次，不逐帧滚动 */
function ThroughputWave({ overview }: { overview: CosmosOverview }) {
  const uid = useId().replace(/:/g, '')
  const networkSpeed = useNetworkSpeed()
  const peak = Math.max(1, ...waveIn, ...waveOut) * 1.18
  const options = { width: 240, height: 40, padTop: 6, padBottom: 4, max: peak, yExponent: 0.72 }
  // 样本不足一屏时前面用最早的值补平：曲线始终铺满，新样本落在右端
  const padded = (values: number[]) => values.length ? [...Array.from({ length: WAVE_SLOTS - values.length }, () => values[0]), ...values] : []
  const inbound = buildSmoothSeries(padded(waveIn), options)
  const outbound = buildSmoothSeries(padded(waveOut), options)
  return <div className="cw-m-col cw-m-col-wave">
    <div className="cw-m-wave-top">
      <span className="cw-m-k">THROUGHPUT</span>
      <span className="cw-m-speeds">
        <span className="aura-node-speed tone-gold"><span>↓ {networkSpeed(overview.speedIn)}</span></span>
        <span className="aura-node-speed tone-ice"><span>↑ {networkSpeed(overview.speedOut)}</span></span>
      </span>
    </div>
    <svg className="cw-wave-svg" aria-hidden="true">
      <svg viewBox="0 0 240 40" width="100%" height="100%" preserveAspectRatio="none" overflow="visible">
        <defs>
          <linearGradient id={`czWaveArea-${uid}`} gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="38">
            <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.28" /><stop offset="65%" stopColor="var(--gold)" stopOpacity="0.06" /><stop offset="100%" stopColor="var(--gold)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" y1="20" x2="240" y2="20" stroke="rgba(var(--ink-rgb), 0.06)" strokeWidth="0.75" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
        <line x1="0" y1="36.5" x2="240" y2="36.5" stroke="rgba(var(--ink-rgb), 0.09)" strokeWidth="0.75" vectorEffect="non-scaling-stroke" />
        {inbound.area && <path d={inbound.area} fill={`url(#czWaveArea-${uid})`} />}
        {outbound.line && <path d={outbound.line} fill="none" stroke="var(--ice)" strokeOpacity="0.82" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {inbound.line && <path d={inbound.line} fill="none" stroke="var(--gold)" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      {inbound.endPt && <g className="cw-wave-beacon"><ChartPoint color="var(--gold)" x="100%" y={`${inbound.endPt.y / 40 * 100}%`} /></g>}
    </svg>
  </div>
}

/** 有节点需要关注时，星图下出一条提示；点开列出每台的原因 */
function HomeHealth({ issues, total }: { issues: CosmosIssue[]; total: number }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const panelId = useId()
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  const first = issues[0]
  if (!first) return null
  const offline = issues.filter((issue) => issue.reasons[0].kind === 'offline').length
  const tone = offline >= Math.max(1, total * 0.3) || issues.some((issue) => issue.reasons[0].level === 'bad') ? 'bad' : 'warn'
  return <div className="cw-home-health" ref={wrap}>
    <button type="button" className="cw-home-health-trigger" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
      <span className={`cw-home-health-status tone-${tone}`}><Activity size={14} aria-hidden="true" />{issues.length} 台需关注</span>
      <span className="cw-home-health-preview">
        <span className="cw-home-health-preview-name"><Twemoji>{first.name}</Twemoji></span>{' '}
        <span className="cw-home-health-preview-reason">{first.reasons[0].label}</span>{' '}
        {first.reasons[0].reading && <span className="cw-home-health-preview-reading">{first.reasons[0].reading}</span>}
      </span>
      <ChevronDown size={14} aria-hidden="true" className="cw-home-health-caret" />
    </button>
    {open && <div id={panelId} className="aura-popover cw-home-health-report" aria-label="节点健康详情" role="region">
      <div className="aura-popover-head"><span className="aura-popover-title">节点健康详情</span></div>
      {issues.map((issue) => <div className="cw-home-health-entry" key={issue.index}>
        <div>
          <div className="cw-home-health-node"><Twemoji>{issue.name}</Twemoji></div>
          {issue.reasons.map((reason) => <div key={reason.kind} className={`cw-home-health-reason tone-${reason.level}`}>{reasonText(reason)}</div>)}
        </div>
        <a href={nodeHref(issue.index)} className="cw-home-health-link" aria-label={`查看节点详情 ${issue.name}`}>节点详情<ChevronRight size={12} aria-hidden="true" /></a>
      </div>)}
    </div>}
  </div>
}

export default function CosmosHome({ data, overview, issues, reveal }: { data: ProbePayload; overview: CosmosOverview; issues: CosmosIssue[]; reveal: boolean }) {
  const revealClass = usePageReveal(reveal)
  const servers = data.servers || []
  const { fromSnapshot } = useProbe()
  const family = usePingFamily()
  const settings = useThemeSettings()
  const networkSpeed = useNetworkSpeed()
  recordWave(servers, overview, !fromSnapshot)
  const regions = useMemo(() => cosmosRegions(servers), [servers])
  const groups = useMemo(() => groupTabs(servers), [servers])
  const [group, setGroup] = useState<CosmosGroupKey>('all')
  const [region, setRegion] = useState('')
  const [hoveredRegion, setHoveredRegion] = useState('')
  const [status, setStatus] = useState<CosmosStatusFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSortState] = useState<CosmosSortKey>(() => {
    const saved = readPref(SORT_KEY, 'default') as CosmosSortKey
    return COSMOS_SORT_KEYS.includes(saved) ? saved : 'default'
  })
  const [view, setViewState] = useState<'cards' | 'table'>(() => readPref(VIEW_KEY, 'cards') === 'table' ? 'table' : 'cards')
  const [netMode, setNetModeState] = useState<NetMode>(() => readPref(NET_KEY, 'isp') === 'aggregate' ? 'aggregate' : 'isp')
  const search = useRef<HTMLInputElement>(null)
  const setSort = (value: CosmosSortKey) => { writePref(SORT_KEY, value); setSortState(value) }
  const setView = (value: 'cards' | 'table') => { writePref(VIEW_KEY, value); setViewState(value) }
  const setNetMode = (value: NetMode) => { writePref(NET_KEY, value); setNetModeState(value) }
  const activeGroup = groups.some((item) => item.key === group) ? group : 'all'
  const activeRegion = regions.some((item) => item.key === region) ? region : ''
  const rows = useMemo(() => selectServers(servers, { group: activeGroup, region: activeRegion, status, query, sort }), [servers, activeGroup, activeRegion, status, query, sort])
  const showNetwork = useMemo(() => servers.some((server) => server.ping?.length), [servers])
  const hasV6 = useMemo(() => servers.some((server) => server.ping?.some(isIpv6Ping)), [servers])
  // 「/」聚焦搜索框
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      event.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const showGlobe = settings.showGlobe && regions.length > 0
  const unit = sharedTrafficUnit(servers)
  const filtered = activeGroup !== 'all' || !!activeRegion || status !== 'all' || !!query.trim()

  return <main className={`aura-main ${revealClass}`}>
    <section className="cw-hero" aria-label="星图概览">
      <div className="cw-hero-inner">
        <div className={`cw-hero-top ${showGlobe ? 'has-globe' : ''}`}>
          <div className="cw-hero-left">
            <div className="cw-eyebrow">
              <span className="cw-eyebrow-num">00</span><span className="cw-eyebrow-lbl">OBSERVATORY</span><span className="cw-eyebrow-rule" aria-hidden="true" />
              <span className="cw-eyebrow-site"><Twemoji>{data.title?.trim() || 'Jiwo Probe'}</Twemoji></span>
            </div>
            <div className="cw-hero-head">
              <div className="cw-hero-figure" aria-label={`${overview.online} / ${overview.total} 台在线`}>
                <span className="cw-fig-online">{overview.online}</span><span className="cw-fig-slash">/</span><span className="cw-fig-total">{overview.total}</span>
                <span className="cw-fig-unit">NODES ONLINE</span>
              </div>
              <p className="cw-hero-lead">
                <span>{overview.total ? `${overview.onlinePct}% 节点在线` : '暂无节点'}</span>
                {overview.latencyMs !== undefined && <><span className="cw-dot-sep">·</span><span>全网均延 {overview.latencyMs.toFixed(0)} ms</span></>}
                {regions.length > 0 && <><span className="cw-dot-sep">·</span><span>{regions.length} 个区域星群互联</span></>}
              </p>
              <HomeHealth issues={issues} total={overview.total} />
            </div>
            {regions.length > 0 && <div className="cw-region-row">
              <span className="cw-region-k">CONSTELLATIONS</span>
              <div className="cw-region-tags" onPointerLeave={() => setHoveredRegion('')}>
                {regions.map((item) => {
                  const active = activeRegion === item.key
                  return <button key={item.key} type="button" aria-pressed={active} className={`cw-region-tag ${active ? 'is-active' : ''}`}
                    onClick={() => setRegion(active ? '' : item.key)} onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHoveredRegion(item.key) }}>
                    <span className="cz-flag"><Twemoji>{item.flag}</Twemoji></span><span>{item.label}</span><span className="cw-region-n">{item.online}/{item.total}</span>
                  </button>
                })}
              </div>
            </div>}
          </div>
          {showGlobe && <StarMapGlobe regions={regions} regionMap={REGION_MAP} formatSpeed={networkSpeed} selectedRegion={activeRegion}
            hoveredRegion={settings.hoverRegion ? hoveredRegion : ''} onInteractionStart={() => setHoveredRegion('')} onSelectRegion={(key) => setRegion(key === activeRegion ? '' : key)} />}
        </div>
        <div className="cw-metrics-strip">
          <div className="cw-m-col">
            <div className="cw-m-k">CPU AVG</div>
            <div className="cw-m-v">{overview.cpuAvg === undefined ? '—' : `${overview.cpuAvg.toFixed(1)}%`}</div>
            <div className="cw-m-sub">{overview.cpuAvg === undefined ? '暂无在线样本' : overview.cpuHigh > 0 ? `${overview.cpuHigh} 台高负载` : '算力充裕'}</div>
          </div>
          <div className="cw-m-col">
            <div className="cw-m-k">MEMORY AVG</div>
            <div className="cw-m-v">{overview.memAvg === undefined ? '—' : `${overview.memAvg.toFixed(1)}%`}</div>
            <div className="cw-m-sub">{overview.memAvg === undefined ? '暂无在线样本' : overview.memHigh > 0 ? `${overview.memHigh} 台偏高` : '运行平稳'}</div>
          </div>
          <div className="cw-m-col">
            <div className="cw-m-k">{overview.todayTraffic === undefined ? 'PERIOD TRAFFIC' : 'TODAY TRAFFIC'}</div>
            <div className="cw-m-v">{bytes(overview.todayTraffic ?? overview.periodUsed, true, unit)}</div>
            <div className="cw-m-sub">{overview.todayTraffic === undefined ? '各台本期已用合计' : `周期 ${bytes(overview.periodUsed, true, unit)}`}</div>
          </div>
          <ThroughputWave overview={overview} />
        </div>
      </div>
    </section>

    <div className="aura-toolbar">
      <div className="aura-toolbar-left aura-home-filters">
        {groups.length > 1 && <SlidingPillGroup activeKey={activeGroup} className="aura-pills" role="tablist" ariaLabel="按大洲分组">
          {groups.map((item) => <button key={item.key} type="button" role="tab" aria-selected={activeGroup === item.key} className={`aura-pill-btn ${activeGroup === item.key ? 'is-active' : ''}`} onClick={() => setGroup(item.key)}>
            {item.label}<span className="aura-pill-count">{item.count}</span>
          </button>)}
        </SlidingPillGroup>}
      </div>
      <div className="aura-filter-controls">
        <div className="aura-search-wrap">
          <Search size={13} className="aura-search-icon" aria-hidden="true" />
          <input ref={search} className="aura-search-input" type="search" value={query} placeholder="搜索名称、地区、服务商…" aria-label="搜索服务器"
            onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur() } }} />
          {query ? <button type="button" className="aura-search-clear" aria-label="清空搜索" onClick={() => { setQuery(''); search.current?.focus() }}><X size={12} /></button> : <kbd className="aura-search-kbd">/</kbd>}
        </div>
        <div className="aura-control-row">
          <TitaniumSelect className="aura-ctrl-filter" ariaLabel="按状态筛选" value={status} onChange={setStatus}
            options={[{ value: 'all', label: `全部状态 · ${overview.total}` }, { value: 'online', label: `在线 · ${overview.online}` }, { value: 'offline', label: `离线 · ${overview.offline}` }]} />
          <TitaniumSelect className="aura-ctrl-sort" ariaLabel="排序" prefix="排序:" value={sort} onChange={setSort} options={COSMOS_SORT_KEYS.map((key) => ({ value: key, label: COSMOS_SORT_LABELS[key] }))} />
          {showNetwork && <button type="button" className={`aura-pill-btn cz-net-toggle ${netMode === 'isp' ? 'is-active' : ''}`} aria-pressed={netMode === 'isp'} title={netMode === 'isp' ? '延迟按线路分开显示，点击改为综合' : '延迟显示综合值，点击改为按线路分开'}
            onClick={() => setNetMode(netMode === 'isp' ? 'aggregate' : 'isp')}>{netMode === 'isp' ? '分线' : '综合'}</button>}
          {showNetwork && hasV6 && <div className="aura-seg cz-family" role="radiogroup" aria-label="延迟目标的 IP 版本">
            <span className={`aura-seg-thumb ${family === 'v6' ? 'is-right' : ''}`} aria-hidden="true" />
            {(['v4', 'v6'] as const).map((item) => <button key={item} type="button" role="radio" aria-checked={family === item} className={`aura-seg-btn ${family === item ? 'is-active' : ''}`}
              title={item === 'v4' ? '看 IPv4 目标的延迟' : '有 IPv6 目标的服务器改看 IPv6 延迟'} onClick={() => setPingFamily(item)}>{item}</button>)}
          </div>}
          <div className="aura-seg" role="radiogroup" aria-label="视图">
            <span className={`aura-seg-thumb ${view === 'table' ? 'is-right' : ''}`} aria-hidden="true" />
            <button type="button" role="radio" aria-checked={view === 'cards'} className={`aura-seg-btn ${view === 'cards' ? 'is-active' : ''}`} title="卡片" aria-label="卡片视图" onClick={() => setView('cards')}><LayoutGrid size={13} /></button>
            <button type="button" role="radio" aria-checked={view === 'table'} className={`aura-seg-btn ${view === 'table' ? 'is-active' : ''}`} title="列表" aria-label="列表视图" onClick={() => setView('table')}><List size={13} /></button>
          </div>
        </div>
      </div>
    </div>

    {rows.length === 0
      ? <div className="aura-empty">
        <strong>{servers.length ? '没有符合条件的节点' : '主控还没有下发任何服务器'}</strong>
        {filtered && <button type="button" className="aura-pill-btn is-active" onClick={() => { setGroup('all'); setRegion(''); setStatus('all'); setQuery('') }}>清除筛选</button>}
      </div>
      : view === 'cards'
        ? <NodeGrid rows={rows} netMode={netMode} showNetwork={showNetwork} />
        : <NodeTable rows={rows} netMode={netMode} showNetwork={showNetwork} sort={sort} onSort={setSort} />}
  </main>
}
