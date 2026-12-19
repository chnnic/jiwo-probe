// 子午线主题的总览页：三栏——状态与资源、地球与服务器、吞吐与需关注。
// 版式参考 Meridian（Rosélune）状态页的总览（说明见 NOTICE.md）。主控没有「近 30 天在线率」和事件记录，
// 这两块换成了本站有的数据：延迟探测近 1 小时的走势、需要关注的服务器和最近到期。
import { lazy, Suspense, useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronRight, CircleOff } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { Twemoji } from '../Twemoji'
import { useNetworkSpeed } from '../use-network-speed'
import { bytes } from '../server-format'
import { sharedTrafficUnit } from '../traffic-display'
import { dailyTrafficTotals, serverPing } from '../probe-overview'
import { upcomingExpiries } from '../renewal'
import { attentionList, cosmosOverview, cosmosRegions, expiryBrief, reasonText, serverCountry } from '../cosmos/cosmos-model'
import { FLEET_STATE_LABELS, slotLabel } from '../cosmos/cosmos-quality'
import { MeridianChart } from './MeridianChart'
import { niceByteCeil, pctText, probeRibbon, pushThroughput, regionZone, resourceRows, statusHeadline, type ThroughputSample } from './meridian-model'
import { Bar, Figure, Flag, PAGE_HREF, SectionHead, Segmented, openRegion, percentText, readPref, serverHref, serverName, splitUnit, writePref } from './meridian-ui'

const MeridianGlobe = lazy(() => import('./MeridianGlobe'))

const RESOURCE_ROWS = 10
const SERVER_ROWS = 8
const LIVE_WINDOW_MS = 30 * 60 * 1000
const SPAN_KEY = 'jiwo-meridian-throughput'

// 全站合计网速的最近 30 分钟：记在模块里，切到别的页面再回来曲线还在
let liveSamples: ThroughputSample[] = []
let liveStamp: ProbeServer[] | undefined

function recordThroughput(servers: ProbeServer[], up: number, down: number, live: boolean) {
  if (!live || liveStamp === servers) return
  liveStamp = servers
  liveSamples = pushThroughput(liveSamples, { t: Date.now(), up, down }, LIVE_WINDOW_MS)
}

const TONE_ICON = { ok: Check, warn: AlertTriangle, bad: AlertTriangle, none: CircleOff }
const RIBBON_CLASS = { 'no-data': 'is-none', ok: 'is-ok', warn: 'is-warn', bad: 'is-bad' } as const

function StatusBlock({ data, error }: { data: ProbePayload; error?: string }) {
  const servers = data.servers || []
  const headline = error && !servers.length ? { tone: 'bad' as const, text: '连不上主控' } : statusHeadline(servers)
  const ribbon = useMemo(() => probeRibbon(servers), [servers])
  const regions = useMemo(() => cosmosRegions(servers).length, [servers])
  const online = servers.filter((server) => server.online).length
  const Icon = TONE_ICON[headline.tone]
  const title = data.title?.trim() || 'Jiwo Probe'
  return <section className="md-block">
    <SectionHead no="01" title="状态" />
    <div className={`md-status is-${headline.tone}`}>
      <span className="md-status-icon" aria-hidden="true"><Icon size={15} /></span>
      <strong>{headline.text}</strong>
    </div>
    <p className="md-status-note"><Twemoji>{title}</Twemoji>：{servers.length} 台服务器{regions > 0 && `，分布在 ${regions} 个国家和地区`}。{error ? '和主控的连接中断了，显示的是最近一次的数据。' : '主控推送新数据时页面自动更新。'}</p>
    <div className="md-avail">
      <div><Figure value={servers.length ? pctText(online / servers.length * 100) : '—'} unit="%" className="is-big" /><span>在线，{online}/{servers.length} 台</span></div>
      <div><Figure value={ribbon.okPct === undefined ? '—' : pctText(ribbon.okPct)} unit="%" className="is-big" /><span>探测正常，近 1 小时</span></div>
    </div>
    {ribbon.cells.length > 0 && <>
      <div className="md-ribbon" role="img" aria-label="近 1 小时延迟探测的走势">
        {ribbon.cells.map((cell, slot) => <i key={slot} className={RIBBON_CLASS[cell.state]}
          title={`${slotLabel(slot, ribbon.cells.length)}：${FLEET_STATE_LABELS[cell.state]}${cell.lossCount ? `，丢包 ${cell.lossCount} 台` : ''}${cell.slowCount ? `，高延迟 ${cell.slowCount} 台` : ''}`} />)}
      </div>
      <div className="md-ribbon-axis"><span>{ribbon.cells.length * 5} 分钟前</span><span>现在</span></div>
    </>}
  </section>
}

