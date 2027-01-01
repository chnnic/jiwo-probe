import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, Globe2 } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { useNetworkSpeed } from '../use-network-speed'
import { useProbe } from '../use-probe'
import { bytes } from '../server-format'
import { connectionTotals } from '../probe-overview'
import { sharedTrafficUnit } from '../traffic-display'
import { cosmosOverview, cosmosRegions, dskPct, serverCountry } from '../cosmos/cosmos-model'
import { MeridianChart } from '../meridian/MeridianChart'
import { niceByteCeil, pctText, pushThroughput, regionZone, type ThroughputSample } from '../meridian/meridian-model'
import { Figure, readPref, Segmented, serverName, splitUnit, writePref } from '../meridian/meridian-ui'
import { RankBoard } from './StarTideRanks'
import { buildBoards, dailyFlow, fleetPing, mean, type Boards, type Reading, type Tone } from './startide-model'

const Globe = lazy(() => import('../meridian/MeridianGlobe'))
type Summary = ReturnType<typeof cosmosOverview>
const minute = 60_000
const blank: ProbeServer[] = []

function Status({ servers, summary, onOffline }: { servers: ProbeServer[]; summary: Summary; onOffline: () => void }) {
  const { online, total, offline } = summary
  return <section className="st-block st-status">
    <header className="st-heading">
      <h2>集群状态</h2>
      {offline ? <button type="button" className="st-link st-offline" data-tone={offline / total >= 0.3 ? 'bad' : 'warn'}
        title={servers.flatMap((s, i) => s.online ? [] : serverName(s, i)).join('、')}
        onClick={onOffline}><i className="st-dot" />{offline} 台离线<ArrowUpRight size={14} /></button>
        : <span>{total ? '全部在线' : '暂无服务器'}</span>}
    </header>
    <div className="st-uptime">
      <div className="st-count" data-large={total >= 100 || undefined}><b>{online}</b><small>/ {total}</small></div>
      {!!total && <div className="st-availability">
        <span>在线率 <strong>{pctText(online / total * 100)}%</strong></span>
        <div className="st-strip" aria-hidden="true">
          {total <= 32 ? servers.map((s, i) => <i key={i} title={serverName(s, i) + (s.online ? ' · 在线' : ' · 离线')} data-online={!!s.online} />)
            : <><i data-online="true" style={{ flex: online }} /><i data-online="false" style={{ flex: offline }} /></>}
        </div>
      </div>}
    </div>
  </section>
}

function Gauges({ servers, summary }: { servers: ProbeServer[]; summary: Summary }) {
  const values = [summary.cpuAvg, summary.memAvg, mean(servers.filter(s => s.online).map(dskPct))]
  return <div className="st-gauges" aria-label="在线服务器平均占用">
    {['CPU', '内存', '硬盘'].map((label, i) => {
      const value = values[i]
      return <div key={label} data-tone={value === undefined || value < 80 ? 'normal' : value < 90 ? 'warn' : 'bad'}>
        <svg viewBox="0 0 100 53" aria-hidden="true" fill="none" strokeWidth="6">
          <path d="M5 50a45 45 0 0 1 90 0" />
          {value !== undefined && <path d="M5 50a45 45 0 0 1 90 0" pathLength="100" strokeDasharray={`${value} 100`} />}
          <path d="M12 50a38 38 0 0 1 76 0" pathLength="100" strokeWidth="3" strokeDasharray="1 4" />
        </svg>
        <Figure value={value === undefined ? '—' : value.toFixed(1)} unit={value === undefined ? '' : '%'} />
        <small>平均 {label}</small>
      </div>
    })}
  </div>
}

function Connections({ servers }: { servers: ProbeServer[] }) {
  const online = useMemo(() => servers.filter(server => server.online), [servers])
  const current = useMemo(() => connectionTotals(online), [online])
  if (!current) return null
  return <div className="st-connections">
    <Figure value={current.total.toLocaleString('en-US')} unit="连接" />
    {online.some(s => s.tcp_connections !== undefined) && <span>TCP <b>{current.tcp.toLocaleString('en-US')}</b></span>}
    {online.some(s => s.udp_connections !== undefined) && <span>UDP <b>{current.udp.toLocaleString('en-US')}</b></span>}
  </div>
}

