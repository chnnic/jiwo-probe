import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowUpRight, X } from 'lucide-react'
import type { ForwardChainData, ProbePayload } from '../types'
import { ForwardOverview } from '../deferred'
import {
  availabilityCells, availabilityPct, chainLiveSpeed, chainTraffic, formatAvailability, formatGb, formatJitter,
  forwardSummary, FORWARD_DOWN_LOSS, FORWARD_TRAFFIC_NOTE, FORWARD_WARN_LOSS, groupHealth, latencyTone, sortChains, trendCells,
  type ForwardStatus, type HopTone, type ProbedNames,
} from '../forward-model'
import { useNetworkSpeed } from '../use-network-speed'
import { Twemoji } from '../Twemoji'
import { Bar, Segmented } from '../meridian/meridian-ui'
import { Axis, Pair, type Pick } from './StarTideNetwork'
import { chainHops, chainTrendRow, latencyPct, lossPct } from './forward-cards'

type Filter = 'all' | 'ok' | 'issue'
const STATUS: Record<ForwardStatus, { tone: 'live' | 'warn' | 'bad'; label: string }> = {
  ok: { tone: 'live', label: '正常' }, warn: { tone: 'warn', label: '偏慢' }, down: { tone: 'bad', label: '异常' },
}
const ROLE = { entry: '入口', mid: '中转', exit: '出口' }
// 延迟的着色沿用服务器卡片网络区的写法（data-latency）
const LATENCY: Record<HopTone | 'end', string | undefined> = { good: undefined, ok: undefined, hi: 'warn', down: 'bad', idle: 'muted', end: 'muted' }
const latency = (value?: number) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? `${Math.round(value)} ms` : '—'
const loss = (value?: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${value.toFixed(1)}%` : '—'

/** 一条转发链一张卡片，分区和服务器卡片一致：卡头、三项带进度条的读数、四项数值、流量、路径、走势。 */
const ChainCard = memo(function ChainCard({ chain, status, reason, probed, onOpen }: {
  chain: ForwardChainData; status: ForwardStatus; reason: string; probed?: ProbedNames; onOpen: (name: string) => void
}) {
  const speed = useNetworkSpeed()
  const [pick, setPick] = useState<Pick>()
  const open = () => onOpen(chain.name)
  const { tone, label } = STATUS[status]
  const hops = chainHops(chain, probed)
  const trend = chainTrendRow(chain)
  const live = chainLiveSpeed(chain)
  const traffic = chainTraffic(chain)
  const availability = availabilityPct(chain)
  const jitter = formatJitter(chain.jitter_ms)
  const dayCells = availabilityCells(chain)
  const cells = dayCells ?? trendCells(chain).map(cell => ({ key: cell.ts, tone: cell.tone, label: cell.label }))
  const peak = traffic ? Math.max(...traffic.daily.map(day => day.gb), 0) : 0
  const today = traffic?.daily[traffic.daily.length - 1]
  let usable = 0, known = 0
  for (const group of chain.groups) {
    const health = groupHealth(group, probed)
    if (health) { usable += health.healthy; known += health.total - health.unprobed }
  }
  const path = chain.groups.map(group => group.name).join(' → ')
  const e2e = latencyTone(chain.end_to_end_ms)
  return <article className="st-card st-panel st-chain">
    <button type="button" className="st-card-head" onClick={open} aria-label={`${chain.name} 转发链详情`}>
      <i className="st-dot" data-tone={tone} />
      <div><b><Twemoji>{chain.name}</Twemoji></b><small title={path}><span>{path}</span></small></div>
      <span data-tone={tone}>{label}</span>
      <ArrowUpRight size={16} />
    </button>
    <div className="st-meters">
      <div title="端到端延迟"><span>延迟</span><b>{latency(chain.end_to_end_ms)}</b><Bar pct={latencyPct(chain.end_to_end_ms)} tone={e2e === 'hi' ? 'warn' : 'accent'} /></div>
      <div><span>丢包</span><b>{loss(chain.loss_pct)}</b>
        <Bar pct={lossPct(chain.loss_pct)} tone={chain.loss_pct >= FORWARD_DOWN_LOSS ? 'bad' : chain.loss_pct >= FORWARD_WARN_LOSS ? 'warn' : 'accent'} /></div>
      <div title="近 24 小时可用率"><span>可用</span><b>{availability === null ? '—' : formatAvailability(availability)}</b><Bar pct={availability ?? undefined} tone="accent" /></div>
    </div>
    <div className="st-card-metrics">
      <span title="入口在这条链上的实时下行">↓ 下行<b>{live ? speed(live.down) : '—'}</b></span>
      <span title="入口在这条链上的实时上行">↑ 上行<b>{live ? speed(live.up) : '—'}</b></span>
      <span title="端到端延迟的波动幅度">抖动<b>{jitter ?? '—'}</b></span>
      <span title="入口和中转里探测正常的台数，出口不参与">节点<b>{known ? `${usable}/${known}` : '—'}</b></span>
    </div>
    <div className="st-card-quota" title={`流量由${FORWARD_TRAFFIC_NOTE}`}>
      <span>7 天流量 <b>{traffic ? formatGb(traffic.total) : '—'}</b></span>
      {today && <small>今日 {formatGb(today.gb)}</small>}
      {traffic && <span className="st-chain-days" role="img" aria-label="近 7 天每日流量">
        {traffic.daily.map(day => <i key={day.date} title={`${day.date} · ${formatGb(day.gb)}`}
          style={{ transform: `scaleY(${peak > 0 ? Math.max(day.gb > 0 ? .08 : 0, day.gb / peak) : 0})` }} />)}
      </span>}
    </div>
    {reason && <p className="st-chain-reason" data-tone={tone}>{reason}</p>}
    <div className="st-net st-chain-path">
      <header className="st-net-header">
        <h3>转发路径 <span>· {chain.groups.length} 组</span></h3>
        {hops.some(hop => hop.routes) && <div className="st-net-key">选路段</div>}
      </header>
      <ol>
        {hops.map((hop, index) => <li key={index} className="st-net-line">
          <div className="st-net-row">
            <div className="st-net-name">
              <small className="st-chain-role" data-role={hop.role}>{ROLE[hop.role]}</small>
              <span className="st-net-target" title={hop.name}><b>{hop.name}</b></span>
              {hop.health && <span className="st-net-route"><b>{hop.health}</b></span>}
            </div>
            {hop.value && <span className="st-chain-ms" data-latency={LATENCY[hop.tone]}>{hop.value}</span>}
            {hop.routes && hop.policy && <span className="st-chain-policy">{hop.policy}</span>}
          </div>
          {hop.routes?.map(route => <div key={route.name} className="st-net-row st-chain-fork" data-selected={route.selected}>
            <div className="st-net-name">
              <span className="st-net-target" title={route.name}><b>{route.name}</b></span>
              <span className="st-net-route" title={route.via}><b>{route.via}</b><small>{route.selected ? '在用' : '备用'}</small></span>
            </div>
            <span className="st-chain-ms" data-latency={LATENCY[route.tone]}>{route.value}</span>
          </div>)}
        </li>)}
      </ol>
    </div>
    <div className="st-net st-chain-trend">
      <header className="st-net-header">
        <h3>端到端 <span>· {trend.row.length ? `近 ${trend.minutes} 分钟` : '暂无历史'}</span></h3>
        <div className="st-net-key" title="丢包率大于 0% 时，低于 1% 为黄色，1% 至不足 5% 为橙色，5% 及以上为红色">
          <Activity size={13} aria-hidden="true" />延迟
          <i aria-hidden="true" />丢包
        </div>
      </header>
      <section className="st-net-line" aria-label={`${chain.name} 端到端走势`}>
        <Pair row={trend.row} times={trend.times} index={0} label={chain.name} open={open} configured pick={pick} onPick={setPick} />
      </section>
      {trend.row.length > 0 && <Axis times={trend.times} bucketSec={trend.bucketSec} />}
      {cells.length > 0 && <div className="st-chain-cells" role="img" aria-label={dayCells ? '近 24 小时状态' : '近期状态'}>
        <small>{dayCells ? '24 小时状态' : '近期状态'}</small>
        <span>{cells.map(cell => <i key={cell.key} data-cell={cell.tone} title={cell.label} />)}</span>
      </div>}
    </div>
  </article>
})

/** 点卡头或走势图打开：这条链的完整详情（逐台拓扑、逐台延迟、趋势、7 天流量明细），内容是各主题共用的转发链视图。 */
function ChainDialog({ data, name, close }: { data: ProbePayload; name: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement as HTMLElement | null
    el.showModal()
    return () => {
      el.close()
      trigger?.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} className="st-all st-chain-dialog" aria-label={`${name} 转发链详情`}
    onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === ref.current) close() }}>
    <section>
      <header className="st-heading"><h2>转发链详情</h2>
        <button type="button" className="st-icon" onClick={close} aria-label="关闭详情"><X size={18} /></button>
      </header>
      <ForwardOverview data={data} alwaysOpen only={name} />
    </section>
  </dialog>
}

export default function StarTideForward({ data }: { data: ProbePayload }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [detail, setDetail] = useState('')
  const servers = data.servers
  // 快照里有服务器列表时，不在列表里又没有探测数据的转发成员算「未探测」（见 serverUnprobed）
  const probed = useMemo(() => {
    const names = new Set((servers || []).flatMap(server => server.name ? [server.name] : []))
    return names.size ? names : undefined
  }, [servers])
  const chains = sortChains(data.forward || [], probed)
  const summary = forwardSummary(data.forward || [], probed)
  const issues = summary.warn + summary.down
  const rows = filter === 'all' ? chains : chains.filter(item => (item.status === 'ok') === (filter === 'ok'))
  const opened = detail && chains.some(item => item.chain.name === detail) ? detail : ''
  return <div className="st-servers st-forward">
    <div className="st-view">
      <h1><span>转发链</span> <small>{summary.ok} / {summary.total} 正常</small></h1>
      <Segmented<Filter> label="按状态筛选" value={filter} onChange={setFilter} options={[
        { key: 'all', label: `全部 ${summary.total}` }, { key: 'ok', label: `正常 ${summary.ok}` }, { key: 'issue', label: `需关注 ${issues}` },
      ]} />
    </div>
    <main>
      {!rows.length ? <div className="md-empty md-empty-box">
        {chains.length ? <>没有{filter === 'ok' ? '正常' : '需关注'}的转发链<button type="button" className="md-btn" onClick={() => setFilter('all')}>查看全部</button></>
          : '暂无转发链数据，等待主控探测上报。'}
      </div> : <div className="st-cards">
        {rows.map(item => <ChainCard key={item.chain.name} chain={item.chain} status={item.status} reason={item.reasons.join('；')} probed={probed} onOpen={setDetail} />)}
      </div>}
    </main>
    {opened && <ChainDialog data={data} name={opened} close={() => setDetail('')} />}
  </div>
}
