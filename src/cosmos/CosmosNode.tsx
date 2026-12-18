// 深空星海主题的节点详情页：和首页同一个外壳里的整页，不是弹层。
// 结构照 Obsidian Cosmos 的 NodePage（来源说明见 NOTICE.md）：节点切换器 + 页签（概况 / 网络 / 回程与解锁）。
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Activity, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Cpu, HardDrive, LockOpen, MemoryStick, Network, ReceiptText, Route, Server } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { useNetworkSpeed } from '../use-network-speed'
import { ProbeHistoryDaysContext, useProbeRange } from '../use-probe-range'
import { probeBucketLabel, type ProbeRange } from '../probe-ranges'
import { bytes, logicalCpus, regionLabel } from '../server-format'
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
import { LINE_COLORS } from './seriesPalette'
import {
  alignSystemSeries, barTone, cpuPct, dskPct, loadInfo, loadTone, quotaPct, ramPct, reasonText, serverReasons, uptimeLong,
  type CosmosSystemSeries,
} from './cosmos-model'
import { Flag, MetricRing, SmoothBar, nodeHref, openNode, serverName, usePageReveal } from './cosmos-ui'
import { ChartNote, LatencyPanel, Panel, RangePills, useSeries, type History } from './CosmosLatency'

type SystemPayload = { success: boolean; bucket_sec?: number; series?: CosmosSystemSeries }
type Tab = 'overview' | 'network' | 'access'

const size = (value?: number, unit?: string) => typeof value === 'number' && Number.isFinite(value) ? bytes(Math.max(0, value), true, unit) : '—'
const percent = (value: number | undefined) => value === undefined ? '—' : `${value.toFixed(1)}%`
const TONE_COLOR = { good: 'var(--good)', warn: 'var(--ember, #ff8a3d)', bad: 'var(--signal, #ff4d12)' } as const

function KV({ rows, columns = 2 }: { rows: [string, ReactNode][]; columns?: 2 | 4 }) {
  return <div className={`aura-kv-grid aura-kv-grid-${columns}`}>
    {rows.map(([label, value]) => <div className="aura-kv-item" key={label}><div className="aura-kv-k">{label}</div><div className="aura-kv-v">{value}</div></div>)}
  </div>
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
      <a className="aura-pill-btn cw-back-btn aura-node-back-btn" href="#/" title="返回节点状态"><ArrowLeft size={13} className="cw-back-ico" /><span className="aura-node-back-txt">节点状态</span></a>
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
    {active === 'network' && <div className="aura-tab-pane cw-page-enter"><LatencyPanel server={server} index={index} range={range} setRange={setRange} options={options} /></div>}
    {active === 'access' && <AccessTab server={server} />}
  </main>
}
