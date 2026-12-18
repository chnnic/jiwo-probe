// 深空星海主题的网络质量页：节点 × 线路的延迟矩阵。
// 结构照 Obsidian Cosmos 的 NetworkQualityPage（来源说明见 NOTICE.md）：全网健康走势、分组与筛选、矩阵、展开行。
// 数据是主控快照里各台服务器的延迟目标（当前值 + 近 1 小时分桶），展开一行时才去取那一台的历史曲线。
import { memo, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowDown, ArrowUpRight, ChevronLeft, ChevronRight, Clock, Network, Search, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { ProbeHistoryDaysContext, useProbeRange } from '../use-probe-range'
import type { ProbeRange } from '../probe-ranges'
import { Twemoji } from '../Twemoji'
import { SlidingPillGroup } from './SlidingPillGroup'
import { useBarTipBelow, useChartPointer } from './useChartPointer'
import { LatencyPanel } from './CosmosLatency'
import { Flag, nodeHref, readPref, serverName, usePageReveal, writePref } from './cosmos-ui'
import {
  FLEET_STATE_LABELS, filterQualityNodes, fleetTrend, nodeHasIssue, nodeHealth, nodeJitter, qualityColumns, qualityNodes, qualityReading, qualitySlots, qualitySummary,
  readingTone, slotLabel, sortQualityNodes,
  type FleetBucket, type QualityColumn, type QualityGroupBy, type QualityNode, type QualityReading, type QualitySort,
} from './cosmos-quality'

const GROUP_KEY = 'jiwo-cosmos-nq-group'
// 10 ms 以下留一位小数，整数不带「.0」
const ms = (value: number) => `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)} ms`
const lossPct = (value: number) => `${value.toFixed(value >= 10 ? 0 : 1)}%`
const FLEET_CLASS = { 'no-data': '', ok: 'is-good', warn: 'is-warn', bad: 'is-bad' } as const
const HEALTH_CLASS = { missing: '', good: 'is-good', warn: 'is-warn', bad: 'is-bad' } as const

/** 全网健康走势：一格一个时段，悬停看那一段的情况，点一下把矩阵切到那一段 */
function FleetStrip({ trend, selected, onToggle }: { trend: FleetBucket[]; selected: number | null; onToggle: (slot: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const pointer = useChartPointer(trend.length, 'bucket', `${trend.length}`)
  const hovered = pointer.selected
  const below = useBarTipBelow(wrap, hovered !== null)
  const bucket = hovered !== null ? trend[hovered] : undefined
  return <div ref={wrap} className="aura-nq-fleet-bars-wrap">
    <div ref={pointer.ref} className="aura-nq-fleet-bars" data-chart-hover-guard="true" role="group" style={{ touchAction: 'pan-y pinch-zoom' }}
      aria-label="全网健康走势，点击任意时段回看那一段的延迟矩阵，可用左右方向键切换" aria-describedby={bucket ? 'cz-fleet-tip' : undefined}
      {...pointer.handlers}
      onKeyDown={(event) => {
        pointer.handlers.onKeyDown(event)
        if ((event.key === 'Enter' || event.key === ' ') && hovered !== null) { event.preventDefault(); onToggle(hovered) }
      }}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        if (rect.width <= 0 || !trend.length) return
        onToggle(Math.floor(Math.max(0, Math.min(0.9999, (event.clientX - rect.left) / rect.width)) * trend.length))
      }}>
      {trend.map((item, slot) => <span key={slot} className={`aura-nq-fleet-bar is-clickable ${FLEET_CLASS[item.state]} ${hovered === slot ? 'is-hovered' : ''} ${selected === slot ? 'is-selected' : ''}`} />)}
    </div>
    {bucket && hovered !== null && <div id="cz-fleet-tip" role="status" className={`cw-bar-tip ${below ? 'is-below' : ''}`} style={{ '--bucket-position': `${((hovered + 0.5) / trend.length) * 100}%` } as CSSProperties}>
      <span className="tone-muted aura-nq-fleet-tip-time">{slotLabel(hovered, trend.length)}</span>
      <span className={bucket.state === 'no-data' ? 'tone-muted' : undefined}>{FLEET_STATE_LABELS[bucket.state]}</span>
      {bucket.state !== 'no-data' && <>
        {bucket.baselineMs !== undefined && <span className="tone-gold">基线 {ms(bucket.baselineMs)}</span>}
        {bucket.lossCount > 0 && <span>丢包节点 {bucket.lossCount}</span>}
        {bucket.slowCount > 0 && <span>高延迟节点 {bucket.slowCount}</span>}
      </>}
    </div>}
  </div>
}

function ReadingCell({ reading, sub }: { reading: QualityReading | undefined; sub: 'always' | 'nonzero' }) {
  if (!reading) return <span>—</span>
  const loss = reading.loss
  const lossTone = loss === undefined || loss < 3 ? 'muted' : loss >= 10 ? 'bad' : 'warn'
  return <>
    <span>{reading.timeout ? '超时' : ms(reading.ms as number)}</span>
    {loss !== undefined && (sub === 'always' || loss > 0) && <span className={`aura-nq-loss-sub tone-${lossTone}`}>{sub === 'always' ? lossPct(loss) : `(${lossPct(loss)})`}</span>}
  </>
}

const MatrixRow = memo(function MatrixRow({ node, columns, slot, slots, open, order, onToggle }: {
  node: QualityNode; columns: QualityColumn[]; slot: number | null; slots: number; open: boolean; order: number; onToggle: (index: number) => void
}) {
  const { server, index } = node
  const overall = qualityReading(node.overall, slot, slots)
  const jitter = nodeJitter(node)
  const name = serverName(server, index)
  return <div className={`aura-nq-row ${open ? 'is-open' : ''}`} style={{ '--row-i': Math.min(order, 8) } as CSSProperties}
    onClick={() => { const selection = window.getSelection(); if (selection && selection.type === 'Range' && selection.toString()) return; onToggle(index) }}>
    <div className="aura-nq-cell aura-nq-sticky aura-nq-node">
      <button type="button" className="aura-nq-node-toggle" aria-expanded={open} title={name} onClick={(event) => { event.stopPropagation(); onToggle(index) }}>
        <ChevronRight size={13} className={`aura-nq-chev ${open ? 'is-open' : ''}`} />
        <span className={`aura-dot ${server.online ? '' : 'is-bad'}`} title={server.online ? undefined : '节点离线'} />
        <Flag server={server} size={13} />
        <span className="aura-nq-node-name"><Twemoji>{name}</Twemoji></span>
      </button>
    </div>
    <div className="aura-nq-cell aura-nq-trend-cell" aria-hidden="true">
      <span className="aura-nq-row-bars">
        {nodeHealth(node, slots).map((grade, position) => <span key={position} className={`aura-nq-row-bar ${HEALTH_CLASS[grade]} ${slot === position ? 'cz-nq-at' : ''}`} />)}
      </span>
    </div>
    <div className={`aura-nq-cell aura-nq-reading-cell tone-${readingTone(overall)}`}><ReadingCell reading={overall} sub="always" /></div>
    {columns.map((column) => {
      const reading = qualityReading(node.series.get(column.id), slot, slots)
      return <div key={column.id} className={`aura-nq-cell aura-nq-reading-cell tone-${readingTone(reading)}`}><ReadingCell reading={reading} sub="nonzero" /></div>
    })}
    <div className="aura-nq-cell aura-nq-jitter-cell tone-muted">{jitter === undefined ? '—' : ms(jitter)}</div>
  </div>
})

function SortHead({ label, active, dir, className = '', title, onClick }: { label: string; active: boolean; dir?: 'asc' | 'desc'; className?: string; title?: string; onClick: () => void }) {
  return <button type="button" className={`aura-nq-cell aura-nq-sort ${className} ${active ? 'is-sorted' : ''}`} title={title ?? label} aria-pressed={active} onClick={onClick}>
    <span className="aura-nq-col-lbl">{label}</span>
    <ArrowDown size={11} aria-hidden="true" className={`tone-gold cw-sort-arrow ${active && dir === 'asc' ? 'is-asc' : ''}`} />
  </button>
}

function QualityBoard({ servers, reveal }: { servers: ProbeServer[]; reveal: boolean }) {
  const revealClass = usePageReveal(reveal)
  const { range, setRange, options } = useProbeRange()
  const [groupBy, setGroupBy] = useState<QualityGroupBy>(() => readPref(GROUP_KEY, 'isp') === 'target' ? 'target' : 'isp')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<QualitySort>()
  const [picked, setPicked] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const search = useRef<HTMLInputElement>(null)

  const nodes = useMemo(() => qualityNodes(servers, groupBy), [servers, groupBy])
  const columns = useMemo(() => qualityColumns(servers, groupBy), [servers, groupBy])
  // 列只跟「有哪些探测点」有关，数值变了不该换一份新的：行组件靠它判断要不要重画
  const columnKey = columns.map((column) => column.id).join('|')
  const stableColumns = useMemo(() => columns, [columnKey])
  const slots = useMemo(() => qualitySlots(nodes), [nodes])
  const slot = picked !== null && picked < slots ? picked : null
  const trend = useMemo(() => fleetTrend(nodes, slots), [nodes, slots])
  const summary = useMemo(() => qualitySummary(servers, nodes, slot, slots), [servers, nodes, slot, slots])
  const issueNodes = useMemo(() => nodes.filter((node) => nodeHasIssue(node, slot, slots)).length, [nodes, slot, slots])
  const rows = useMemo(() => sortQualityNodes(filterQualityNodes(nodes, query, issuesOnly, slot, slots), sort, slot, slots), [nodes, query, issuesOnly, sort, slot, slots])

  const chooseGroup = (value: QualityGroupBy) => {
    if (value === groupBy) return
    writePref(GROUP_KEY, value)
    setGroupBy(value)
    setSort((current) => current?.by === 'column' ? undefined : current)
  }
  // 点表头：升序 → 降序 → 不排序
  const cycle = (target: { by: 'overall' | 'jitter' } | { by: 'column'; id: string }) => setSort((current) => {
    const same = current?.by === target.by && (target.by !== 'column' || (current.by === 'column' && current.id === target.id))
    return !same ? { ...target, dir: 'asc' } : current?.dir === 'asc' ? { ...target, dir: 'desc' } : undefined
  })
  const toggleRow = useRef((index: number) => setOpen((current) => current === index ? null : index)).current
  const matrixStyle = useMemo(() => {
    const targets = groupBy === 'target' ? stableColumns.length : 0
    const groups = stableColumns.length - targets
    return {
      minWidth: `calc(var(--nq-node-width) + var(--nq-trend-width, 118px) + var(--nq-avg-col, 124px) + ${groups} * var(--nq-isp-col, 126px) + ${targets} * var(--nq-target-col, 138px) + var(--nq-jitter-col, 88px))`,
      '--nq-columns': ['minmax(var(--nq-node-width), 1.45fr)', 'var(--nq-trend-width, 118px)', 'minmax(var(--nq-avg-col, 124px), 0.9fr)',
        ...stableColumns.map(() => groupBy === 'target' ? 'minmax(var(--nq-target-col, 138px), 1fr)' : 'minmax(var(--nq-isp-col, 126px), 1fr)'), 'var(--nq-jitter-col, 88px)'].join(' '),
    } as CSSProperties
  }, [stableColumns, groupBy])
  const unmonitored = summary.total - summary.monitored

  return <main className={`aura-main cz-quality-page ${revealClass}`}>
    <div className="aura-beam-shell">
      <section className="aura-page-head">
        <div className="aura-page-head-row">
          <div>
            <div className="aura-page-eyebrow">NETWORK TELEMETRY · LATENCY MATRIX</div>
            <h1 className="aura-page-title"><Network size={20} className="tone-gold" /><span>网络质量延迟矩阵</span></h1>
          </div>
          <span className="cz-nq-window tone-muted">近 1 小时 · 每格 5 分钟</span>
        </div>
        {slots > 0 && <div className="aura-nq-fleet">
          <div className="aura-nq-fleet-meta">
            <span>全网 {slots} 段健康走势</span>
            <span className="tone-muted">
              在线 {summary.online}/{summary.total} · 适用线路 {summary.lineCount}{summary.issueLineCount > 0 && <> · 异常 <span className="tone-warn">{summary.issueLineCount}</span></>}
              {unmonitored > 0 && <> · {unmonitored} 台没有延迟监控</>}
            </span>
          </div>
          <FleetStrip trend={trend} selected={slot} onToggle={(value) => setPicked((current) => current === value ? null : value)} />
          <div className="aura-nq-fleet-axis">
            <span>{slots * 5} 分钟前</span>
            <span className="aura-nq-fleet-hint"><span>点击任意时段回看快照</span><span className="aura-nq-fleet-now"> · 最新</span></span>
          </div>
          {slot !== null && <div className="aura-nq-slot-bar" role="status">
            <span className="aura-nq-slot-info">
              <Clock size={12} className="tone-gold" /><strong>历史时段回看</strong>
              <span key={slot} className="cw-val-flip">{slotLabel(slot, slots)}</span>
              <span className="tone-muted">({slot + 1}/{slots})</span>
            </span>
            <span className="aura-nq-slot-actions">
              <button type="button" className="aura-nq-slot-btn" disabled={slot <= 0} aria-label="上一时段" onClick={() => setPicked(slot - 1)}><ChevronLeft size={12} /></button>
              <button type="button" className="aura-nq-slot-btn" disabled={slot >= slots - 1} aria-label="下一时段" onClick={() => setPicked(slot + 1)}><ChevronRight size={12} /></button>
              <button type="button" className="aura-nq-slot-exit" onClick={() => setPicked(null)}>回到最新</button>
            </span>
          </div>}
        </div>}
      </section>
    </div>

    {nodes.length > 0 && <div className="aura-toolbar">
      <div className="aura-toolbar-left aura-nq-toolbar-left">
        <SlidingPillGroup activeKey={groupBy} className="aura-pills aura-nq-group-pills" role="radiogroup" ariaLabel="矩阵的列">
          <button type="button" role="radio" aria-checked={groupBy === 'isp'} className={`aura-pill-btn ${groupBy === 'isp' ? 'is-active' : ''}`} onClick={() => chooseGroup('isp')}>按运营商合并</button>
          <button type="button" role="radio" aria-checked={groupBy === 'target'} className={`aura-pill-btn ${groupBy === 'target' ? 'is-active' : ''}`} onClick={() => chooseGroup('target')}>按全部探测点展开</button>
        </SlidingPillGroup>
        <div className="aura-pills aura-nq-filter-pills">
          <button type="button" className={`aura-pill-btn ${issuesOnly ? 'is-active' : ''}`} aria-pressed={issuesOnly} onClick={() => setIssuesOnly((value) => !value)}>仅看异常节点{issueNodes > 0 ? ` ${issueNodes}` : ''}</button>
        </div>
      </div>
      <div className="aura-search-wrap">
        <Search size={13} className="aura-search-icon" aria-hidden="true" />
        <input ref={search} className="aura-search-input" type="search" value={query} placeholder="搜索节点或线路…" aria-label="搜索节点或线路"
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery('') } }} />
        {query && <button type="button" className="aura-search-clear" aria-label="清除搜索" onClick={() => { setQuery(''); search.current?.focus({ preventScroll: true }) }}><X size={12} /></button>}
      </div>
    </div>}

    {nodes.length > 0 && <div className="aura-nq-legend-bar" aria-label="延迟与丢包色阶图例">
      <span className="aura-nq-legend-item"><span className="aura-nq-legend-dot is-good" />良好 / 正常</span>
      <span className="aura-nq-legend-item"><span className="aura-nq-legend-dot is-warn" />延迟 ≥ 200 ms 或丢包 ≥ 3%</span>
      <span className="aura-nq-legend-item"><span className="aura-nq-legend-dot is-bad" />超时、延迟 ≥ 400 ms 或丢包 ≥ 10%</span>
    </div>}

    {!nodes.length ? <div className="aura-empty">还没有服务器配置延迟监控</div>
      : !rows.length ? <div className="aura-empty">当前筛选条件下暂无网络质量数据</div>
      : <div className="aura-nq-scroll">
        <div className="aura-nq-matrix" style={matrixStyle}>
          <div className="aura-nq-head">
            <div className="aura-nq-cell aura-nq-sticky">节点 {rows.length}</div>
            <SortHead label={sort?.by === 'lastIssue' ? '最近异常' : '质量走势'} className="aura-nq-trend-head" title="按最近一次异常的时间排序" active={sort?.by === 'lastIssue'} dir="desc"
              onClick={() => setSort((current) => current?.by === 'lastIssue' ? undefined : { by: 'lastIssue', dir: 'desc' })} />
            <SortHead label="综合延迟" active={sort?.by === 'overall'} dir={sort?.dir} onClick={() => cycle({ by: 'overall' })} />
            {stableColumns.map((column) => {
              const active = sort?.by === 'column' && sort.id === column.id
              return <SortHead key={column.id} label={column.name} className="aura-nq-col-head" active={active} dir={sort?.dir} onClick={() => cycle({ by: 'column', id: column.id })} />
            })}
            <SortHead label="抖动" className="aura-nq-jitter-head" title="综合线路近 1 小时相邻两格延迟差的平均" active={sort?.by === 'jitter'} dir={sort?.dir} onClick={() => cycle({ by: 'jitter' })} />
          </div>
          {rows.map((node, order) => <div key={node.index} className="aura-nq-group">
            <MatrixRow node={node} columns={stableColumns} slot={slot} slots={slots} open={open === node.index} order={order} onToggle={toggleRow} />
            {open === node.index && <div className="aura-nq-row-detail"><div className="aura-nq-expand cz-nq-expand">
              <LatencyPanel server={node.server} index={node.index} range={range} setRange={setRange as (range: ProbeRange) => void} options={options} className="cz-nq-detail"
                extra={<a className="aura-mini-chip cz-nq-open" href={nodeHref(node.index)} title="打开这台节点的详情页">节点详情<ArrowUpRight size={11} aria-hidden="true" /></a>} />
            </div></div>}
          </div>)}
        </div>
      </div>}
  </main>
}

export default function CosmosQuality({ data, reveal }: { data: ProbePayload; reveal: boolean }) {
  return <ProbeHistoryDaysContext.Provider value={data.history_days}><QualityBoard servers={data.servers || []} reveal={reveal} /></ProbeHistoryDaysContext.Provider>
}
