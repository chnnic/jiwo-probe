// 首页的节点卡片和列表行。结构照 Obsidian Cosmos 的 NodeGrid / CardNetwork（来源说明见 NOTICE.md），数据换成本站的主控快照。
import { memo, useId, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { ArrowDown } from 'lucide-react'
import type { ProbeBucket, ProbeServer } from '../types'
import { useNetworkSpeed } from '../use-network-speed'
import { bytes } from '../server-format'
import { logicalCpus } from '../server-format'
import { formatSize } from '../probe-overview'
import { ProviderLogo } from '../ProviderLogo'
import { Twemoji } from '../Twemoji'
import { returnRouteLines, returnRoutesHidden, type ReturnRouteLine, type RouteCarrier } from '../return-routes'
import { LazyCard } from '../LazyCard'
import {
  barTone, cpuPct, dskPct, expiryBrief, latencyTone, loadTone, lossTone, quotaPct, ramPct, reasonText, ribbonGrade, serverReasons, uptimeShort,
  type CosmosSortKey,
} from './cosmos-model'
import { Flag, SmoothBar, SmoothMeter, nodeHref, openNode, serverName, useCardPing, type CosmosPingGroup } from './cosmos-ui'
import { useThemeSettings } from './cosmos-settings'
import { buildSmoothSeries, normalizeY } from './spline'
import './card-network.css'

export type NetMode = 'isp' | 'aggregate'

const WAVE_W = 160
const WAVE_H = 22
const WAVE_PAD = 3.5
const RIBBON_SLOTS = 12

function openFromClick(event: MouseEvent<HTMLElement>, index: number) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  // 正在选中文字时不跳转
  const selection = window.getSelection()
  if (selection && selection.type === 'Range' && selection.toString().length > 0) return
  event.preventDefault()
  openNode(index)
}

const validMs = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

function Reading({ value, unit, tone, title }: { value: string; unit?: string; tone: string; title: string }) {
  return <span className="cw-cn-val" data-tone={tone} title={title}>
    <span className="cw-cn-num">{value}</span>
    {unit && <span className="cw-cn-unit">{unit}</span>}
  </span>
}

const lossText = (loss: number | undefined) => validMs(loss) ? `${loss >= 10 ? loss.toFixed(0) : loss.toFixed(1)} %` : '—'

/** 近 1 小时的 12 格状态带：好、轻微丢包、偏高、差、没数据 */
function StatusRibbon({ buckets, label }: { buckets: ProbeBucket[]; label: string }) {
  const recent = buckets.slice(-RIBBON_SLOTS)
  const slots: (ProbeBucket | undefined)[] = [...Array.from({ length: RIBBON_SLOTS - recent.length }, () => undefined), ...recent]
  return <div className="cw-cn-ribbon" role="img" aria-label={`${label}近 1 小时质量状态带`} style={{ '--cn-hours': RIBBON_SLOTS } as CSSProperties}>
    {slots.map((bucket, slot) => <span key={slot} className="cw-cn-seg" data-grade={ribbonGrade(bucket)} aria-hidden="true" />)}
  </div>
}

function carrierOf(group: CosmosPingGroup): RouteCarrier | undefined {
  const isp = group.target?.series?.isp?.trim().toLowerCase()
  if (isp === 'telecom' || isp === 'unicom' || isp === 'mobile') return isp
  const label = group.label
  return /电信/.test(label) ? 'telecom' : /联通/.test(label) ? 'unicom' : /移动/.test(label) ? 'mobile' : undefined
}

/** 回程勋章里的线路名：这台有 IPv6 回程时，同线标「4·6」，不同线写「v4 | v6」 */
function RouteBadge({ line, hasV6, prefix }: { line: ReturnRouteLine; hasV6: boolean; prefix?: string }) {
  const premium = line.known ? line.premium : !!line.v6?.premium
  return <span className="cw-cn-route" data-tier={premium ? 'premium' : 'optimized'} title={`${line.label}回程 · ${line.title}`}>
    {prefix && <em className="cz-route-carrier">{prefix}</em>}
    {line.known && line.routeType}
    {hasV6 && line.known && line.same && <small className="cz-route-fam">4·6</small>}
    {line.v6 && !line.same && <><small className="cz-route-fam">v6</small>{line.v6.routeType}</>}
  </span>
}

