// 子午线主题的网络质量页：服务器 × 线路的延迟矩阵。数据整理和深空星海的网络质量页共用（cosmos-quality.ts），
// 这里只管用这套主题的样子画出来：全网走势、分组与筛选、表格、展开行里的历史曲线。
import { Fragment, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUpRight, ChevronRight, Search, X } from 'lucide-react'
import type { ProbePayload } from '../types'
import { useProbeRange } from '../use-probe-range'
import { Twemoji } from '../Twemoji'
import {
  FLEET_STATE_LABELS, filterQualityNodes, fleetTrend, nodeHasIssue, nodeHealth, nodeJitter, qualityColumns, qualityNodes, qualityReading, qualitySlots, qualitySummary,
  readingTone, slotLabel, sortQualityNodes,
  type QualityGroupBy, type QualityNode, type QualityReading, type QualitySort,
} from '../cosmos/cosmos-quality'
import { MeridianLatency, RangePills } from './MeridianLatency'
import { Flag, SectionHead, Segmented, readPref, serverHref, serverName, writePref } from './meridian-ui'

const GROUP_KEY = 'jiwo-meridian-nq-group'
// 10 ms 以下留一位小数，整数不带「.0」
const ms = (value: number) => `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)} ms`
const lossPct = (value: number) => `${value.toFixed(value >= 10 ? 0 : 1)}%`
const STATE_CLASS = { 'no-data': 'is-none', ok: 'is-ok', warn: 'is-warn', bad: 'is-bad' } as const
const GRADE_CLASS = { missing: 'is-none', good: 'is-ok', warn: 'is-warn', bad: 'is-bad' } as const

function Reading({ reading, always }: { reading: QualityReading | undefined; always?: boolean }) {
  if (!reading) return <span className="md-muted">—</span>
  const loss = reading.loss
  return <>
    <span>{reading.timeout ? '超时' : ms(reading.ms as number)}</span>
    {loss !== undefined && (always || loss > 0) && <small className={loss >= 10 ? 'is-bad' : loss >= 3 ? 'is-warn' : ''}>{lossPct(loss)}</small>}
  </>
}

function Detail({ node }: { node: QualityNode }) {
  const { range, setRange, options } = useProbeRange()
  return <div className="md-nq-detail">
    <div className="md-nq-detail-bar">
      <RangePills range={range} setRange={setRange} options={options} />
      <a className="md-more" href={serverHref(node.index)}>服务器详情<ArrowUpRight size={12} /></a>
    </div>
    <MeridianLatency server={node.server} index={node.index} range={range} />
  </div>
}