function ResourceBlock({ servers }: { servers: ProbeServer[] }) {
  const { rows, ranked } = useMemo(() => resourceRows(servers, RESOURCE_ROWS), [servers])
  const cell = (value: number | undefined) => <td><span className="md-res-num">{percentText(value)}{value !== undefined && <small>%</small>}</span><Bar pct={value} /></td>
  return <section className="md-block">
    <SectionHead no="02" title="资源" aside={ranked ? `占用最高的 ${rows.length} 台` : `${servers.filter((server) => server.online).length}/${servers.length} 台`} />
    {rows.length === 0 ? <p className="md-empty">暂无服务器</p> : <table className="md-res">
      <thead><tr><th scope="col">服务器</th><th scope="col">CPU</th><th scope="col">内存</th><th scope="col">硬盘</th></tr></thead>
      <tbody>
        {rows.map((row) => <tr key={row.index} className={row.online ? '' : 'is-off'}>
          <th scope="row"><a href={serverHref(row.index)} title={row.name}><Twemoji>{row.name}</Twemoji></a></th>
          {cell(row.cpu)}{cell(row.mem)}{cell(row.disk)}
        </tr>)}
      </tbody>
    </table>}
  </section>
}

function ThroughputBlock({ servers, speedIn, speedOut }: { servers: ProbeServer[]; speedIn: number; speedOut: number }) {
  const networkSpeed = useNetworkSpeed()
  const unit = sharedTrafficUnit(servers)
  const daily = useMemo(() => dailyTrafficTotals(servers, 30), [servers])
  const [span, setSpanState] = useState<'live' | 'days'>(() => readPref(SPAN_KEY, 'live') === 'days' ? 'days' : 'live')
  const setSpan = (value: 'live' | 'days') => { writePref(SPAN_KEY, value); setSpanState(value) }
  const shown = span === 'days' && daily.length > 1 ? 'days' : 'live'
  const totals = liveSamples.map((sample) => sample.up + sample.down)
  const average = totals.length ? totals.reduce((sum, value) => sum + value, 0) / totals.length : speedIn + speedOut
  const peak = totals.length ? Math.max(...totals) : speedIn + speedOut
  const dayAverage = daily.length ? daily.reduce((sum, row) => sum + row.total, 0) / daily.length : 0
  const dayPeak = Math.max(0, ...daily.map((row) => row.total))
  return <section className="md-block">
    <SectionHead no="05" title="吞吐" aside={daily.length > 1 && <Segmented label="吞吐的时间范围" value={shown} onChange={setSpan}
      options={[{ key: 'live', label: '实时', title: '打开页面以来的合计网速，最多 30 分钟' }, { key: 'days', label: `${daily.length} 天`, title: '各服务器每日流量合计' }]} />} />
    <div className="md-pair">
      {shown === 'live'
        ? <><span>平均 <b>{networkSpeed(average)}</b></span><span>峰值 <b>{networkSpeed(peak)}</b></span></>
        : <><span>日均 <b>{bytes(dayAverage, true, unit)}</b></span><span>最高 <b>{bytes(dayPeak, true, unit)}</b></span></>}
    </div>
    {shown === 'live'
      ? <MeridianChart step height={170} ceil={niceByteCeil} format={(value) => networkSpeed(value)} times={liveSamples.map((sample) => sample.t)}
        series={[{ label: '合计', color: 'var(--md-accent)', area: true, data: totals }]} empty="等待实时数据…" />
      : <MeridianChart dayAxis height={170} ceil={(value) => niceByteCeil(value, unit === 'decimal' ? 1000 : 1024)} format={(value) => bytes(value, true, unit)}
        times={daily.map((row) => Date.parse(`${row.date}T12:00:00`))} series={[{ label: '每日流量', color: 'var(--md-accent)', area: true, data: daily.map((row) => row.total) }]} />}
    {shown === 'live' && <p className="md-foot-note">打开页面以来各服务器网速的合计，最多保留 30 分钟。</p>}
  </section>
}

