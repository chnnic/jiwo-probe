// Pane 主题自己的转发链面板：每条链一块玻璃，状态条和趋势都是点阵；展开后看各跳拓扑、近 1 小时趋势和 7 天流量。
// 判定口径全部来自 forward-model.ts（状态、未探测、可信趋势、选路段），这里只管怎么画。
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, Waypoints } from 'lucide-react'
import type { ForwardChainData, ProbePayload } from '../types'
import {
  FORWARD_TRAFFIC_NOTE, FORWARD_UNPROBED_NOTE, FORWARD_WALLED_NOTE, availabilityCells, availabilityPct, chainLiveSpeed, chainTraffic, completeTrend,
  formatAvailability, formatGb, formatJitter, forwardSummary, groupHealth, hasUnprobedHop, hopTone, mayHaveRouteSelection, routeFork, serverUnprobed,
  sortChains, trendCells, type CellTone, type ForwardStatus, type ProbedNames,
} from '../forward-model'
import { useNetworkSpeed } from '../use-network-speed'
import { niceMax } from './pane-model'
import { PaneSchemeContext, PaneSlats } from './PaneSlats'
import { Speed, readPref, writePref } from './pane-ui'

const STATUS_LABEL: Record<ForwardStatus, string> = { ok: '正常', warn: '降级', down: '中断' }
const STATUS_TONE: Record<ForwardStatus, 'online' | 'high' | 'offline'> = { ok: 'online', warn: 'high', down: 'offline' }
const ROLE_LABEL = { entry: '入口', mid: '中转', exit: '出口' } as const
// 状态条：正常蓝、降级橙、中断红、无数据是底格的淡灰
const CELL_VAR: Record<CellTone, string> = { ok: '--pn-cell-ok', warn: '--pn-cell-warn', down: '--pn-danger', idle: '--pn-slat-ground' }

/** 一排状态格（近 24 小时或近 1 小时），每格一个时间段；画在画布上，指针经过时显示那一格的说明 */
function PaneCells({ cells, label }: { cells: { tone: CellTone; label: string }[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const dark = useContext(PaneSchemeContext)
  const [size, setSize] = useState(0)
  const [hover, setHover] = useState<{ left: number; text: string } | null>(null)
  useEffect(() => {
    const element = canvas.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setSize((value) => value + 1))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !cells.length) return
    const rect = element.getBoundingClientRect(), ratio = window.devicePixelRatio || 1
    const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio)
    if (width < cells.length || height < 2) return
    if (element.width !== width) element.width = width
    if (element.height !== height) element.height = height
    context.clearRect(0, 0, width, height)
    const style = getComputedStyle(element)
    const gap = Math.max(1, Math.round(ratio))
    for (let index = 0; index < cells.length; index++) {
      // 每格的左右边界各自取整，整排刚好铺满，不留参差的缝
      const start = Math.round(index * width / cells.length), end = Math.round((index + 1) * width / cells.length)
      context.fillStyle = style.getPropertyValue(CELL_VAR[cells[index].tone]).trim() || '#888'
      context.fillRect(start, 0, Math.max(1, end - start - gap), height)
    }
  }, [cells, dark, size])
  return <div className="pn-cells" onPointerLeave={() => setHover(null)} onPointerMove={(event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const index = Math.floor((event.clientX - rect.left) / rect.width * cells.length)
    setHover(cells[index] ? { left: Math.max(0, Math.min(rect.width, event.clientX - rect.left)), text: cells[index].label } : null)
  }}>
    <canvas ref={canvas} role="img" aria-label={label} />
    {hover && <span className="pn-slats-readout" style={{ left: hover.left }}>{hover.text}</span>}
  </div>
}

/** 网格当前排了几列（auto-fill 的结果），宽度变了重新量 */
function useGridColumns(ref: React.RefObject<HTMLElement | null>, active: boolean): number {
  const [columns, setColumns] = useState(3)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = () => setColumns(Math.max(1, getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, active]) // 整块收起时网格不在页面里，展开后要重新挂上
  return columns
}