function Flow({ servers, summary, live, days }: { servers: ProbeServer[]; summary: Summary; live: boolean; days: boolean }) {
  const speed = useNetworkSpeed()
  const { updatedAt } = useProbe()
  const [samples, setSamples] = useState<ThroughputSample[]>([])
  const [period, setPeriod] = useState<'live' | 'week'>('week')
  const daily = useMemo(() => days ? dailyFlow(servers) : [], [days, servers])
  const unit = sharedTrafficUnit(servers)
  const weekly = period === 'week' && daily.length > 1
  const hasSpeed = servers.some(s => s.online && (s.upload_speed !== undefined || s.download_speed !== undefined))
  const hasTraffic = servers.some(s => s.traffic_used !== undefined || s.traffic_used_total !== undefined)
  useEffect(() => {
    if (!live || !updatedAt || !hasSpeed) return
    setSamples(rows => pushThroughput(rows, { t: updatedAt, up: summary.speedOut, down: summary.speedIn }, 10 * minute))
  }, [live, updatedAt, hasSpeed, summary.speedOut, summary.speedIn])
  const values = weekly ? daily : samples
  return <section className="st-flow">
    <header>
      <span>总带宽 <b>{hasSpeed ? speed(summary.speedIn + summary.speedOut) : '—'}</b></span>
      {hasTraffic && <span>本期流量 <b>{bytes(summary.periodUsed, true, unit)}</b></span>}
      {daily.length > 1 && <Segmented label="流量范围" value={period} onChange={setPeriod}
        options={[{ key: 'live', label: '实时', title: '本站打开后最近 10 分钟的网速' }, { key: 'week', label: `${daily.length} 天`, title: '每日原始上下行流量' }]} />}
    </header>
    <MeridianChart height={110} times={values.map(v => v.t)} dayAxis={weekly}
      series={[{ label: '下行', data: values.map(v => v.down), color: 'var(--md-line-1)', area: true },
        { label: '上行', data: values.map(v => v.up), color: 'var(--md-line-2)', area: true }]}
      ceil={value => niceByteCeil(value, weekly && unit === 'decimal' ? 1000 : 1024)}
      format={value => weekly ? bytes(value, true, unit) : speed(value)} empty="等待网速采样" />
  </section>
}

function Health({ servers }: { servers: ProbeServer[] }) {
  const { updatedAt } = useProbe()
  const [metric, setMetric] = useState<'latency' | 'loss'>('loss')
  const { latency, loss, history } = useMemo(() => fleetPing(servers), [servers])
  const times = history.map((_, i) => (updatedAt ?? Date.now()) - (history.length - 1 - i) * 5 * minute)
  const isLatency = metric === 'latency'
  return <div className="st-health" role="group" aria-label="近一小时探测走势">
    <button type="button" aria-pressed={isLatency} onClick={() => setMetric('latency')} title="显示近一小时平均延迟">
      平均延迟<Figure value={latency === undefined ? '—' : latency.toFixed(1)} unit={latency === undefined ? '' : 'ms'} />
    </button>
    <button type="button" aria-pressed={!isLatency} onClick={() => setMetric('loss')} title="显示近一小时平均丢包率">
      平均丢包<Figure value={loss === undefined ? '—' : loss.toFixed(2)} unit={loss === undefined ? '' : '%'} />
    </button>
    <MeridianChart height={52} times={times} format={v => isLatency ? v.toFixed(0) + ' ms' : v.toFixed(1) + '%'}
      series={[{ label: isLatency ? '延迟' : '丢包', color: isLatency ? 'var(--md-line-2)' : 'var(--md-accent)', area: true,
        data: history.map(r => r[metric] ?? null) }]} empty="暂无历史" />
  </div>
}

// 星环只画一次。地球保持原有的旋转与拖拽，带宽读数排在画布两侧。
const orbit = <svg className="st-orbit" viewBox="0 0 600 340" fill="none" aria-hidden="true">
  <g transform="rotate(-14 300 170)" stroke="currentColor">
    <ellipse cx="300" cy="170" rx="275" ry="74" strokeWidth=".8" opacity=".45" />
    <ellipse cx="300" cy="170" rx="302" ry="90" strokeDasharray="1 5" opacity=".5" />
    <circle cx="44" cy="197" r="3" fill="currentColor" stroke="none" />
    <circle cx="501" cy="119" r="4" />
    <circle cx="501" cy="119" r="1.5" fill="currentColor" />
  </g>
  <circle cx="300" cy="170" r="156" stroke="currentColor" opacity=".16" />
  <circle cx="300" cy="170" r="161" stroke="currentColor" opacity=".48" strokeWidth="3.5" strokeDasharray=".7 5.62" />
  <circle cx="300" cy="170" r="162" stroke="currentColor" opacity=".56" strokeWidth="8" strokeDasharray="1 62.62" />
  <g fill="currentColor">
    <path d="M97 202q1 10 11 11-10 1-11 11-1-10-11-11 10-1 11-11Z" />
    <path d="M555 109q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9Z" />
    <circle cx="148" cy="75" r="2" /><circle cx="476" cy="257" r="2" />
  </g>
</svg>

