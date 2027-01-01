// 子午线主题的服务器页：全部服务器，可按地区、状态筛选，搜索、排序；点一台打开详情抽屉。
// 两种视图：表格（照原版 Meridian 的服务器表）和卡片。访客没选过时桌面宽度用表格、手机宽度用卡片；选过之后记在本浏览器，照选的来。
// 表格在手机宽度下每一行折成一段（样式里换成网格）。
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Search, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { Twemoji } from '../Twemoji'
import { useNetworkSpeed } from '../use-network-speed'
import { bytes } from '../server-format'
import { setPingFamily, usePingFamily } from '../ping-family'
import { isIpv6Ping } from '../ping-groups'
import { returnRouteLines, returnRoutesHidden } from '../return-routes'
import {
  COSMOS_SORT_KEYS, COSMOS_SORT_LABELS, cosmosRegions, cpuPct, dskPct, expiryBrief, latencyTone, quotaPct, ramPct, selectServers, uptimeShort,
  type CosmosSortKey, type CosmosStatusFilter,
} from '../cosmos/cosmos-model'
import { useCardPing } from '../cosmos/cosmos-ui'
import { Bar, Flag, SectionHead, Segmented, openServer, percentText, readPref, serverHref, serverName, takePendingRegion, writePref } from './meridian-ui'

const SORT_KEY = 'jiwo-meridian-sort'
const VIEW_KEY = 'jiwo-meridian-server-view'
type ServerView = 'table' | 'cards'
/** 手机宽度：和样式里折叠表格的断点一致 */
const NARROW_QUERY = '(max-width: 760px)'
const isNarrow = () => typeof window !== 'undefined' && !!window.matchMedia?.(NARROW_QUERY).matches

function openFromClick(event: MouseEvent<HTMLElement>, index: number) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  if ((event.target as HTMLElement).closest('a, button')) return
  // 正在选中文字时不打开
  const selection = window.getSelection()
  if (selection && selection.type === 'Range' && selection.toString().length > 0) return
  openServer(index)
}

/** 延迟：照卡片延迟组的配置（主控探测点 / 后台变量 / 访客在别的主题里选的目标）列出各组的当前值 */
function PingCell({ server, index }: { server: ProbeServer; index: number }) {
  const { groups, average } = useCardPing(server, index)
  const shown = groups.filter((group) => group.target?.series)
  if (!server.online) return <span className="md-muted">—</span>
  if (!shown.length) {
    const ms = average?.series?.current_ms
    return typeof ms === 'number' && ms >= 0 ? <span className={`md-ping is-${latencyTone(ms)}`}>{ms.toFixed(0)} ms</span> : <span className="md-muted">—</span>
  }
  return <span className="md-pings">
    {shown.map((group, slot) => {
      const ms = group.target!.series!.current_ms, loss = group.target!.series!.loss_pct
      const tone = ms >= 0 ? latencyTone(ms) : 'bad'
      return <span key={slot} className={`md-ping is-${loss >= 10 ? 'bad' : tone}`} title={`${group.label}：${ms >= 0 ? `${ms.toFixed(1)} ms` : '超时'}，丢包 ${loss >= 0 ? `${loss.toFixed(1)}%` : '—'}`}>
        <em>{group.label}</em>{ms >= 0 ? ms.toFixed(0) : '超时'}
      </span>
    })}
  </span>
}