function IspChannel({ group, route, hasV6 }: { group: CosmosPingGroup; route?: ReturnRouteLine; hasV6: boolean }) {
  const series = group.target?.series
  const ms = series?.current_ms, loss = series?.loss_pct
  return <div className="cw-cn-isp" data-configured={!!series}>
    <div className="cw-cn-isp-top">
      <span className="cw-cn-label" title={group.fallback ? `默认目标未命中，使用 ${group.label}` : group.label}>{group.label.replace(/延迟$/, '')}</span>
      {series && <span className="cw-cn-loss" data-tone={lossTone(loss)} title={`${group.label}丢包率 ${lossText(loss)}`}>{lossText(loss)}</span>}
    </div>
    <div className="cw-cn-isp-mid">
      {!series ? <span className="cw-cn-unset" title={`${group.label}没有探测数据`}>—</span>
        : validMs(ms) ? <Reading value={ms.toFixed(0)} unit="ms" tone={latencyTone(ms)} title={`${group.label}延迟 ${ms.toFixed(1)} ms`} />
        : <Reading value="超时" tone="bad" title={`${group.label}探测超时`} />}
      {route && <RouteBadge line={route} hasV6={hasV6} />}
    </div>
    <StatusRibbon buckets={series?.buckets || []} label={group.label} />
  </div>
}

/** 综合读数旁的近 1 小时延迟小波形；有丢包或超时的那一格加一个点 */
function AggregateWaveform({ buckets, tone }: { buckets: ProbeBucket[]; tone: string }) {
  const gradient = `czCnArea-${useId().replace(/:/g, '')}`
  const values = buckets.map((bucket) => validMs(bucket?.ms) ? bucket.ms : null)
  const valid = values.filter((value): value is number => value !== null)
  if (!valid.length) {
    return <svg className="cw-cn-wave" data-tone="muted" role="img" aria-label="近 1 小时暂无探测趋势">
      <line x1="0" y1="56%" x2="100%" y2="56%" stroke="rgba(var(--ink-rgb), 0.14)" strokeWidth="1" strokeDasharray="2 3" />
    </svg>
  }
  const min = Math.min(...valid), max = Math.max(...valid)
  const pad = Math.max((max - min) * 0.42, Math.max(1.8, max * 0.34))
  const scaleMin = Math.max(0, min - pad), scaleMax = Math.max(scaleMin + 2.5, max + pad)
  const spline = buildSmoothSeries(values, { width: WAVE_W, height: WAVE_H, padTop: WAVE_PAD, padBottom: WAVE_PAD, min: scaleMin, max: scaleMax })
  const usable = WAVE_H - WAVE_PAD * 2
  const dots = buckets.flatMap((bucket, slot) => {
    const loss = bucket?.loss ?? -1
    const timeout = !validMs(bucket?.ms) && loss >= 0
    const severity = timeout || loss >= 10 ? 'bad' : loss >= 3 ? 'warn' : loss >= 0.5 ? 'mild' : undefined
    if (!severity) return []
    const value = values[slot]
    return [{ slot, severity, x: buckets.length > 1 ? slot / (buckets.length - 1) * 100 : 50, y: value !== null ? WAVE_H - WAVE_PAD - normalizeY(value, scaleMin, scaleMax) * usable : WAVE_H - WAVE_PAD - 1.5 }]
  })
  return <svg className="cw-cn-wave" data-tone={tone} role="img" aria-label="近 1 小时综合延迟走势">
    <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} width="100%" height="100%" preserveAspectRatio="none" overflow="visible">
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2={WAVE_H}>
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.24" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" y1={WAVE_H - 0.75} x2={WAVE_W} y2={WAVE_H - 0.75} stroke="rgba(var(--ink-rgb), 0.08)" strokeWidth="0.75" vectorEffect="non-scaling-stroke" />
      {spline.area && <path d={spline.area} fill={`url(#${gradient})`} />}
      {spline.line && <path d={spline.line} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
    </svg>
    {dots.map((dot) => <svg key={dot.slot} x={`${dot.x}%`} y={dot.y} width="1" height="1" overflow="visible" aria-hidden="true">
      <circle r={dot.severity === 'bad' ? 2.7 : 2.3} fill="var(--chart-dot-stroke, #0a0a0b)" />
      <circle r={dot.severity === 'bad' ? 1.9 : 1.5} className={`cw-cn-loss-dot is-${dot.severity}`} />
    </svg>)}
    {spline.endPt && <svg x={`${spline.endPt.x / WAVE_W * 100}%`} y={spline.endPt.y} width="1" height="1" overflow="visible" aria-hidden="true">
      <circle r="4.2" fill="currentColor" fillOpacity="0.22" /><circle r="2.65" fill="var(--chart-dot-stroke, #0a0a0b)" /><circle r="1.7" fill="currentColor" />
    </svg>}
  </svg>
}