export default function PaneForward({ data }: { data: ProbePayload }) {
  // 探针列表里的名字：不在列表里又没有探测结果的转发成员算「未探测」，不算异常
  const probed = useMemo<ProbedNames | undefined>(() => {
    const names = (data.servers || []).flatMap((server) => server.name ? [server.name] : [])
    return names.length ? new Set(names) : undefined
  }, [data.servers])
  const chains = useMemo(() => sortChains(data.forward || [], probed), [data.forward, probed])
  const summary = useMemo(() => forwardSummary(data.forward || [], probed), [data.forward, probed])
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(() => readPref('jiwo-pane-forward-all', '0') === '1')
  // 点标题栏把整块转发链收起，只留一行标题和各状态的条数；收起时链卡片和画布都不渲染
  const [collapsed, setCollapsed] = useState(() => readPref('jiwo-pane-forward-collapsed', '0') === '1')
  const toggle = () => { setCollapsed(!collapsed); writePref('jiwo-pane-forward-collapsed', collapsed ? '0' : '1') }
  const grid = useRef<HTMLDivElement>(null)
  const columns = useGridColumns(grid, !collapsed)
  // 默认只铺两行（单列时 3 条）；异常的链排在最前面，而且不管多少条都不折叠
  const abnormal = summary.warn + summary.down
  const limit = Math.max(columns > 1 ? columns * 2 : 3, abnormal)
  const shown = all || chains.length <= limit ? chains : chains.slice(0, limit)
  return <section className="pn-panel pn-forward" aria-label="转发链" data-collapsed={collapsed || undefined}>
    {/* 整条标题栏都能点；键盘和读屏走标题里的按钮（点击事件冒泡到这一层，只切换一次） */}
    <div className="pn-panel-head pn-forward-head" onClick={toggle}>
      <h2><button type="button" aria-expanded={!collapsed} title={collapsed ? '展开转发链' : '收起转发链'}><Waypoints size={15} />转发链<span className="pn-count pn-mono">{summary.total}</span><ChevronDown size={14} className="pn-forward-chevron" /></button></h2>
      <p className="pn-legend">{(['ok', 'warn', 'down'] as const).map((status) => <span key={status}><i className="pn-dot" data-tone={STATUS_TONE[status]} />{STATUS_LABEL[status]} <b className="pn-mono">{summary[status]}</b></span>)}</p>
    </div>
    {!collapsed && (chains.length ? <div className="pn-chain-grid" ref={grid}>{shown.map(({ chain, status, reasons }) => (
      <ChainCard key={chain.name} chain={chain} status={status} reasons={reasons} probed={probed} open={open === chain.name} onToggle={() => setOpen(open === chain.name ? null : chain.name)} />
    ))}</div> : <p className="pn-empty">暂无转发链数据，等待主控上报。</p>)}
    {!collapsed && chains.length > limit && <button type="button" className="pn-ctl pn-expand pn-forward-more" aria-expanded={all} onClick={() => { setAll(!all); writePref('jiwo-pane-forward-all', all ? '0' : '1') }}>
      {all ? '收起' : `展开全部 ${chains.length} 条`}<ChevronDown size={13} />
    </button>}
  </section>
}