function AttentionBlock({ servers }: { servers: ProbeServer[] }) {
  const issues = useMemo(() => attentionList(servers), [servers])
  const expiries = useMemo(() => upcomingExpiries(servers, Date.now(), 4).filter((item) => item.days <= 30), [servers])
  return <section className="md-block">
    <SectionHead no="06" title="需关注" aside={issues.length > 0 ? `${issues.length} 台` : undefined} />
    {issues.length === 0 && expiries.length === 0 && <p className="md-empty">一切正常，没有需要关注的服务器。</p>}
    {issues.length > 0 && <ul className="md-events">
      {issues.slice(0, 8).map((issue) => <li key={issue.index}>
        <a href={serverHref(issue.index)}>
          <i className={`md-dot is-${issue.reasons[0].level}`} aria-hidden="true" />
          <span className={`md-event-text is-${issue.reasons[0].level}`}>{reasonText(issue.reasons[0])}{issue.reasons.length > 1 && <small> 等 {issue.reasons.length} 项</small>}</span>
          <span className="md-event-name"><Twemoji>{issue.name}</Twemoji></span>
        </a>
      </li>)}
    </ul>}
    {issues.length > 8 && <a className="md-more" href={PAGE_HREF.servers}>还有 {issues.length - 8} 台，去服务器页查看<ChevronRight size={12} /></a>}
    {expiries.length > 0 && <>
      <h3 className="md-sub">最近到期</h3>
      <ul className="md-events">
        {expiries.map((item, slot) => <li key={slot}><div>
          <i className={`md-dot is-${item.days <= 7 ? 'bad' : 'warn'}`} aria-hidden="true" />
          <span className="md-event-text">{item.days < 0 ? `已过期 ${-item.days} 天` : item.days === 0 ? '今日到期' : `${item.days} 天后到期`}</span>
          <span className="md-event-name"><Twemoji>{item.name}</Twemoji></span>
        </div></li>)}
      </ul>
    </>}
  </section>
}

function ServerTable({ servers }: { servers: ProbeServer[] }) {
  const networkSpeed = useNetworkSpeed()
  const online = servers.filter((server) => server.online).length
  return <section className="md-block">
    <SectionHead no="04" title="服务器" aside={`${online}/${servers.length} 台在线`} />
    {servers.length === 0 ? <p className="md-empty">主控还没有下发任何服务器</p> : <table className="md-table md-table-home">
      <thead><tr><th scope="col">服务器</th><th scope="col">实时 ↑ / ↓</th><th scope="col">延迟</th><th scope="col">到期</th></tr></thead>
      <tbody>
        {servers.slice(0, SERVER_ROWS).map((server, index) => {
          const ping = server.online ? serverPing(server) : {}
          const expiry = expiryBrief(server)
          const region = [server.region_city, server.region_name || server.region_country].filter(Boolean).join(' · ')
          return <tr key={index} className={server.online ? '' : 'is-off'}>
            <th scope="row"><a href={serverHref(index)}>
              <i className={`md-dot is-${server.online ? 'ok' : 'bad'}`} aria-hidden="true" />
              <span className="md-cell-name"><b><Flag server={server} /><Twemoji>{serverName(server, index)}</Twemoji></b>{region && <small>{region}</small>}</span>
            </a></th>
            <td className="md-num">{server.online ? <><span>↑ {networkSpeed(server.upload_speed)}</span><span>↓ {networkSpeed(server.download_speed)}</span></> : <span className="md-muted">离线</span>}</td>
            <td className="md-num">{ping.latency === undefined ? '—' : `${ping.latency.toFixed(0)} ms`}</td>
            <td className={`md-num ${expiry?.tone ? `is-${expiry.tone}` : ''}`}>{expiry?.text || '—'}</td>
          </tr>
        })}
      </tbody>
    </table>}
    {servers.length > SERVER_ROWS && <a className="md-more" href={PAGE_HREF.servers}>查看全部 {servers.length} 台服务器<ChevronRight size={12} /></a>}
  </section>
}