/**
 * 卡片底部的延迟区。分线模式：每个延迟组一格（延迟、丢包、近 1 小时状态带），组对得上运营商时旁边带那家的回程；
 * 综合模式：各目标的平均延迟、丢包和近 1 小时波形。没有延迟数据的服务器不画这一块。
 */
const CardNetwork = memo(function CardNetwork({ server, index, mode, routes, hasV6 }: { server: ProbeServer; index: number; mode: NetMode; routes: Map<RouteCarrier, ReturnRouteLine>; hasV6: boolean }) {
  const { groups, average, v6 } = useCardPing(server, index)
  if (!groups.length && !average) return null
  const useIsp = mode === 'isp' && groups.some((group) => group.target?.series)
  if (useIsp) {
    const shown = new Set<RouteCarrier>()
    return <div className="aura-card-foot">
      <div className="cw-card-network cw-card-network-isps" data-layout="isp" data-count={groups.length}>
        {groups.map((group, slot) => {
          const carrier = carrierOf(group)
          const route = carrier && !shown.has(carrier) ? routes.get(carrier) : undefined
          if (route && carrier) shown.add(carrier)
          return <IspChannel key={slot} group={group} route={route} hasV6={hasV6} />
        })}
      </div>
    </div>
  }
  const series = average?.series
  const ms = series?.current_ms, loss = series?.loss_pct
  const tone = latencyTone(ms)
  const loss2 = lossTone(loss)
  const waveTone = tone === 'bad' || loss2 === 'bad' ? 'bad' : tone === 'warn' || loss2 === 'warn' ? 'warn' : tone
  return <div className="aura-card-foot">
    <div className="cw-card-network cw-card-network-aggregate" data-layout="aggregate" data-dual="true">
      <div className="cw-cn-agg-col">
        <span className="cw-cn-label">{v6 ? 'IPv6 延迟' : '综合延迟'}</span>
        {validMs(ms) ? <Reading value={ms.toFixed(0)} unit="ms" tone={tone} title={`综合延迟 ${ms.toFixed(1)} ms`} /> : <Reading value={series ? '超时' : '—'} tone={series ? 'bad' : 'muted'} title="暂无延迟数据" />}
      </div>
      <div className="cw-cn-agg-col">
        <span className="cw-cn-label">丢包</span>
        <Reading value={validMs(loss) ? (loss >= 10 ? loss.toFixed(0) : loss.toFixed(1)) : '—'} unit={validMs(loss) ? '%' : undefined} tone={loss2} title={`综合丢包率 ${lossText(loss)}`} />
      </div>
      <div className="cw-cn-agg-wave">
        <span className="cw-cn-label cw-cn-wave-lbl">1h 趋势</span>
        <div className="cw-cn-wave-slot"><AggregateWaveform buckets={series?.buckets || []} tone={waveTone} /></div>
      </div>
    </div>
  </div>
})

function useRoutes(server: ProbeServer) {
  const { showRoutes } = useThemeSettings()
  if (!showRoutes || returnRoutesHidden(server)) return { byCarrier: new Map<RouteCarrier, ReturnRouteLine>(), lines: [] as ReturnRouteLine[], hasV6: false }
  const { lines, hasV6 } = returnRouteLines(server)
  const known = lines.filter((line) => line.known || line.v6)
  return { byCarrier: new Map(known.map((line) => [line.carrier, line])), lines: known, hasV6 }
}