const ChainCard = memo(function ChainCard({ chain, status, reasons, probed, open, onToggle }: {
  chain: ForwardChainData; status: ForwardStatus; reasons: string[]; probed?: ProbedNames; open: boolean; onToggle: () => void
}) {
  const networkSpeed = useNetworkSpeed()
  const availability = availabilityPct(chain)
  const jitter = formatJitter(chain.jitter_ms)
  const speed = chainLiveSpeed(chain)
  const day = useMemo(() => availabilityCells(chain), [chain])
  const hour = useMemo(() => day ? null : trendCells(chain), [chain, day])
  const partial = hasUnprobedHop(chain, probed)
  const path = chain.groups.map((group) => group.name)
  return <article className="pn-card pn-chain" data-status={status} data-open={open || undefined}>
    <header>
      <h3 title={chain.name}>{chain.name}</h3>
      <span className="pn-badge" data-tone={STATUS_TONE[status]} title={reasons.join('；') || undefined}><i className="pn-dot" data-tone={STATUS_TONE[status]} />{STATUS_LABEL[status]}</span>
    </header>
    <p className="pn-chain-path" title={path.join(' → ')}>{path.map((name, index) => <span key={index}>{index > 0 && <ArrowRight size={11} />}{name}</span>)}</p>
    <dl className="pn-chain-stats pn-mono">
      <div><dt>端到端{partial && <abbr title="有一段没被探测，端到端延迟不含这一段">*</abbr>}</dt><dd>{chain.end_to_end_ms > 0 ? <>{Math.round(chain.end_to_end_ms)}<small>ms</small></> : '—'}</dd></div>
      <div><dt>丢包</dt><dd data-tone={chain.loss_pct >= 5 ? 'bad' : chain.loss_pct > 0 ? 'warn' : undefined}>{Number.isFinite(chain.loss_pct) ? <>{chain.loss_pct.toFixed(1)}<small>%</small></> : '—'}</dd></div>
      {jitter && <div><dt>抖动</dt><dd>{jitter.replace(' ms', '')}<small>ms</small></dd></div>}
      {availability !== null && <div><dt>24h 可用</dt><dd>{formatAvailability(availability)}</dd></div>}
    </dl>
    {speed && <p className="pn-inset pn-chain-speed pn-mono"><span><ArrowUp size={11} /><Speed text={networkSpeed(speed.up)} /></span><span><ArrowDown size={11} /><Speed text={networkSpeed(speed.down)} /></span></p>}
    {day ? <><PaneCells cells={day} label={`${chain.name} 近 24 小时状态`} /><p className="pn-timeline pn-mono"><span>24 小时前</span><span>现在</span></p></>
      : hour?.length ? <><PaneCells cells={hour} label={`${chain.name} 近 1 小时状态`} /><p className="pn-timeline pn-mono"><span>1 小时前</span><span>现在</span></p></> : null}
    {reasons.length > 0 && <p className="pn-chain-reasons">{reasons.join(' · ')}</p>}
    <button type="button" className="pn-ctl pn-expand" aria-expanded={open} onClick={onToggle}>{open ? '收起' : '拓扑、趋势与流量'}<ChevronDown size={13} /></button>
    {open && <ChainDetail chain={chain} probed={probed} />}
  </article>
})