export default function MeridianOverview({ data, error, dark, live }: { data: ProbePayload; error?: string; dark: boolean; live: boolean }) {
  const servers = data.servers || []
  const networkSpeed = useNetworkSpeed()
  const overview = useMemo(() => cosmosOverview(servers), [servers])
  const regions = useMemo(() => cosmosRegions(servers), [servers])
  // 地球标签上的当地时间：跨多个时区的国家（美国等）按这个国家各台服务器所在的州 / 省定时区
  const globeRegions = useMemo(() => {
    const states = new Map<string, (string | undefined)[]>()
    for (const server of servers) {
      const key = serverCountry(server)
      if (key) states.set(key, [...(states.get(key) || []), server.region_name])
    }
    return regions.map((region) => ({ ...region, zone: regionZone(region.key, states.get(region.key) || []) }))
  }, [regions, servers])
  recordThroughput(servers, overview.speedOut, overview.speedIn, live)
  const unit = sharedTrafficUnit(servers)
  const showGlobe = data.show_globe !== false && regions.length > 0
  const now = splitUnit(networkSpeed(overview.speedIn + overview.speedOut))
  const traffic = splitUnit(bytes(overview.todayTraffic ?? overview.periodUsed, true, unit))

  return <main className="md-main md-overview">
    <div className="md-col md-col-left">
      <StatusBlock data={data} error={error} />
      <ResourceBlock servers={servers} />
    </div>
    <div className="md-col md-col-center">
      <section className="md-block md-locations">
        <SectionHead no="03" title="位置" aside={regions.length > 0 ? `${regions.length} 个国家和地区` : undefined} />
        {showGlobe && <div className="md-globe-slot">
          <Suspense fallback={<div className="md-globe-loading" aria-hidden="true" />}>
            <MeridianGlobe regions={globeRegions} dark={dark} formatSpeed={networkSpeed} onPick={openRegion} />
          </Suspense>
        </div>}
        {showGlobe && <div className="md-legend">
          <span><i className="md-legend-pin" aria-hidden="true" />服务器所在地区 · 光晕和脉冲表示实时流量</span>
          <span className="md-legend-right">可拖动 · 点标记看那个地区的服务器</span>
          <span><i className="md-legend-arc" aria-hidden="true" />连线从服务器最多的地区出发</span>
          <span className="md-legend-right md-legend-credit">Natural Earth 1:50m</span>
        </div>}
        <div className="md-stats">
          <div><span>在线</span><Figure value={`${overview.online}/${overview.total}`} className="is-mid" /><small>台服务器在线</small></div>
          <div><span>当前吞吐</span><Figure value={now.value} unit={now.unit} className="is-mid" /><small>↑ {networkSpeed(overview.speedOut)} · ↓ {networkSpeed(overview.speedIn)}</small></div>
          <div><span>{overview.todayTraffic === undefined ? '本期流量' : '今日流量'}</span><Figure value={traffic.value} unit={traffic.unit} className="is-mid" /><small>{overview.todayTraffic === undefined ? '各台本期已用合计' : '全部服务器'}</small></div>
        </div>
      </section>
      <ServerTable servers={servers} />
    </div>
    <div className="md-col md-col-right">
      <ThroughputBlock servers={servers} speedIn={overview.speedIn} speedOut={overview.speedOut} />
      <AttentionBlock servers={servers} />
    </div>
  </main>
}