function Locations({ servers, boards, summary, globe, onRegion, dark, highlight }: {
  servers: ProbeServer[]; boards: Boards; summary: Summary; globe: boolean; onRegion: (key: string) => void; dark: boolean; highlight?: string
}) {
  const speed = useNetworkSpeed()
  const [fold, setFold] = useState(() => readPref('jiwo-startide-globe-fold', '0') === '1')
  const regions = useMemo(() => {
    if (!globe) return []
    const alerts = new Map<string, Exclude<Tone, 'normal'>>()
    for (const row of [...boards.loss, ...boards.connections, ...boards.resources]) {
      const key = serverCountry(servers[row.index])
      if (row.tone !== 'normal' && alerts.get(key) !== 'bad') alerts.set(key, row.tone)
    }
    const states = new Map<string, (string | undefined)[]>()
    for (const server of servers) {
      const key = serverCountry(server)
      if (!states.has(key)) states.set(key, [])
      states.get(key)!.push(server.region_name)
    }
    return cosmosRegions(servers).map(r => ({
      ...r, zone: regionZone(r.key, states.get(r.key) ?? []),
      alert: r.online !== r.total ? 'bad' as const : alerts.get(r.key),
    }))
  }, [servers, boards, globe])
  const down = servers.some(s => s.online && s.download_speed !== undefined)
  const up = servers.some(s => s.online && s.upload_speed !== undefined)
  return <section className="st-geo" data-fold={fold}>
    <header className="st-heading">
      <h2>全球网络</h2>
      {globe && <><span><Globe2 size={14} aria-hidden="true" />{regions.length} 个国家和地区</span>
        <button type="button" aria-expanded={!fold} aria-label={fold ? '展开地球' : '收起地球'}
          onClick={() => { writePref('jiwo-startide-globe-fold', fold ? '0' : '1'); setFold(!fold) }}><ChevronDown size={16} /></button></>}
    </header>
    <div className="st-scene">
      {globe && <div className="st-space">
        {orbit}
        <Suspense fallback={null}>
          <Globe dark={dark} compact spinKey="jiwo-startide-spin" regions={regions} formatSpeed={speed}
            highlight={highlight} onPick={onRegion} />
        </Suspense>
      </div>}
      <div className="st-direction st-down"><span><ArrowDown />实时下行</span><Figure {...splitUnit(down ? speed(summary.speedIn) : '—')} /></div>
      <div className="st-direction st-up"><span><ArrowUp />实时上行</span><Figure {...splitUnit(up ? speed(summary.speedOut) : '—')} /></div>
    </div>
  </section>
}

export default function StarTideOverview({ data, dark, error, inspect, onRegion, onOffline }: {
  data: ProbePayload; dark: boolean; error?: string; inspect: (row: Reading) => void; onRegion: (key: string) => void; onOffline: () => void
}) {
  const { fromSnapshot, updatedAt } = useProbe()
  const servers = data.servers ?? blank
  const [highlight, setHighlight] = useState<string>()
  const summary = useMemo(() => cosmosOverview(servers), [servers])
  const boards = useMemo(() => buildBoards(data, updatedAt ?? Date.now()), [data, updatedAt])
  const globe = data.show_globe !== false && servers.some(s => serverCountry(s))
  const events = { data, inspect, onHighlight: setHighlight }
  if (!servers.length) return <main className="st-blank">
    <div>{orbit}<Globe2 size={68} strokeWidth={1} aria-hidden="true" /></div>
    <h1>暂无服务器</h1>
    <p role="status">{error ? '正在重新连接主控' : '主控上报服务器后，这里会自动显示监控数据。'}</p>
  </main>
  return <main className="st-overview">
    <div className="st-hosts">
      <Status servers={servers} summary={summary} onOffline={onOffline} />
      {data.show_resource_heatmap !== false && <RankBoard {...events} rows={boards.resources} board="resources">
        <Gauges servers={servers} summary={summary} />
      </RankBoard>}
      <RankBoard {...events} rows={boards.connections} board="connections">
        <Connections servers={servers} />
      </RankBoard>
    </div>
    <div className={`st-center ${globe ? '' : 'st-no-globe'}`}>
      <Locations servers={servers} summary={summary} boards={boards} dark={dark} globe={globe} onRegion={onRegion} highlight={highlight} />
      <Flow servers={servers} summary={summary} live={!fromSnapshot && !error} days={data.show_daily_trend !== false && data.show_traffic_7d !== false} />
      {data.show_traffic_hotspots !== false && <RankBoard {...events} rows={boards.speed} board="speed" />}
    </div>
    <div className="st-watch">
      <RankBoard {...events} rows={boards.loss} board="loss"><Health servers={servers} /></RankBoard>
      {data.show_traffic_quota !== false && <RankBoard {...events} rows={boards.quota} board="quota" />}
      {data.show_renewal_timeline !== false && <RankBoard {...events} rows={boards.expiry} board="expiry" />}
    </div>
  </main>
}
