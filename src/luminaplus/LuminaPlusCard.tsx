import { ProviderLogo } from '../ProviderLogo'
import { ArrowDown, ArrowUp, Building2, Cable, CalendarDays, ChartLine, Cpu, Database, Gauge, Globe2, HardDrive, Hourglass, MemoryStick, RefreshCw, Wallet } from 'lucide-react'
import { memo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import type { ProbeServer } from '../types'
import { bytes, hasLeadingFlag, regionCountryLabel, regionFlag } from '../server-format'
import { SystemIcon, ReturnRouteBadges } from '../components/ServerVisuals'
import { CardPingGroups } from '../CardPingGroups'
import { ConnectionHistory } from '../ConnectionHistory'
import { UnlockButton } from '../ServerCapabilities'
import { ConnectionLabel } from '../ConnectionLabel'
import { connectionCount } from '../unlocks'
import { returnRoutesHidden } from '../return-routes'
import { Twemoji } from '../Twemoji'
import { useNetworkSpeed } from '../use-network-speed'
import { expiryTime, ratio, validNumber } from '../mini/mini-model'
import { isOneTimeTraffic, trafficRuleLabel, trafficUsageLabel } from '../traffic-display'
import { filledSegments, loadMetric, quotaMetric, resetDays, speedTone, combinedSpeedTrail, type LuminaPlusView, type SpeedTrail } from './luminaplus-model'
import { SpeedPulse } from './SpeedPulse'
import { LuminaPlusTrafficPopover } from './LuminaPlusTrafficPopover'
import { CYCLE_LABELS, isPermanent } from '../renewal'
import { SystemTrendChart, TrafficDialog } from '../deferred'
import { ProbeHistoryDialog } from '../components/ProbeHistoryDialog'
import { LazyCard } from '../LazyCard'

/** unit 只有流量才传：服务器的流量进制（traffic_unit） */
export const size = (value?: number, unit?: string) => validNumber(value) === undefined ? '—' : bytes(value, true, unit)
const percent = (value?: number) => validNumber(value) === undefined ? '—' : `${value!.toFixed(1)}%`

function LuminaPlusConnections({ server }: { server: ProbeServer }) {
  return <div className="probe-connections probe-connections--card lp-connections" aria-label="整机连接数" title="TCP：整机已建立连接；UDP：整机 socket。未上报显示 —。">
    <span title={`整机 TCP ESTABLISHED 连接数：${connectionCount(server.tcp_connections)}`}><ConnectionLabel protocol="TCP" /><strong>{connectionCount(server.tcp_connections)}</strong></span>
    <span title={`整机 UDP socket 数：${connectionCount(server.udp_connections)}`}><ConnectionLabel protocol="UDP" /><strong>{connectionCount(server.udp_connections)}</strong></span>
  </div>
}

function SegmentMeter({ value, tone, label }: { value?: number; tone: string; label: string }) {
  const count = filledSegments(value)
  return <div className={`lp-meter lp-tone-${tone}`} role="img" aria-label={`${label}：${value === undefined ? '未上报或无可用额度' : `${value.toFixed(1)}%`}`}>
    {Array.from({ length: 20 }, (_, i) => <i key={i} data-filled={i < count} style={{ '--lp-segment': i } as CSSProperties} />)}
  </div>
}

type TrendKind = 'cpu' | 'mem' | 'disk' | 'traffic'
const RESOURCE_TREND: Record<string, Exclude<TrendKind, 'traffic'>> = { CPU: 'cpu', 内存: 'mem', 磁盘: 'disk' }
const TREND_TITLE: Record<Exclude<TrendKind, 'traffic'>, string> = { cpu: 'CPU 使用率历史', mem: '内存使用率历史', disk: '磁盘使用率历史' }

type LuminaPlusCardProps = { server: ProbeServer; index: number; view: LuminaPlusView; trail?: SpeedTrail }

function LuminaPlusCardBody({ server, index, view, trail }: LuminaPlusCardProps) {
  const formatSpeed = useNetworkSpeed()
  const name = server.name || `服务器 ${index + 1}`
  // 点 CPU / 内存 / 磁盘看系统趋势，点流量看原始上下行日流量趋势；负载主控没有历史，不可点
  const [trend, setTrend] = useState<TrendKind | null>(null)
  const trendTrigger = (kind: TrendKind, label: string) => ({
    role: 'button', tabIndex: 0, 'aria-haspopup': 'dialog' as const, title: `点击查看${label}趋势`,
    onClick: (event: MouseEvent) => { event.stopPropagation(); setTrend(kind) },
    onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setTrend(kind) } },
  })
  const trendDialog = trend === 'traffic' ? <TrafficDialog server={server} close={() => setTrend(null)} />
    : trend ? <ProbeHistoryDialog title={TREND_TITLE[trend]} subtitle={name} closeLabel={`关闭${TREND_TITLE[trend]}`} close={() => setTrend(null)}>
      <SystemTrendChart serverIndex={index} metric={trend} fixedAxis={false} />
    </ProbeHistoryDialog> : null
  const flag = !hasLeadingFlag(name) ? regionFlag(server.region || server.region_country) : ''
  const country = regionCountryLabel(server) || server.region_name || server.region
  const load = loadMetric(server)
  const quota = quotaMetric(server)
  const reset = resetDays(server.period_end)
  const expiresAt = expiryTime(server)
  const expiryDate = expiresAt === undefined ? undefined : new Date(expiresAt).toLocaleDateString('sv-SE')
  const days = expiresAt === undefined ? undefined : Math.ceil((expiresAt - Date.now()) / 86400000)
  const age = validNumber(server.uptime) === undefined ? '—' : server.uptime! >= 86400 ? `${Math.floor(server.uptime! / 86400)} 天` : `${Math.floor(server.uptime! / 3600)} 时`
  const permanent = isPermanent(server)
  const cycle = CYCLE_LABELS[server.renewal_cycle || 'month']
  // 主控折算好的人民币价优先（与顶部资产统计同一口径），外币原价跟在后面；没有折算时照旧显示原币种
  const currency = server.renewal_currency?.trim().toUpperCase() || 'CNY'
  const cny = validNumber(server.renewal_price_cny)
  const original = validNumber(server.renewal_price)
  const amount = cny ?? original
  const unit = cny !== undefined || currency === 'CNY' ? '¥' : currency
  const price = amount === undefined ? undefined : `${unit === '¥' ? '¥' : `${unit} `}${amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} / ${cycle}`
  const originalPrice = cny !== undefined && original !== undefined && currency !== 'CNY' ? `${currency} ${original.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}` : undefined
  const priceTitle = price && originalPrice ? `${price}（原价 ${originalPrice}）` : price
  const compactPrice = amount === undefined ? '—' : `${unit}${amount.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 2 })}/${cycle}`
  const remainingDays = permanent ? '永久' : days === undefined ? '—' : days < 0 ? `已过期 ${Math.abs(days)} 天` : days === 0 ? '今天到期' : `${days} 天`
  const directions = (['upload', 'download'] as const).map(direction => ({
    direction, Icon: direction === 'upload' ? ArrowUp : ArrowDown,
    label: direction === 'upload' ? '上行' : '下行',
    value: direction === 'upload' ? server.upload_speed : server.download_speed,
    total: direction === 'upload' ? server.traffic_used_up : server.traffic_used_down,
  }))
  const resources = [
    { label: 'CPU', Icon: Cpu, tone: 'cpu', value: percent(validNumber(server.cpu_pct)), percent: validNumber(server.cpu_pct), note: server.cpu_cores ? `${server.cpu_cores} 核${server.cpu_threads ? ` · ${server.cpu_threads} 线程` : ''}` : '核心数未上报' },
    { label: '内存', Icon: MemoryStick, tone: 'memory', value: percent(ratio(server.mem_used, server.mem_total)), percent: ratio(server.mem_used, server.mem_total), note: `${size(server.mem_used)} / ${size(server.mem_total)}` },
    { label: '磁盘', Icon: HardDrive, tone: 'disk', value: percent(ratio(server.disk_used, server.disk_total)), percent: ratio(server.disk_used, server.disk_total), note: `${size(server.disk_used)} / ${size(server.disk_total)}` },
    { label: '负载', Icon: Gauge, tone: 'load', value: load.value === undefined ? '—' : load.value.toFixed(2), percent: load.percent, note: server.loadavg || '负载未上报' },
  ]
  if (view === 'list') {
    // 列表行（2026-12-19 改版）：左半是身份、网速、周期流量、到期和费用，右半是四条占用条加「延迟 / 丢包」两栏
    const code = (server.region || server.region_country || '').trim()
    const place = [server.region_city, country].filter(Boolean).join(' · ')
    const system = [server.os, server.arch].filter(Boolean).join(' · ')
    const up = validNumber(server.upload_speed), down = validNumber(server.download_speed)
    const speed = (value?: number) => value === undefined ? '—' : formatSpeed(value)
    const stat = (label: string, tone: string, value: string, title?: string) => <div title={title}><span className={tone}>{label}</span><strong>{value}</strong></div>
    const meters = [
      ...resources.slice(0, 3).map(item => ({ label: item.label === '磁盘' ? '硬盘' : item.label, tone: item.tone, value: item.value, percent: item.percent, note: item.label === 'CPU' && !server.cpu_cores ? '—' : item.note, kind: RESOURCE_TREND[item.label] as TrendKind, trendLabel: item.label })),
      { label: '周期流量', tone: quota.exceeded ? 'danger' : 'traffic', value: quota.unlimited ? '不限' : percent(quota.percent), percent: quota.percent, note: `${size(quota.used, server.traffic_unit)} / ${quota.unlimited ? '不限' : size(quota.limit, server.traffic_unit)}`, kind: 'traffic' as TrendKind, trendLabel: '日流量' },
    ]
    return <article className={`lp-list-row${server.online ? '' : ' is-offline'}`} aria-label={name}>
      <div className="lp-list-info">
        <header className="lp-list-head">
          <a href={`#/server/${index}`} className="lp-name" title={`${name} · 查看详情`}>{flag && <Twemoji>{flag}</Twemoji>}{/^[A-Za-z]{2}$/.test(code) && <small className="lp-list-code">{code.toUpperCase()}</small>}<h2>{name}</h2></a>
          <div className="lp-card-actions"><UnlockButton server={server} /><LuminaPlusTrafficPopover server={server} name={name} /></div>
          <i className="lp-status" role="img" aria-label={server.online ? '在线' : '离线'} title={server.online ? '在线' : '离线'} />
        </header>
        <ul className="lp-list-meta">
          <li title={system || '系统未上报'}><span className="lp-list-os"><SystemIcon server={server} /></span><span>{system || '系统未上报'}</span></li>
          <li title={place || '地区未上报'}><Globe2 size={13} /><span>地区：{place || '未知'}</span></li>
          <li title={server.provider_name || '服务商未上报'}>{server.provider_logo ? <ProviderLogo path={server.provider_logo} size={13} /> : <Building2 size={13} />}<span>服务商：{server.provider_name || '未上报'}</span></li>
          <li title="TCP：整机已建立连接；UDP：整机 socket。未上报显示 —。"><Cable size={13} /><span>连接：TCP {connectionCount(server.tcp_connections)} · UDP {connectionCount(server.udp_connections)}</span></li>
        </ul>
        {!returnRoutesHidden(server) && <div className="lp-routes" role="group" aria-label="电信、联通、移动回程"><ReturnRouteBadges routes={server.return_routes || []} routesV6={server.return_routes_v6} telecomPaidPeer={server.telecom_paid_peer} variant="lumina" /></div>}
        <div className="lp-list-stats">
          <div><span className="lp-warm"><ArrowUp size={12} />上行</span><strong>{speed(up)}</strong></div>
          <div className="lp-trend-trigger" {...trendTrigger('traffic', '日流量')}><span className="lp-blue">实时速率<ChartLine size={11} /></span><strong>{up === undefined || down === undefined ? '—' : formatSpeed(up + down)}</strong></div>
          <div><span className="lp-green"><ArrowDown size={12} />下行</span><strong>{speed(down)}</strong></div>
        </div>
        <div className="lp-list-stats is-minor">
          {stat('周期上行', 'lp-warm', size(server.traffic_used_up, server.traffic_unit))}
          {stat('周期下行', 'lp-blue', size(server.traffic_used_down, server.traffic_unit))}
          {stat(server.online ? '在线时长' : '离线', 'lp-green', server.online ? age : '—')}
        </div>
        <div className="lp-list-stats is-minor lp-list-bill">
          {stat('到期时间', 'lp-warm', permanent ? '永久' : expiryDate || '未设置', permanent ? '永久买断，无到期日' : `剩余：${remainingDays}`)}
          {stat('流量重置', 'lp-blue', reset !== undefined ? reset === 0 ? '今天' : `${reset} 天后` : isOneTimeTraffic(server) ? '一次性' : '—', trafficRuleLabel(server))}
          {stat('费用金额', 'lp-green', price || '—', priceTitle || '续费价格未设置')}
        </div>
      </div>
      <div className="lp-list-side">
        <div className="lp-list-meters">{meters.map(item => <div key={item.label} className={`lp-list-meter lp-trend-trigger lp-tone-${item.tone}`} {...trendTrigger(item.kind, item.trendLabel)}>
          <div className="lp-list-meter-head"><b>{item.label}<ChartLine size={12} /></b><strong>{item.value}</strong></div>
          <div className="lp-line" role="img" aria-label={`${item.label}：${item.percent === undefined ? '未上报或无可用额度' : `${item.percent.toFixed(1)}%`}`}><i style={{ width: `${Math.max(0, Math.min(100, item.percent ?? 0))}%` }} /></div>
          <small title={item.note}>{item.note}</small>
        </div>)}</div>
        <CardPingGroups ping={server.ping} serverIndex={index} serverName={server.name} variant="columns" />
      </div>
      {trendDialog}
    </article>
  }
  return <article className={`lp-card${server.online ? '' : ' is-offline'}`} aria-label={name}>
    <header className="lp-card-head">
      <a href={`#/server/${index}`} className="lp-name" title={`${name} · 查看详情`}><i className="lp-status" aria-label={server.online ? '在线' : '离线'} />{flag && <Twemoji>{flag}</Twemoji>}<h2>{name}</h2></a>
      <div className="lp-card-actions"><UnlockButton server={server} /><LuminaPlusTrafficPopover server={server} name={name} /><span className="lp-os" title={server.os || '系统未上报'}><SystemIcon server={server} /></span></div>
    </header>
    <div className="lp-badges"><span title={country || '地区未上报'}>{country || '地区未知'}</span>{view !== 'mini' && server.provider_name && <span title={server.provider_name}><ProviderLogo path={server.provider_logo} size={14} style={{ marginRight: 5, verticalAlign: '-2px' }} />{server.provider_name}</span>}{view !== 'mini' && <span className={`lp-state-badge ${server.online ? 'is-online' : ''}`}>{server.online ? '在线' : '离线'}</span>}{view !== 'compact' && price && <span className="lp-price" title={priceTitle}><Wallet size={13} />{price}{originalPrice && <small className="lp-price-original">{originalPrice}</small>}</span>}</div>
    <div className="lp-resources">{resources.map(item => <div key={item.label} {...(RESOURCE_TREND[item.label] ? { className: 'lp-resource lp-trend-trigger', ...trendTrigger(RESOURCE_TREND[item.label], item.label) } : { className: 'lp-resource' })}>
      <div className="lp-resource-label"><span><item.Icon size={15} />{item.label}</span><strong>{item.value}</strong></div>
      <p title={item.note}>{item.note}</p><SegmentMeter value={item.percent} tone={item.tone} label={item.label === '负载' ? '按逻辑 CPU 数归一化的负载' : item.label} />
    </div>)}</div>
    {view === 'large' ? <section className="lp-network" aria-label="网络速度与周期流量">
      <div className="lp-speed-grid">{(['upload', 'download'] as const).map(direction => {
        const up = direction === 'upload', Icon = up ? ArrowUp : ArrowDown
        const value = up ? server.upload_speed : server.download_speed
        const text = validNumber(value) === undefined ? '—' : formatSpeed(value!)
        const [amount, unit] = text.split(' ')
        return <div className={`lp-speed lp-${direction}`} key={direction}><div className="lp-speed-value"><span><Icon size={17} />{up ? '上行' : '下行'}</span><strong className="lp-speed-tone" data-tone={speedTone(value)}>{amount}<small>{unit}</small></strong></div>
          <SpeedPulse samples={trail?.[direction] || []} value={value} online={server.online} />
          <div className="lp-period lp-trend-trigger" {...trendTrigger('traffic', '日流量')} title={`本周期${up ? '上行' : '下行'}流量 · 点击查看日流量趋势`}><span><Globe2 size={15} />{up ? '出站' : '入站'}</span><b>{size(up ? server.traffic_used_up : server.traffic_used_down, server.traffic_unit)}</b></div></div>
      })}</div>
      <LuminaPlusConnections server={server} />
    </section> : view === 'compact' ? <section className="lp-info-strip" aria-label="实时速度、周期流量、到期费用与连接数">
      <div className="lp-info-tile lp-info-speeds" role="group" aria-label="实时速度">{directions.map(({ direction, Icon, label, value }) => {
        const [amount, unit] = (validNumber(value) === undefined ? '—' : formatSpeed(value!)).split(' ')
        return <span key={direction} className={`lp-info-speed lp-${direction}`} title={`${label}实时速度`}><Icon size={11} /><strong className="lp-speed-tone" data-tone={speedTone(value)}>{amount}<small>{unit}</small></strong></span>
      })}<SpeedPulse samples={combinedSpeedTrail(trail)} value={validNumber(server.upload_speed) !== undefined && validNumber(server.download_speed) !== undefined ? server.upload_speed! + server.download_speed! : undefined} online={server.online} /></div>
      <div className="lp-info-tile lp-info-totals lp-trend-trigger" {...trendTrigger('traffic', '日流量')} aria-label="周期流量，点击查看日流量趋势">{directions.map(({ direction, Icon, label, total }) => <span key={direction} title={`本周期${label}流量`}><Icon size={11} /><strong>{size(total, server.traffic_unit)}</strong></span>)}</div>
      <div className="lp-info-tile lp-info-billing" role="group" aria-label="剩余天数与续费费用"><span className="lp-info-expiry" title={permanent ? '永久买断，无到期日' : `到期日期：${expiryDate || '未设置'} · ${remainingDays}`}><CalendarDays size={11} /><strong>{permanent ? '永久' : days === undefined ? '—' : days > 0 ? `余 ${days}天` : remainingDays}</strong></span><span className="lp-info-price" title={priceTitle || '续费价格未设置'}><Wallet size={11} /><strong>{compactPrice}{originalPrice && <small className="lp-price-original">{originalPrice}</small>}</strong></span></div>
      <div className="lp-info-tile" role="group" aria-label="连接数"><LuminaPlusConnections server={server} /></div>
    </section> : <section className="lp-mini-network" aria-label="实时速度、周期流量与连接数">
      {directions.map(({ direction, Icon, label, value, total }) => <div className="lp-mini-flow" key={direction}>
        <span className={`lp-${direction}`} title={`${label}实时速度`}><Icon size={13} /><strong className="lp-speed-tone" data-tone={speedTone(value)}>{validNumber(value) === undefined ? '—' : formatSpeed(value!)}</strong></span>
        <span className="lp-trend-trigger" {...trendTrigger('traffic', '日流量')} title={`本周期${label}流量 · 点击查看日流量趋势`}><small>周期{label}</small><b>{size(total, server.traffic_unit)}</b></span>
      </div>)}
      <LuminaPlusConnections server={server} />
    </section>}
    {view !== 'mini' && <div className="lp-quota lp-trend-trigger" {...trendTrigger('traffic', '日流量')} title={`${trafficUsageLabel(server)} · ${trafficRuleLabel(server)} · 点击查看日流量趋势`}>
      <div className="lp-quota-heading"><span><Database size={14} />{quota.unlimited ? '不限流量' : quota.exceeded ? '额度已超出' : `剩余 ${size(quota.remaining, server.traffic_unit)}`}{reset !== undefined ? <small>· {reset === 0 ? '今天重置' : `${reset}天后重置`}</small> : isOneTimeTraffic(server) && <small>· 一次性</small>}</span>{view === 'compact' ? <span className="lp-quota-age" title="运行时间">{server.online ? '在线' : '离线'}：{age}</span> : <span>{size(quota.used, server.traffic_unit)} / {quota.unlimited ? '不限' : size(quota.limit, server.traffic_unit)}</span>}</div>
      <div className="lp-quota-meter"><SegmentMeter value={quota.percent} tone={quota.exceeded ? 'danger' : 'traffic'} label="已用计费额度" />{view === 'compact' && <span>{size(quota.used, server.traffic_unit)} / {quota.unlimited ? '不限' : size(quota.limit, server.traffic_unit)}</span>}</div>
    </div>}
    <ConnectionHistory server={server} serverIndex={index} />
    <CardPingGroups ping={server.ping} serverIndex={index} serverName={server.name} variant="classic" averageOnly={view === 'mini'} />
    {/* 主控设了这台不显示回程：整行不画，不留三格「未知」 */}
    {!returnRoutesHidden(server) && <div className="lp-routes" role="group" aria-label="电信、联通、移动回程"><ReturnRouteBadges routes={server.return_routes || []} routesV6={server.return_routes_v6} telecomPaidPeer={server.telecom_paid_peer} variant="lumina" /></div>}
    {view === 'mini' ? <footer className="lp-mini-footer"><span title="到期日期"><CalendarDays size={12} /><time dateTime={expiryDate}>{permanent ? '永久' : expiryDate || '未设置到期'}</time></span><strong title={`剩余天数 · 已运行 ${age}`} className={days !== undefined && days <= 30 ? 'is-warm' : ''}>{remainingDays}</strong></footer> : view === 'large' && <div className="lp-lifetime" role="group" aria-label="运行时间与到期信息">
      <div><span><RefreshCw size={15} />运行时间</span><strong className="lp-age">{age}</strong></div>
      <div><span><CalendarDays size={15} />到期日期</span><time dateTime={expiryDate}>{permanent ? '永久' : expiryDate || '未设置'}</time></div>
      <div><span><Hourglass size={15} />剩余天数</span><strong className={days !== undefined && days <= 30 ? 'is-warm' : ''}>{remainingDays}</strong></div>
    </div>}
    {trendDialog}
  </article>
}

const MemoLuminaPlusCardBody = memo(LuminaPlusCardBody)

const ESTIMATED_HEIGHT: Record<LuminaPlusView, number> = { large: 706, compact: 580, mini: 465, list: 358 }
/** 列表行在 960px 及以下左右两半叠成上下，高出一大截 */
const LIST_STACKED_HEIGHT = 617

function LuminaPlusCard(props: LuminaPlusCardProps) {
  return <LazyCard className={props.view === 'list' ? 'lp-list-row' : 'lp-card'} name={props.server.name || `服务器 ${props.index + 1}`} estimatedHeight={props.view === 'list' && typeof window !== 'undefined' && window.innerWidth <= 960 ? LIST_STACKED_HEIGHT : ESTIMATED_HEIGHT[props.view]}><MemoLuminaPlusCardBody {...props} /></LazyCard>
}

export default memo(LuminaPlusCard)
