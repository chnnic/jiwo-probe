import { lazy, memo, Suspense, useMemo, useState } from 'react'
import { ArrowUpRight, Search, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { RemainingRoutes, StarTideNetwork } from './StarTideNetwork'
import { LazyCard } from '../LazyCard'
import { ForwardOverview } from '../deferred'
import { bytes } from '../server-format'
import { billableTraffic, trafficResetText } from '../traffic-display'
import { returnRouteLines, returnRoutesHidden } from '../return-routes'
import { connectionCount } from '../unlocks'
import { useNetworkSpeed } from '../use-network-speed'
import { Twemoji } from '../Twemoji'
import { usePingFamily, setPingFamily } from '../ping-family'
import { isIpv6Ping } from '../ping-groups'
import {
  COSMOS_SORT_KEYS, COSMOS_SORT_LABELS, cosmosRegions, expiryBrief, groupTabs, quotaPct, selectServers, uptimeShort,
  type CosmosGroupKey, type CosmosSortKey, type CosmosStatusFilter,
} from '../cosmos/cosmos-model'
import { Bar, Flag, Segmented, readPref, serverHref, serverName, writePref } from '../meridian/meridian-ui'
import { ServerTable } from '../meridian/MeridianServers'
import { resourceValues } from './startide-model'

const Matrix = lazy(() => import('../meridian/MeridianQuality'))
type View = 'cards' | 'table' | 'matrix'
const VIEW = 'jiwo-startide-view'
const SORT = 'jiwo-startide-sort'

const Card = memo(function Card({ server, index }: { server: ProbeServer; index: number }) {
  const speed = useNetworkSpeed()
  const name = serverName(server, index)
  const expiry = expiryBrief(server)
  const used = billableTraffic(server)
  const quota = quotaPct({ traffic_used: used, traffic_limit: server.traffic_limit })
  const reset = trafficResetText(server)
  const routes = returnRoutesHidden(server) ? [] : returnRouteLines(server).lines
  const location = [server.region_city || server.region_name, server.provider_name].filter(Boolean).join(' · ')
  const uptime = server.online ? uptimeShort(server.uptime) : '离线'
  const info = [location, uptime].filter(Boolean).join(' · ')
  return <article className="st-card st-panel">
    <a className="st-card-head" href={serverHref(index)}>
      <i className="st-dot" data-tone={server.online ? 'live' : 'bad'} />
      <div><b><Flag server={server} /><Twemoji>{name}</Twemoji></b><small title={info}>
        {location && <span>{location}</span>}{location && uptime && ' · '}{uptime}
      </small></div>
      {expiry && <span data-tone={expiry.tone} title={server.expires_at}>{expiry.text}</span>}
      <ArrowUpRight size={16} />
    </a>
    <div className="st-meters">
      {resourceValues(server).map(([label, value]) => {
        const n = server.online ? value : undefined
        return <div key={label}><span>{label}</span><b>{n === undefined ? '—' : Math.round(n) + '%'}</b><Bar pct={n} /></div>
      })}
    </div>
    <div className="st-card-metrics">
      <span>↓ 下行<b>{server.online && server.download_speed !== undefined ? speed(server.download_speed) : '—'}</b></span>
      <span>↑ 上行<b>{server.online && server.upload_speed !== undefined ? speed(server.upload_speed) : '—'}</b></span>
      <span>TCP<b>{server.online ? connectionCount(server.tcp_connections) : '—'}</b></span>
      <span>UDP<b>{server.online ? connectionCount(server.udp_connections) : '—'}</b></span>
    </div>
    <div className="st-card-quota">
      <span>流量 <b>{used === undefined ? '—' : bytes(used, true, server.traffic_unit)}</b>
        {server.traffic_limit ? ' / ' + bytes(server.traffic_limit, false, server.traffic_unit) : ''}</span>
      {reset && <small title={reset}>{reset.split(' · ')[0]} 重置</small>}
      {quota !== undefined && <Bar pct={quota} />}
    </div>
    {server.online && !!server.ping?.length
      ? <StarTideNetwork serverIndex={index} serverName={server.name} ping={server.ping} routes={routes} />
      : <>
        <div className="st-wait">{server.online ? '未配置延迟监控' : '已离线，实时探测不可用'}</div>
        <RemainingRoutes lines={routes} />
      </>}
  </article>
})

export default function StarTideServers({ data, initialRegion, offline, matrix }: { data: ProbePayload; initialRegion: string; offline: boolean; matrix: boolean }) {
  const servers = data.servers ?? []
  const groups = useMemo(() => groupTabs(servers), [servers])
  const regions = useMemo(() => cosmosRegions(servers), [servers])
  const family = usePingFamily()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<CosmosStatusFilter>(offline ? 'offline' : 'all')
  const [region, setRegion] = useState(initialRegion)
  const [group, setGroup] = useState<CosmosGroupKey>('all')
  const [choice, setChoice] = useState<View>(() => {
    const saved = readPref(VIEW, 'cards')
    if (matrix) return 'matrix'
    if ((initialRegion || offline) && saved === 'matrix') return 'cards'
    return saved === 'matrix' || saved === 'table' ? saved : 'cards'
  })
  const [sort, setSort] = useState<CosmosSortKey>(() => {
    const saved = readPref(SORT, 'default') as CosmosSortKey
    return COSMOS_SORT_KEYS.includes(saved) ? saved : 'default'
  })
  const online = servers.filter(s => s.online).length
  const monitoring = servers.some(s => !!s.ping?.length)
  const view = choice === 'matrix' && !monitoring ? 'cards' : choice
  const activeRegion = regions.some(r => r.key === region) ? region : ''
  const activeGroup = groups.some(g => g.key === group) ? group : 'all'
  const rows = useMemo(() => selectServers(servers, { query, status, region: activeRegion, group: activeGroup, sort }),
    [servers, query, status, activeRegion, activeGroup, sort])
  const forward = data.show_forward !== false && (data.show_forward || !!data.forward?.length)
  return <div className="st-servers">
    {forward && <ForwardOverview data={data} remember={false} />}
    <div className="st-view">
      <h1><span>服务器</span> <small>{online} / {servers.length} 在线</small></h1>
      <Segmented<View> label="服务器视图" value={view} onChange={v => { setChoice(v); writePref(VIEW, v) }}
        options={[{ key: 'cards', label: '卡片' }, { key: 'table', label: '列表' },
          ...(monitoring ? [{ key: 'matrix' as const, label: '延迟矩阵' }] : [])]} />
    </div>
    {view === 'matrix'
      ? <Suspense fallback={<main className="st-wait">正在加载延迟矩阵…</main>}><Matrix data={data} groupKey="jiwo-startide-nq-group" /></Suspense>
      : <main>
        <div className="md-toolbar">
          <label className="md-search"><Search size={15} />
            <input type="search" value={query} placeholder="搜索名称、地区、服务商…" aria-label="搜索服务器"
              onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setQuery('') }} />
            {query && <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={14} /></button>}
          </label>
          <Segmented label="按状态筛选" value={status} onChange={setStatus} options={[
            { key: 'all', label: '全部' }, { key: 'online', label: `在线 ${online}` }, { key: 'offline', label: `离线 ${servers.length - online}` },
          ]} />
          {(regions.length > 1 || groups.length > 1) && <select className="md-select" aria-label="分组与地区" value={activeRegion || (activeGroup === 'all' ? 'all' : 'group-' + activeGroup)}
            onChange={event => {
              const value = event.target.value
              const byGroup = value.startsWith('group-')
              setRegion(byGroup || value === 'all' ? '' : value)
              setGroup(byGroup ? value.slice(6) as CosmosGroupKey : 'all')
            }}>
            <option value="all">全部地区</option>
            {groups.length > 1 && <optgroup label="按大洲分组">
              {groups.slice(1).map(g => <option value={'group-' + g.key} key={g.key}>{g.label}（{g.count}）</option>)}
            </optgroup>}
            <optgroup label="按地区">{regions.map(r => <option key={r.key} value={r.key}>{r.label}（{r.total}）</option>)}</optgroup>
          </select>}
          <select className="md-select" aria-label="排序" value={sort} onChange={event => {
            setSort(event.target.value as CosmosSortKey); writePref(SORT, event.target.value)
          }}>
            {COSMOS_SORT_KEYS.map(key => <option value={key} key={key}>{COSMOS_SORT_LABELS[key]}</option>)}
          </select>
          {view === 'table' && servers.some(s => s.ping?.some(isIpv6Ping)) &&
            <Segmented label="IP 版本" value={family} onChange={setPingFamily} options={[{ key: 'v4', label: 'v4' }, { key: 'v6', label: 'v6' }]} />}
          <span className="md-toolbar-end">共 {rows.length} 台</span>
        </div>
        {!rows.length ? <div className="md-empty md-empty-box">
          {servers.length ? <>没有匹配的服务器<button type="button" className="md-btn"
            onClick={() => { setQuery(''); setGroup('all'); setRegion(''); setStatus('all') }}>清除筛选</button></> : '暂无服务器'}
        </div> : view === 'table' ? <ServerTable rows={rows} /> : <div className="st-cards">
          {rows.map(({ server, index }) => <LazyCard key={index} className="st-panel st-card" name={serverName(server, index)} estimatedHeight={525}>
            <Card server={server} index={index} />
          </LazyCard>)}
        </div>}
      </main>}
  </div>
}