function NodeHealthLabel({ server }: { server: ProbeServer }) {
  const reason = server.online ? serverReasons(server)[0] : undefined
  if (!reason) return null
  const text = reasonText(reason)
  return <span className={`aura-node-health-label tone-${reason.level}`} title={text}>{text}</span>
}

export const NodeCard = memo(function NodeCard({ server, index, order, netMode, showNetwork }: { server: ProbeServer; index: number; order: number; netMode: NetMode; showNetwork: boolean }) {
  const networkSpeed = useNetworkSpeed()
  const { cardGlow } = useThemeSettings()
  const light = useRef<HTMLSpanElement>(null)
  const { byCarrier, lines, hasV6 } = useRoutes(server)
  const { groups } = useCardPing(server, index)
  const name = serverName(server, index)
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const cores = logicalCpus(server)
  const quota = quotaPct(server)
  const used = server.traffic_used ?? server.traffic_used_total
  const expiry = expiryBrief(server)
  const reasons = serverReasons(server)
  const hint = !server.online ? '节点离线' : reasons.length ? reasons.map(reasonText).join(' / ') : '在线运行'
  // 回程已经标在延迟格里的运营商不再重复；剩下的（综合模式，或延迟组对不上运营商）放进标签行
  const routedInFoot = new Set<RouteCarrier>()
  if (showNetwork && netMode === 'isp' && groups.some((group) => group.target?.series)) {
    for (const group of groups) { const carrier = carrierOf(group); if (carrier && byCarrier.has(carrier)) routedInFoot.add(carrier) }
  }
  const looseRoutes = lines.filter((line) => !routedInFoot.has(line.carrier))

  function moveLight(event: PointerEvent<HTMLElement>) {
    const element = light.current
    if (!element || event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    element.style.setProperty('--dx', `${Math.round(event.clientX - rect.left) - element.clientWidth / 2}px`)
    element.style.setProperty('--dy', `${Math.round(event.clientY - rect.top)}px`)
  }

  return <article className={`aura-card ${server.online ? '' : 'is-offline'}`} style={{ '--card-i': Math.min(order, 11) } as CSSProperties}
    onPointerMove={cardGlow ? moveLight : undefined} onClick={(event) => openFromClick(event, index)}>
    {cardGlow && <span ref={light} className="aura-card-light" aria-hidden="true" />}
    <div className="aura-card-head">
      <div className="aura-card-title-wrap">
        <div className="aura-card-title-row">
          <Flag server={server} size={14} />
          <a className="aura-card-name" href={nodeHref(index)} title={name}><Twemoji>{name}</Twemoji></a>
        </div>
        <div className="aura-card-meta">
          <NodeHealthLabel server={server} />
          {server.provider_name && <span className="aura-card-group" title={server.provider_name}><ProviderLogo path={server.provider_logo} size={11} />{server.provider_name}</span>}
        </div>
      </div>
      <div className="aura-card-head-right">
        {!server.online && <span className="aura-card-off-tag">OFFLINE</span>}
        <span className={`cw-signal-orb ${server.online ? '' : 'is-off'}`} title={hint}><span className="cw-signal-core" /></span>
      </div>
    </div>

    <div className="aura-meters-3">
      <SmoothMeter label="CPU" pct={cpu} tone={barTone(cpu, 'gold')} sub={cores ? `${cores} 核` : '—'} />
      <SmoothMeter label="MEM" pct={mem} tone={barTone(mem, 'ice')} sub={server.mem_total ? formatSize(server.mem_total) : '—'} />
      <SmoothMeter label="DSK" pct={disk} tone={barTone(disk, 'nebula')} sub={server.disk_total ? formatSize(server.disk_total) : '—'} />
    </div>

    <div className="aura-net-well">
      <div className="aura-net-speeds">
        <span className="aura-node-speed tone-gold"><span>↓ {server.online ? networkSpeed(server.download_speed) : '—'}</span></span>
        <span className="aura-node-speed tone-ice"><span>↑ {server.online ? networkSpeed(server.upload_speed) : '—'}</span></span>
      </div>
      <span className="aura-net-uptime" title="在线运行时长 / 距到期剩余时间">
        {server.online ? `运行 ${uptimeShort(server.uptime)}` : '已离线'}
        {expiry && <span className={`aura-net-exp ${expiry.tone ? `tone-${expiry.tone}` : ''}`}> · {expiry.text}</span>}
      </span>
    </div>

    {looseRoutes.length > 0 && <div className="aura-card-tags">
      {looseRoutes.map((line) => <RouteBadge key={line.carrier} line={line} hasV6={hasV6} prefix={line.label} />)}
    </div>}

    {used !== undefined && <div className="aura-quota">
      <div className="aura-quota-row">
        <span>周期流量</span>
        <span className="aura-quota-nums">{bytes(Math.max(0, used), true, server.traffic_unit)}{server.traffic_limit ? ` / ${bytes(server.traffic_limit, false, server.traffic_unit)}` : ' / 不限量'}</span>
      </div>
      {quota !== undefined && <SmoothBar pct={quota} tone={barTone(quota, 'gold')} variant="quota" />}
    </div>}

    {showNetwork && <CardNetwork server={server} index={index} mode={netMode} routes={byCarrier} hasV6={hasV6} />}
  </article>
})

/** 卡片高度的估计值（LazyCard 给屏幕外的卡片留位置用）：有延迟区、有回程标签行时更高 */
export function estimateCardHeight(showNetwork: boolean): number {
  return showNetwork ? 318 : 236
}

export function NodeGrid({ rows, netMode, showNetwork }: { rows: { server: ProbeServer; index: number }[]; netMode: NetMode; showNetwork: boolean }) {
  const height = estimateCardHeight(showNetwork)
  return <section className="aura-grid" data-network={showNetwork} aria-label="服务器节点列表">
    {rows.map(({ server, index }, order) => <LazyCard key={index} className="aura-card cz-card-placeholder" name={serverName(server, index)} estimatedHeight={height}>
      <NodeCard server={server} index={index} order={order} netMode={netMode} showNetwork={showNetwork} />
    </LazyCard>)}
  </section>
}

const NodeRow = memo(function NodeRow({ server, index, order, showNetwork, netMode }: { server: ProbeServer; index: number; order: number; showNetwork: boolean; netMode: NetMode }) {
  const networkSpeed = useNetworkSpeed()
  const { groups, average } = useCardPing(server, index)
  const name = serverName(server, index)
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const quota = quotaPct(server)
  const used = server.traffic_used ?? server.traffic_used_total
  const ms = average?.series?.current_ms, loss = average?.series?.loss_pct
  const split = netMode === 'isp' ? groups.filter((group) => group.target?.series) : []
  const percent = (value: number | undefined) => value === undefined ? '—' : `${Math.round(value)}%`
  return <tr className="cw-signal-row" style={{ '--row-i': Math.min(order, 12) } as CSSProperties} onClick={(event) => openFromClick(event, index)}>
    <td className="aura-col-sticky">
      <div className="aura-td-node">
        <span className={`cw-signal-orb is-sm ${server.online ? '' : 'is-off'}`}><span className="cw-signal-core" /></span>
        <Flag server={server} size={13} />
        <a className="aura-td-node-name" href={nodeHref(index)} title={name}><Twemoji>{name}</Twemoji></a>
      </div>
    </td>
    <td className="aura-td-mono aura-td-health">
      <div className="aura-td-health-status">
        <span className={server.online ? 'tone-good' : 'tone-bad'}>{server.online ? 'ONLINE' : 'OFFLINE'}</span>
        <NodeHealthLabel server={server} />
      </div>
    </td>
    <td className="aura-td-mono"><div className="aura-td-bar"><SmoothBar pct={cpu} tone={barTone(cpu, 'gold')} variant="table" /><span>{percent(cpu)}</span></div></td>
    <td className="aura-td-mono"><div className="aura-td-bar"><SmoothBar pct={mem} tone={barTone(mem, 'ice')} variant="table" /><span>{percent(mem)}</span></div></td>
    <td className="aura-td-mono"><span>{percent(disk)}</span></td>
    <td className="aura-td-mono tone-gold"><span className="aura-node-speed"><span>{server.online ? networkSpeed(server.download_speed) : '—'}</span></span></td>
    <td className="aura-td-mono tone-ice"><span className="aura-node-speed"><span>{server.online ? networkSpeed(server.upload_speed) : '—'}</span></span></td>
    {showNetwork && <td className="aura-td-mono">
      {split.length ? <div className="aura-tbl-isp-stack">
        <div className="aura-tbl-isp-agg"><span className={`tone-${latencyTone(ms)}`}>{validMs(ms) ? `${ms.toFixed(0)} ms` : '—'}</span><span className="aura-tbl-fallback-tag">综合</span></div>
        <div className="aura-tbl-isp-sub">{split.map((group, slot) => {
          const value = group.target?.series?.current_ms
          return <span key={slot} title={group.label}>{slot > 0 && <span className="tone-muted"> / </span>}<span className={`tone-${latencyTone(value)}`}>{validMs(value) ? value.toFixed(0) : '超时'}</span></span>
        })}</div>
      </div> : <span className={`tone-${latencyTone(ms)}`}>{validMs(ms) ? `${ms.toFixed(0)} ms` : '—'}</span>}
    </td>}
    {showNetwork && <td className="aura-td-mono"><span className={`aura-ping-loss ${validMs(loss) && loss >= 10 ? 'tone-bad' : validMs(loss) && loss >= 3 ? 'tone-warn' : ''}`} title="丢包率">{lossText(loss)}</span></td>}
    <td className="aura-td-mono tone-muted">
      {quota !== undefined ? <span className="aura-tbl-traffic-cell">
        <span className={`aura-tbl-rem-pct tone-${loadTone(quota)}`}>剩 {Math.max(0, Math.round(100 - quota))}%</span>
        <span className="aura-tbl-traffic-sub">{bytes(Math.max(0, used ?? 0), true, server.traffic_unit)} / {bytes(server.traffic_limit, false, server.traffic_unit)}</span>
      </span> : used !== undefined ? <span><span className="tone-good">不限量</span><span className="aura-tbl-traffic-sub"> · 已用 {bytes(Math.max(0, used), true, server.traffic_unit)}</span></span> : '—'}
    </td>
    <td className="aura-td-mono tone-muted">{server.online ? uptimeShort(server.uptime) : '—'}</td>
  </tr>
})

const TABLE_COLUMNS: { label: string; key?: CosmosSortKey; network?: boolean; sticky?: boolean }[] = [
  { label: '节点', key: 'name', sticky: true }, { label: '状态' }, { label: 'CPU', key: 'cpu' }, { label: '内存', key: 'mem' }, { label: '磁盘', key: 'disk' },
  { label: '↓ 下行' }, { label: '↑ 上行' }, { label: '延迟', key: 'latency', network: true }, { label: '丢包', network: true }, { label: '周期剩余', key: 'traffic' }, { label: '在线时长', key: 'uptime' },
]

export function NodeTable({ rows, netMode, showNetwork, sort, onSort }: { rows: { server: ProbeServer; index: number }[]; netMode: NetMode; showNetwork: boolean; sort: CosmosSortKey; onSort: (key: CosmosSortKey) => void }) {
  return <div className="aura-table-wrap">
    <table className="aura-table">
      <thead><tr>
        {TABLE_COLUMNS.filter((column) => showNetwork || !column.network).map((column) => column.key
          ? <th key={column.label} className={`${column.sticky ? 'aura-col-sticky' : ''} aura-th-sort ${sort === column.key ? 'is-sorted' : ''}`} aria-sort={sort === column.key ? (column.key === 'name' || column.key === 'latency' ? 'ascending' : 'descending') : undefined}>
            <button type="button" className="aura-th-sort-inner" onClick={() => onSort(sort === column.key ? 'default' : column.key!)}>
              <span>{column.label === '延迟' && netMode === 'isp' ? '综合 / 分线延迟' : column.label}</span>
              <ArrowDown size={11} className={`tone-gold cw-sort-arrow ${column.key === 'name' || column.key === 'latency' ? 'is-asc' : ''}`} aria-hidden="true" />
            </button>
          </th>
          : <th key={column.label}>{column.label}</th>)}
      </tr></thead>
      <tbody>{rows.map(({ server, index }, order) => <NodeRow key={index} server={server} index={index} order={order} showNetwork={showNetwork} netMode={netMode} />)}</tbody>
    </table>
  </div>
}