const ServerRow = memo(function ServerRow({ server, index }: { server: ProbeServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const quota = quotaPct(server)
  const used = server.traffic_used ?? server.traffic_used_total
  const expiry = expiryBrief(server)
  const region = [server.region_city, server.region_name || server.region_country].filter(Boolean).join(' · ')
  const routes = returnRoutesHidden(server) ? [] : returnRouteLines(server).lines.filter((line) => line.known)
  const meter = (label: string, value: number | undefined) => <td data-label={label}><span className="md-res-num">{percentText(value)}{value !== undefined && <small>%</small>}</span><Bar pct={value} /></td>
  return <tr className={server.online ? '' : 'is-off'} onClick={(event) => openFromClick(event, index)}>
    <th scope="row"><a href={serverHref(index)}>
      <i className={`md-dot is-${server.online ? 'ok' : 'bad'}`} aria-hidden="true" />
      <span className="md-cell-name">
        <b><Flag server={server} /><Twemoji>{serverName(server, index)}</Twemoji></b>
        <small>{[region, server.provider_name, server.online ? `已运行 ${uptimeShort(server.uptime)}` : '离线'].filter(Boolean).join(' · ')}</small>
        {routes.length > 0 && <small className="md-routes">{routes.map((line) => <span key={line.carrier} className={line.premium ? 'is-premium' : ''} title={line.title}>{line.routeType}{line.v6 && line.same ? ' 4·6' : ''}</span>)}</small>}
      </span>
    </a></th>
    {meter('CPU', cpu)}{meter('内存', mem)}{meter('硬盘', disk)}
    <td data-label="网速" className="md-num">{server.online ? <><span>↑ {networkSpeed(server.upload_speed)}</span><span>↓ {networkSpeed(server.download_speed)}</span></> : <span className="md-muted">—</span>}</td>
    <td data-label="流量" className="md-num">
      <span>{typeof used === 'number' ? bytes(Math.max(0, used), true, server.traffic_unit) : '—'}{server.traffic_limit ? <small> / {bytes(server.traffic_limit, false, server.traffic_unit)}</small> : null}</span>
      {quota !== undefined && <Bar pct={quota} />}
    </td>
    <td data-label="延迟"><PingCell server={server} index={index} /></td>
    <td data-label="到期" className={`md-num ${expiry?.tone ? `is-${expiry.tone}` : ''}`}>{expiry?.text || '—'}</td>
  </tr>
})

/** 卡片视图的一张卡片：内容和表格的一行相同，排成上下几段 */
const ServerCard = memo(function ServerCard({ server, index }: { server: ProbeServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const cpu = server.online ? cpuPct(server) : undefined, mem = server.online ? ramPct(server) : undefined, disk = dskPct(server)
  const quota = quotaPct(server)
  const used = server.traffic_used ?? server.traffic_used_total
  const expiry = expiryBrief(server)
  const region = [server.region_city, server.region_name || server.region_country].filter(Boolean).join(' · ')
  const routes = returnRoutesHidden(server) ? [] : returnRouteLines(server).lines.filter((line) => line.known)
  const meter = (label: string, value: number | undefined) => <div><span>{label}</span><b className="md-res-num">{percentText(value)}{value !== undefined && <small>%</small>}</b><Bar pct={value} /></div>
  return <article className={`md-server-card ${server.online ? '' : 'is-off'}`} onClick={(event) => openFromClick(event, index)}>
    <header className="md-server-card-head">
      <a href={serverHref(index)}>
        <i className={`md-dot is-${server.online ? 'ok' : 'bad'}`} aria-hidden="true" />
        <span className="md-cell-name">
          <b><Flag server={server} /><Twemoji>{serverName(server, index)}</Twemoji></b>
          <small>{[region, server.provider_name, server.online ? `已运行 ${uptimeShort(server.uptime)}` : '离线'].filter(Boolean).join(' · ')}</small>
        </span>
      </a>
      {expiry && <span className={`md-server-card-expiry ${expiry.tone ? `is-${expiry.tone}` : ''}`}>{expiry.text}</span>}
    </header>
    {routes.length > 0 && <div className="md-routes">{routes.map((line) => <span key={line.carrier} className={line.premium ? 'is-premium' : ''} title={line.title}>{line.routeType}{line.v6 && line.same ? ' 4·6' : ''}</span>)}</div>}
    <div className="md-server-card-meters">{meter('CPU', cpu)}{meter('内存', mem)}{meter('硬盘', disk)}</div>
    <div className="md-server-card-flow">
      <div><span>网速</span>{server.online ? <b>↑ {networkSpeed(server.upload_speed)}<br />↓ {networkSpeed(server.download_speed)}</b> : <b className="md-muted">—</b>}</div>
      <div>
        <span>流量</span>
        <b>{typeof used === 'number' ? bytes(Math.max(0, used), true, server.traffic_unit) : '—'}{server.traffic_limit ? <small> / {bytes(server.traffic_limit, false, server.traffic_unit)}</small> : null}</b>
        {quota !== undefined && <Bar pct={quota} />}
      </div>
    </div>
    <footer className="md-server-card-foot"><span>延迟</span><PingCell server={server} index={index} /></footer>
  </article>
})

export function ServerTable({ rows }: { rows: ReturnType<typeof selectServers> }) {
  return <table className="md-table md-table-servers">
    <thead><tr>
      <th scope="col">服务器</th><th scope="col">CPU</th><th scope="col">内存</th><th scope="col">硬盘</th><th scope="col">网速</th><th scope="col">流量</th><th scope="col">延迟 ms</th><th scope="col">到期</th>
    </tr></thead>
    <tbody>{rows.map(({ server, index }) => <ServerRow key={index} server={server} index={index} />)}</tbody>
  </table>
}

export default function MeridianServers({ data }: { data: ProbePayload }) {
  const servers = data.servers || []
  const family = usePingFamily()
  const regions = useMemo(() => cosmosRegions(servers), [servers])
  const [region, setRegion] = useState(takePendingRegion)
  const [status, setStatus] = useState<CosmosStatusFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSortState] = useState<CosmosSortKey>(() => {
    const saved = readPref(SORT_KEY, 'default') as CosmosSortKey
    return COSMOS_SORT_KEYS.includes(saved) ? saved : 'default'
  })
  const setSort = (value: CosmosSortKey) => { writePref(SORT_KEY, value); setSortState(value) }
  // 访客选过的视图；没选过是 undefined，这时按宽度定：手机宽度卡片，更宽表格
  const [chosen, setChosen] = useState<ServerView | undefined>(() => { const saved = readPref(VIEW_KEY, ''); return saved === 'cards' || saved === 'table' ? saved : undefined })
  const [narrow, setNarrow] = useState(isNarrow)
  useEffect(() => {
    const media = window.matchMedia?.(NARROW_QUERY)
    if (!media) return
    const onChange = () => setNarrow(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  const view: ServerView = chosen ?? (narrow ? 'cards' : 'table')
  const setView = (value: ServerView) => { writePref(VIEW_KEY, value); setChosen(value) }
  const search = useRef<HTMLInputElement>(null)
  const activeRegion = regions.some((item) => item.key === region) ? region : ''
  const rows = useMemo(() => selectServers(servers, { group: 'all', region: activeRegion, status, query, sort }), [servers, activeRegion, status, query, sort])
  const hasV6 = useMemo(() => servers.some((server) => server.ping?.some(isIpv6Ping)), [servers])
  const online = servers.filter((server) => server.online).length
  const filtered = !!activeRegion || status !== 'all' || !!query.trim()
  // 「/」聚焦搜索框
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      event.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return <main className="md-main md-page">
    <SectionHead no="01" title="服务器" aside={`${online}/${servers.length} 台在线${filtered ? ` · 显示 ${rows.length} 台` : ''}`} />
    <div className="md-toolbar">
      <label className="md-search">
        <Search size={13} aria-hidden="true" />
        <input ref={search} type="search" value={query} placeholder="搜索名称、地区、服务商…" aria-label="搜索服务器"
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur() } }} />
        {query && <button type="button" aria-label="清空搜索" onClick={() => { setQuery(''); search.current?.focus() }}><X size={12} /></button>}
      </label>
      <Segmented label="按状态筛选" value={status} onChange={setStatus}
        options={[{ key: 'all', label: `全部 ${servers.length}` }, { key: 'online', label: `在线 ${online}` }, { key: 'offline', label: `离线 ${servers.length - online}` }]} />
      {regions.length > 1 && <select className="md-select" aria-label="按地区筛选" value={activeRegion} onChange={(event) => setRegion(event.target.value)}>
        <option value="">全部地区</option>
        {regions.map((item) => <option key={item.key} value={item.key}>{item.label}（{item.total}）</option>)}
      </select>}
      <select className="md-select" aria-label="排序" value={sort} onChange={(event) => setSort(event.target.value as CosmosSortKey)}>
        {COSMOS_SORT_KEYS.map((key) => <option key={key} value={key}>{key === 'default' ? '默认排序' : `按${COSMOS_SORT_LABELS[key]}`}</option>)}
      </select>
      {hasV6 && <Segmented label="延迟目标的 IP 版本" value={family} onChange={setPingFamily}
        options={[{ key: 'v4', label: 'v4', title: '看 IPv4 目标的延迟' }, { key: 'v6', label: 'v6', title: '有 IPv6 目标的服务器改看 IPv6 延迟' }]} />}
      <span className="md-toolbar-end"><Segmented label="服务器列表的视图" value={view} onChange={setView}
        options={[{ key: 'table', label: '表格', title: '一台一行的表格' }, { key: 'cards', label: '卡片', title: '一台一张卡片' }]} /></span>
    </div>
    {rows.length === 0
      ? <div className="md-empty md-empty-box">
        <strong>{servers.length ? '没有符合条件的服务器' : '主控还没有下发任何服务器'}</strong>
        {filtered && <button type="button" className="md-btn" onClick={() => { setRegion(''); setStatus('all'); setQuery('') }}>清除筛选</button>}
      </div>
      : view === 'cards' ? <div className="md-server-grid">{rows.map(({ server, index }) => <ServerCard key={index} server={server} index={index} />)}</div>
      : <ServerTable rows={rows} />}
  </main>
}