function ChainDetail({ chain, probed }: { chain: ForwardChainData; probed?: ProbedNames }) {
  // 趋势只画可信的那几格：旧版主控首尾两格凑不齐各跳（见 forward-model.ts 的 completeTrend）
  const trend = useMemo(() => completeTrend(chain), [chain])
  const latency = useMemo(() => trend.map((point) => point.e2e_ms > 0 ? point.e2e_ms : null), [trend])
  const lossFlags = useMemo(() => trend.map((point) => point.loss > 0), [trend])
  const times = useMemo(() => trend.map((point) => point.ts), [trend])
  const latencyMax = niceMax(Math.max(0, ...latency.map((value) => value ?? 0)), 50)
  const traffic = useMemo(() => chainTraffic(chain), [chain])
  const fork = routeFork(chain)
  return <div className="pn-chain-detail">
    <ol className="pn-hops">{chain.groups.map((group, index) => {
      const health = groupHealth(group, probed)
      const known = health ? health.total - health.unprobed : 0
      const tone = hopTone(group, probed)
      const last = index === chain.groups.length - 1
      return <li key={`${group.name}-${index}`}>
        <div className="pn-inset pn-hop">
          <h4><small>{ROLE_LABEL[group.role] ?? group.role}</small><span title={group.name}>{group.name}</span>
            {health && <em className="pn-mono">{known > 0 ? `${health.healthy}/${known}` : health.total > 0 ? '未探测' : '0/0'}</em>}</h4>
          <ul>{group.servers.map((server) => {
            const unprobed = group.role !== 'exit' && serverUnprobed(server, probed)
            const state = server.walled ? 'offline' : group.role === 'exit' ? 'online' : unprobed ? 'idle' : server.healthy ? 'online' : 'offline'
            return <li key={server.name} title={server.walled ? FORWARD_WALLED_NOTE : unprobed ? FORWARD_UNPROBED_NOTE : undefined}>
              <i className="pn-dot" data-tone={state} /><span>{server.name}</span>
              <b className="pn-mono">{server.walled ? '被墙' : group.role === 'exit' ? '' : unprobed ? '未探测' : server.healthy && server.to_next_ms > 0 ? `${Math.round(server.to_next_ms)}ms` : server.healthy ? '—' : '不通'}{server.route ? ` · ${server.route}` : ''}</b>
            </li>
          })}</ul>
        </div>
        {!last && <p className="pn-hop-link pn-mono" data-tone={tone}><ArrowRight size={12} />{tone === 'down' ? '不通' : tone === 'idle' || !(group.to_next_ms > 0) ? '—' : `${Math.round(group.to_next_ms)}ms`}
          {(group.loss_pct ?? 0) > 0 && <em>{group.loss_pct!.toFixed(1)}%</em>}</p>}
      </li>
    })}</ol>
    {fork && <div className="pn-routes"><h4>选路段{fork.policy && <small>{fork.policy}</small>}</h4><ul>{fork.routes.map((route) => (
      <li key={route.name} data-selected={route.selected || undefined}><i className="pn-dot" data-tone={route.tone === 'down' ? 'offline' : route.tone === 'hi' ? 'high' : route.tone === 'idle' ? 'idle' : 'online'} />
        <span>{route.name}<small>{route.via.length ? `经 ${route.via.join(' → ')}` : '直连'}</small></span>
        <b className="pn-mono">{route.latency_ms > 0 ? `${Math.round(route.latency_ms)}ms` : '—'}{route.loss_pct > 0 ? ` · ${route.loss_pct.toFixed(1)}%` : ''}</b>{route.selected && <em>当前</em>}</li>
    ))}</ul></div>}
    {!fork && mayHaveRouteSelection(chain) && <p className="pn-chart-note">连续的中转组可能是并行的备选路线，主控没有下发选路结构，这里按顺序列出。</p>}
    <div className="pn-chain-charts">
      <section>
        <p className="pn-series-legend"><span><i className="pn-swatch" data-tone="a" />端到端延迟<small>近 1 小时 · 红格有丢包</small></span></p>
        {trend.length ? <><div className="pn-chart">
          <PaneSlats values={latency} flags={lossFlags} times={times} max={latencyMax} tone="a" label={`${chain.name} 端到端延迟趋势`} format={(value) => `${Math.round(value)}ms`} height={64} />
          <p className="pn-axis pn-mono"><span>{latencyMax}ms</span><span /><span>0</span></p>
        </div></> : <p className="pn-chart-note">暂无趋势数据。</p>}
      </section>
      <section>
        <p className="pn-series-legend"><span><i className="pn-swatch" data-tone="ink" />7 天流量{traffic && <b className="pn-mono">{formatGb(traffic.total)}</b>}<small>{FORWARD_TRAFFIC_NOTE}</small></span></p>
        {traffic ? <>
          <div className="pn-chart pn-chart-days">
            <PaneSlats values={traffic.daily.map((item) => item.gb)} times={traffic.daily.map((item) => Math.round(Date.parse(`${item.date}T12:00:00`) / 1000))} max={niceMax(Math.max(0, ...traffic.daily.map((item) => item.gb)), 1)} tone="ink" label={`${chain.name} 7 天流量`} format={formatGb} height={64} />
            <p className="pn-axis pn-mono"><span>{formatGb(niceMax(Math.max(0, ...traffic.daily.map((item) => item.gb)), 1)).replace(' ', '')}</span><span /><span>0</span></p>
          </div>
          <p className="pn-timeline pn-mono"><span>{traffic.daily[0].date.slice(5)}</span><span>{traffic.daily[traffic.daily.length - 1].date.slice(5)}</span></p>
          {/* 按角色分栏，每台服务器各写各的 7 天用量（0 流量的不列，口径见 chainTraffic） */}
          <div className="pn-traffic-roles">{traffic.groups.map((group) => <section key={group.role || 'other'}>
            <h4><span>{group.label}</span><b className="pn-mono">{formatGb(group.gb)}</b></h4>
            <ul>{group.servers.map((server) => <li key={`${server.group}/${server.name}`}><span title={server.name}>{server.name}</span><b className="pn-mono">{formatGb(server.gb)}</b></li>)}</ul>
          </section>)}</div>
        </> : <p className="pn-chart-note">暂无流量数据。</p>}
      </section>
    </div>
  </div>
}
