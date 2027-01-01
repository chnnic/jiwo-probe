// 子午线主题的服务器详情：从右侧滑出的抽屉，盖在当前页面上（地址 #/server/序号）。
// 版式参考 Meridian（Rosélune）状态页的服务器详情（说明见 NOTICE.md）：当前吞吐、资源、历史曲线，
// 再加上本站才有的延迟探测、周期流量、回程与解锁、续费信息。
import { Children, isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Cpu, HardDrive, MemoryStick, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { useNetworkSpeed } from '../use-network-speed'
import { useProbeRange } from '../use-probe-range'
import { probeBucketLabel } from '../probe-ranges'
import { bytes, logicalCpus, regionLabel } from '../server-format'
import { formatCapacity } from '../probe-overview'
import { CYCLE_LABELS, isPermanent } from '../renewal'
import { computeRemainingValue, formatMoney } from '../value'
import { trafficPeriodText, trafficResetText, trafficRuleLabel } from '../traffic-display'
import { connectionCount, normalizeUnlocks, unlockCategories, unlockService, unlockStatus } from '../unlocks'
import { returnRouteLines, returnRoutesHidden } from '../return-routes'
import { serverHealth } from '../server-health'
import { ProviderLogo } from '../ProviderLogo'
import { Twemoji } from '../Twemoji'
import { useSeries } from '../use-series'
import { alignSystemSeries, cpuPct, dskPct, loadInfo, quotaPct, ramPct, serverCountry, serverReasons, reasonText, uptimeLong, type CosmosSystemSeries } from '../cosmos/cosmos-model'
import { MeridianChart } from './MeridianChart'
import { MeridianLatency, RangePills, historyNote } from './MeridianLatency'
import { niceByteCeil } from './meridian-model'
import { Bar, Figure, openServer, serverName, splitUnit } from './meridian-ui'

type SystemPayload = { success: boolean; bucket_sec?: number; series?: CosmosSystemSeries }
const CARRIER_FULL = { telecom: '电信', unicom: '联通', mobile: '移动' } as const
const size = (value?: number, unit?: string) => typeof value === 'number' && Number.isFinite(value) ? bytes(Math.max(0, value), true, unit) : '—'

type DetailSection = 'speed' | 'resources' | 'ping' | 'quota' | 'renewal'
function Part({ id, title, aside, children }: { id?: DetailSection; title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className="md-part" data-section={id}>
    <header className="md-part-head"><h3>{title}</h3>{aside && <div className="md-part-aside">{aside}</div>}</header>
    {children}
  </section>
}

function Meter({ icon, label, pct, note }: { icon: ReactNode; label: string; pct: number | undefined; note: string }) {
  return <div className="md-meter">
    <div className="md-meter-top"><span>{icon}{label}</span><b>{pct === undefined ? '—' : `${Math.round(pct)}%`}</b></div>
    <Bar pct={pct} />
    <small>{note}</small>
  </div>
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="md-kv">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

type DetailOptions = { initialSection?: DetailSection; initialTarget?: string; showLoss?: boolean; connectionChart?: ReactNode }

// 从星澜榜单进来，把对应区块排在抽屉最前。历史曲线异步加载时不会挤走正在查看的内容。
function Parts({ first, children }: { first?: DetailSection; children: ReactNode }) {
  if (!first) return children
  const parts = Children.toArray(children)
  const at = parts.findIndex(part => isValidElement<{ id?: DetailSection }>(part) && part.props.id === first)
  if (at > 0) parts.unshift(...parts.splice(at, 1))
  return parts
}

function Body({ data, server, index, initialSection, initialTarget, showLoss, connectionChart }: DetailOptions & { data: ProbePayload; server: ProbeServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const { range, setRange, options } = useProbeRange()
  const system = useSeries<SystemPayload>(index, range, 'system', true)
  const history = useMemo(() => alignSystemSeries(system.data?.series || {}), [system.data])
  const note = historyNote(system.loading, system.error, !history.times.length)
  const rangeLabel = options.find((item) => item.key === range)?.label || range
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const load = loadInfo(server)
  const cores = logicalCpus(server)
  const quota = quotaPct(server)
  const up = splitUnit(server.online ? networkSpeed(server.upload_speed) : '—'), down = splitUnit(server.online ? networkSpeed(server.download_speed) : '—')
  const daily = useMemo(() => [...(server.daily_traffic || [])].sort((a, b) => a.date.localeCompare(b.date)).slice(-30), [server.daily_traffic])
  const dailyMax = Math.max(1, ...daily.map((row) => row.total))
  // 每日流量柱：点一根（或鼠标移上去）在下面那行显示这一天的流量；触屏没有悬停提示，所以不能只靠 title。换服务器后不沿用
  const [pickedDay, setPickedDay] = useState<{ index: number; date: string }>()
  const [hoverDay, setHoverDay] = useState<string>()
  const shownDay = daily.find((row) => row.date === hoverDay) ?? (pickedDay?.index === index ? daily.find((row) => row.date === pickedDay.date) : undefined)
  const dayText = (row: (typeof daily)[number]) => `${size(row.total, server.traffic_unit)}（↓ ${size(row.downlink, server.traffic_unit)} / ↑ ${size(row.uplink, server.traffic_unit)}）`
  const unlocks = useMemo(() => normalizeUnlocks(server.unlocks), [server.unlocks])
  const routes = returnRoutesHidden(server) ? [] : returnRouteLines(server).lines.filter((line) => line.known || line.v6)
  const remaining = data.show_price === false ? null : computeRemainingValue(server)
  const currency = server.renewal_currency || 'CNY'
  const price = data.show_price === false ? '' : typeof server.renewal_price_cny === 'number' ? formatMoney(server.renewal_price_cny, 'CNY', true, true)
    : typeof server.renewal_price === 'number' ? formatMoney(server.renewal_price, currency, currency === 'CNY', true) : ''
  const billing: [string, ReactNode][] = [
    ...(server.provider_name ? [['服务商', server.provider_url
      ? <a href={server.provider_url} target="_blank" rel="noreferrer nofollow" className="md-provider"><ProviderLogo path={server.provider_logo} size={14} />{server.provider_name}</a>
      : <span className="md-provider"><ProviderLogo path={server.provider_logo} size={14} />{server.provider_name}</span>] as [string, ReactNode]] : []),
    ...(isPermanent(server) || server.expires_at ? [['到期', isPermanent(server) ? '长期有效' : server.expires_at!.slice(0, 10)] as [string, ReactNode]] : []),
    ...(price ? [['价格', `${price} / ${CYCLE_LABELS[server.renewal_cycle || 'month']}`] as [string, ReactNode]] : []),
    ...(remaining ? [['剩余价值', formatMoney(remaining.value, remaining.currency, remaining.isCny)] as [string, ReactNode]] : []),
  ]
  const health = data.show_health_score === true ? serverHealth(server) : undefined

  return <Parts first={initialSection}>
    <Part id="speed" title="当前吞吐" aside={<span className="md-muted">近 {rangeLabel}</span>}>
      <div className="md-updown">
        <div><span>↑ 上行</span><Figure value={up.value} unit={up.unit} className="is-mid" /></div>
        <div><span>↓ 下行</span><Figure value={down.value} unit={down.unit} className="is-mid" /></div>
      </div>
      {note ? <p className="md-empty" role="status">{note}</p>
        : <MeridianChart height={150} ceil={niceByteCeil} format={(value) => networkSpeed(value)} times={history.times}
          series={[{ label: '下行', color: 'var(--md-accent)', area: true, data: history.down }, { label: '上行', color: 'var(--md-line-2)', data: history.up }]} />}
    </Part>

    <Part id="resources" title="资源">
      <div className="md-meters">
        <Meter icon={<Cpu size={12} />} label="CPU" pct={cpu} note={load ? `负载 ${load.values.map((value) => value.toFixed(2)).join(' · ')}` : cores ? `${cores} 核` : '未上报负载'} />
        <Meter icon={<MemoryStick size={12} />} label="内存" pct={mem} note={server.mem_total ? formatCapacity(server.mem_used || 0, server.mem_total) : '未上报'} />
        <Meter icon={<HardDrive size={12} />} label="硬盘" pct={disk} note={server.disk_total ? formatCapacity(server.disk_used || 0, server.disk_total) : '未上报'} />
      </div>
      <KV rows={[
        ['已运行', server.online ? uptimeLong(server.uptime) : '离线'],
        ['连接数', `TCP ${connectionCount(server.tcp_connections)} · UDP ${connectionCount(server.udp_connections)}`],
        ['系统', [server.os, server.arch && `(${server.arch})`, server.in_docker ? 'Docker' : ''].filter(Boolean).join(' ') || '未上报'],
        ['处理器', [server.cpu_model, cores ? `${cores} 核` : ''].filter(Boolean).join(' · ') || '未上报'],
        ...(server.kernel ? [['内核', server.kernel] as [string, ReactNode]] : []),
        ...(health ? [['健康', `${health.score} · ${health.label}`] as [string, ReactNode]] : []),
      ]} />
      {connectionChart}
    </Part>

    <Part title="历史" aside={<RangePills range={range} setRange={setRange} options={options} />}>
      {note ? <p className="md-empty" role="status">{note}</p> : <div className="md-cards" aria-busy={system.loading}>
        <div className="md-card">
          <div className="md-card-head"><div><b>CPU</b><small>处理器使用率</small></div><span>{cpu === undefined ? '—' : `${cpu.toFixed(1)}%`}</span></div>
          <MeridianChart height={120} series={[{ label: 'CPU', color: 'var(--md-accent)', area: true, data: history.cpu }]} times={history.times} format={(value) => `${value.toFixed(value < 10 ? 1 : 0)}%`} />
        </div>
        <div className="md-card">
          <div className="md-card-head"><div><b>内存</b><small>已用占比</small></div><span>{server.mem_total ? formatCapacity(server.mem_used || 0, server.mem_total) : '—'}</span></div>
          <MeridianChart height={120} max={100} series={[{ label: '内存', color: 'var(--md-line-2)', area: true, data: history.mem }]} times={history.times} format={(value) => `${value.toFixed(0)}%`} />
        </div>
      </div>}
      {system.data?.bucket_sec ? <p className="md-foot-note">每点 {probeBucketLabel(system.data.bucket_sec)}</p> : null}
    </Part>

    {!!server.ping?.length && <Part id="ping" title="延迟与丢包"><MeridianLatency server={server} index={index} range={range} initialTarget={initialTarget} showLoss={showLoss} /></Part>}

    <Part id="quota" title="周期流量" aside={<span className="md-muted">{[trafficPeriodText(server), trafficResetText(server)].filter(Boolean).join(' · ')}</span>}>
      <KV rows={[
        ['本期已用', <>{size(server.traffic_used ?? server.traffic_used_total, server.traffic_unit)}{quota !== undefined && <small className="md-muted"> · {quota.toFixed(1)}%</small>}</>],
        ['总额度', server.traffic_limit ? bytes(server.traffic_limit, false, server.traffic_unit) : '不限量'],
        ['下载 / 上传', `↓ ${size(server.traffic_used_down, server.traffic_unit)} · ↑ ${size(server.traffic_used_up, server.traffic_unit)}`],
        ['计费口径', trafficRuleLabel(server)],
      ]} />
      {quota !== undefined && <div className="md-quota"><Bar pct={quota} /></div>}
      {daily.length > 0 && <>
        <div className="md-days" role="group" aria-label={`近 ${daily.length} 日每日流量，点一天看那天的流量`} onPointerLeave={() => setHoverDay(undefined)}>
          {daily.map((row) => {
            const picked = pickedDay?.index === index && pickedDay.date === row.date
            return <button type="button" key={row.date} className={shownDay?.date === row.date ? 'is-active' : ''} aria-pressed={picked}
              title={`${row.date} · ${dayText(row)}`} aria-label={`${row.date}：${dayText(row)}`}
              onClick={() => setPickedDay(picked ? undefined : { index, date: row.date })}
              onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHoverDay(row.date) }}>
              <i style={{ height: `${Math.max(2, Math.round(row.total / dailyMax * 100))}%` }} />
            </button>
          })}
        </div>
        <div className="md-ribbon-axis md-days-axis"><span>{daily[0].date.slice(5)}</span>
          {shownDay
            ? <strong aria-live="polite">{shownDay.date.slice(5)} · {dayText(shownDay)}</strong>
            : <span>近 {daily.length} 日每日流量{server.daily_traffic_estimated ? '（估算）' : ''} · 点一天看明细</span>}
          <span>{daily[daily.length - 1].date.slice(5)}</span></div>
      </>}
    </Part>

    {routes.length > 0 && <Part title="三网回程">
      <div className="md-route-list">
        {routes.map((line) => <div key={line.carrier} title={line.title}>
          <span>{CARRIER_FULL[line.carrier]}</span>
          <b>
            {line.known && <em className={line.premium ? 'is-premium' : ''}>{line.routeType}{line.v6 && line.same && <small>4·6</small>}</em>}
            {line.v6 && !line.same && <em className={line.v6.premium ? 'is-premium' : ''}><small>v6</small>{line.v6.routeType}</em>}
          </b>
          <small>{line.route?.region || line.v6?.region || ''}</small>
        </div>)}
      </div>
    </Part>}

    {unlocks.length > 0 && <Part title="解锁检测" aside={<span className="md-muted">{unlocks.length} 项</span>}>
      {unlockCategories.map((category) => {
        const items = unlocks.filter((item) => unlockService(item.service).category === category.key)
        return items.length ? <div className="md-unlocks" key={category.key}>
          <h4>{category.label}</h4>
          <div>{items.map((item) => {
            const state = unlockStatus(item)
            const service = unlockService(item.service)
            return <span key={item.service} data-tone={state.tone} title={`${service.label}：${state.label}${item.region && state.tone !== 'info' ? `（${item.region}）` : ''}`}>
              {service.label}<em>{state.tone === 'ok' ? item.region || '已解锁' : state.label}</em>
            </span>
          })}</div>
        </div> : null
      })}
    </Part>}

    {billing.length > 0 && <Part id="renewal" title="续费"><KV rows={billing} /></Part>}
  </Parts>
}

export default function MeridianDetail({ data, server, index, onClose, ...options }: DetailOptions & { data: ProbePayload; server: ProbeServer | undefined; index: number; onClose: () => void }) {
  const servers = data.servers || []
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const step = (delta: number) => openServer((index + delta + servers.length) % servers.length)
  const reasons = server ? serverReasons(server).filter((reason) => reason.kind !== 'offline') : []
  const code = server ? serverCountry(server) : ''
  const where = server ? [regionLabel(server) || server.region_country].filter(Boolean).join(' · ') : ''
  return <div className="md-drawer-layer" role="dialog" aria-modal="true" aria-label={server ? serverName(server, index) : '服务器详情'}>
    <div className="md-drawer-backdrop" onClick={onClose} />
    <aside className="md-drawer">
      <header className="md-drawer-head">
        {code && <span className="md-code" aria-hidden="true">{code}</span>}
        <div className="md-drawer-title">
          <h2>{server ? <Twemoji>{serverName(server, index)}</Twemoji> : '没有这台服务器'}</h2>
          {server && <p>
            <i className={`md-dot is-${server.online ? 'ok' : 'bad'}`} aria-hidden="true" />
            {server.online ? `在线，已运行 ${uptimeLong(server.uptime)}` : '离线'}{where && ` · ${where}`}
            {reasons[0] && <span className={`md-tag is-${reasons[0].level}`} title={reasons.map(reasonText).join(' / ')}>{reasonText(reasons[0])}</span>}
          </p>}
        </div>
        {servers.length > 1 && server && <div className="md-drawer-step">
          <button type="button" className="md-icon-btn" title="上一台" aria-label="上一台" onClick={() => step(-1)}><ChevronLeft size={14} /></button>
          <button type="button" className="md-icon-btn" title="下一台" aria-label="下一台" onClick={() => step(1)}><ChevronRight size={14} /></button>
        </div>}
        <button ref={closeButton} type="button" className="md-close" title="关闭" aria-label="关闭详情" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="md-drawer-body">
        {server ? <Body data={data} server={server} index={index} {...options} /> : <p className="md-empty">这个地址对应的服务器不存在，可能已经被移除。</p>}
      </div>
    </aside>
  </div>
}