export default function MeridianQuality({ data, groupKey = GROUP_KEY }: { data: ProbePayload; groupKey?: string }) {
  const servers = data.servers || []
  const [groupBy, setGroupBy] = useState<QualityGroupBy>(() => readPref(groupKey, 'isp') === 'target' ? 'target' : 'isp')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<QualitySort>()
  const [picked, setPicked] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const search = useRef<HTMLInputElement>(null)

  const nodes = useMemo(() => qualityNodes(servers, groupBy), [servers, groupBy])
  const columns = useMemo(() => qualityColumns(servers, groupBy), [servers, groupBy])
  const slots = useMemo(() => qualitySlots(nodes), [nodes])
  const slot = picked !== null && picked < slots ? picked : null
  const trend = useMemo(() => fleetTrend(nodes, slots), [nodes, slots])
  const summary = useMemo(() => qualitySummary(servers, nodes, slot, slots), [servers, nodes, slot, slots])
  const issueNodes = useMemo(() => nodes.filter((node) => nodeHasIssue(node, slot, slots)).length, [nodes, slot, slots])
  const rows = useMemo(() => sortQualityNodes(filterQualityNodes(nodes, query, issuesOnly, slot, slots), sort, slot, slots), [nodes, query, issuesOnly, sort, slot, slots])
  const chooseGroup = (value: QualityGroupBy) => {
    if (value === groupBy) return
    writePref(groupKey, value)
    setGroupBy(value)
    setSort((current) => current?.by === 'column' ? undefined : current)
  }
  // 点表头：升序 → 降序 → 不排序
  const cycle = (target: { by: 'overall' | 'jitter' } | { by: 'column'; id: string }) => setSort((current) => {
    const same = current?.by === target.by && (target.by !== 'column' || (current.by === 'column' && current.id === target.id))
    return !same ? { ...target, dir: 'asc' } : current?.dir === 'asc' ? { ...target, dir: 'desc' } : undefined
  })
  const head = (label: string, active: boolean, onClick: () => void, title?: string) => <th scope="col" aria-sort={active ? sort?.dir === 'desc' ? 'descending' : 'ascending' : undefined}>
    <button type="button" className={active ? 'is-sorted' : ''} title={title ?? `按${label}排序`} onClick={onClick}>{label}<ArrowDown size={11} aria-hidden="true" className={active && sort?.dir === 'asc' ? 'is-asc' : ''} /></button>
  </th>
  const unmonitored = summary.total - summary.monitored

  return <main className="md-main md-page md-quality-page">
    <SectionHead no="01" title="网络质量" aside="近 1 小时 · 每格 5 分钟" />
    {slots > 0 && <section className="md-block md-nq-fleet">
      <p className="md-status-note">
        在线 {summary.online}/{summary.total} 台 · 线路 {summary.lineCount} 条{summary.issueLineCount > 0 && <> · 其中 <b className="is-warn">{summary.issueLineCount}</b> 条偏高或异常</>}
        {unmonitored > 0 && <> · {unmonitored} 台没有延迟监控</>}
      </p>
      <div className="md-ribbon md-ribbon-pick" role="group" aria-label="全网健康走势，点一格回看那一段的延迟">
        {trend.map((item, position) => <button key={position} type="button" className={`${STATE_CLASS[item.state]} ${slot === position ? 'is-picked' : ''}`} aria-pressed={slot === position}
          title={`${slotLabel(position, trend.length)}：${FLEET_STATE_LABELS[item.state]}${item.baselineMs !== undefined ? `，基线 ${ms(item.baselineMs)}` : ''}${item.lossCount ? `，丢包 ${item.lossCount} 台` : ''}${item.slowCount ? `，高延迟 ${item.slowCount} 台` : ''}`}
          onClick={() => setPicked((current) => current === position ? null : position)} />)}
      </div>
      <div className="md-ribbon-axis">
        <span>{slots * 5} 分钟前</span>
        {slot === null ? <span>点任意一格回看那一段</span> : <span className="md-nq-slot">正在回看：{slotLabel(slot, slots)} <button type="button" className="md-btn" onClick={() => setPicked(null)}>回到最新</button></span>}
        <span>现在</span>
      </div>
    </section>}

    {nodes.length > 0 && <div className="md-toolbar">
      <Segmented label="矩阵的列" value={groupBy} onChange={chooseGroup} options={[{ key: 'isp', label: '按运营商合并' }, { key: 'target', label: '按探测点展开' }]} />
      <button type="button" className={`md-btn ${issuesOnly ? 'is-active' : ''}`} aria-pressed={issuesOnly} onClick={() => setIssuesOnly((value) => !value)}>只看异常{issueNodes > 0 ? ` ${issueNodes}` : ''}</button>
      <label className="md-search">
        <Search size={13} aria-hidden="true" />
        <input ref={search} type="search" value={query} placeholder="搜索服务器或线路…" aria-label="搜索服务器或线路"
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery('') } }} />
        {query && <button type="button" aria-label="清空搜索" onClick={() => { setQuery(''); search.current?.focus({ preventScroll: true }) }}><X size={12} /></button>}
      </label>
      <span className="md-nq-legend"><i className="is-ok" />正常<i className="is-warn" />≥ 200 ms 或丢包 ≥ 3%<i className="is-bad" />超时、≥ 400 ms 或丢包 ≥ 10%</span>
    </div>}

    {!nodes.length ? <div className="md-empty md-empty-box">还没有服务器配置延迟监控</div>
      : !rows.length ? <div className="md-empty md-empty-box">当前筛选条件下没有数据</div>
      : <div className="md-nq-scroll">
        <table className="md-table md-nq">
          <thead><tr>
            <th scope="col">服务器 {rows.length}</th>
            {head(sort?.by === 'lastIssue' ? '最近异常' : '走势', sort?.by === 'lastIssue', () => setSort((current) => current?.by === 'lastIssue' ? undefined : { by: 'lastIssue', dir: 'desc' }), '按最近一次异常的时间排序')}
            {head('综合', sort?.by === 'overall', () => cycle({ by: 'overall' }))}
            {columns.map((column) => <Fragment key={column.id}>{head(column.name, sort?.by === 'column' && sort.id === column.id, () => cycle({ by: 'column', id: column.id }))}</Fragment>)}
            {head('抖动', sort?.by === 'jitter', () => cycle({ by: 'jitter' }), '综合线路近 1 小时相邻两格延迟差的平均')}
          </tr></thead>
          <tbody>
            {rows.map((node) => {
              const name = serverName(node.server, node.index)
              const overall = qualityReading(node.overall, slot, slots)
              const jitter = nodeJitter(node)
              const expanded = open === node.index
              return <Fragment key={node.index}>
                <tr className={`${node.server.online ? '' : 'is-off'} ${expanded ? 'is-open' : ''}`} onClick={() => setOpen((current) => current === node.index ? null : node.index)}>
                  <th scope="row"><button type="button" aria-expanded={expanded} title={name}>
                    <ChevronRight size={13} className={expanded ? 'is-open' : ''} aria-hidden="true" />
                    <i className={`md-dot is-${node.server.online ? 'ok' : 'bad'}`} aria-hidden="true" />
                    <span className="md-cell-name"><b><Flag server={node.server} /><Twemoji>{name}</Twemoji></b></span>
                  </button></th>
                  <td><span className="md-nq-bars" aria-hidden="true">{nodeHealth(node, slots).map((grade, position) => <i key={position} className={`${GRADE_CLASS[grade]} ${slot === position ? 'is-picked' : ''}`} />)}</span></td>
                  <td className={`md-num md-nq-read is-${readingTone(overall)}`}><Reading reading={overall} always /></td>
                  {columns.map((column) => {
                    const reading = qualityReading(node.series.get(column.id), slot, slots)
                    return <td key={column.id} className={`md-num md-nq-read is-${readingTone(reading)}`}><Reading reading={reading} /></td>
                  })}
                  <td className="md-num md-muted">{jitter === undefined ? '—' : ms(jitter)}</td>
                </tr>
                {expanded && <tr className="md-nq-expand"><td colSpan={columns.length + 4}><Detail node={node} /></td></tr>}
              </Fragment>
            })}
          </tbody>
        </table>
      </div>}
  </main>
}
