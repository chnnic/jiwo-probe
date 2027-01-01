import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, X } from 'lucide-react'
import type { ProbePayload, ProbeServer } from '../types'
import { connSparklinePath } from '../conn-sparkline'
import { bytes } from '../server-format'
import { useNetworkSpeed } from '../use-network-speed'
import { useProbe } from '../use-probe'
import { trafficResetText } from '../traffic-display'
import { isIpv6Ping } from '../ping-groups'
import { formatMoney } from '../value'
import { CYCLE_LABELS } from '../renewal'
import { serverCountry } from '../cosmos/cosmos-model'
import { qualityReading } from '../cosmos/cosmos-quality'
import { Flag, serverName } from '../meridian/meridian-ui'
import { Twemoji } from '../Twemoji'
import { boardLabels, lossGrade, observePressure, type Board, type PressureHistory, type Reading } from './startide-model'

const notes: Record<Board, string> = {
  speed: '按在线服务器当前上下行合计排序。',
  quota: '已耗尽的排在最前。按近 3 至 7 个完整日的用量估算重置前的耗尽风险，无法估算时用量达到 80% 就提醒。',
  loss: '按探测目标分别排名。丢包达到 3% 时提醒，达到 10% 或超时时重点标记。每格代表 5 分钟。',
  connections: '与近一小时中位数比较。至少增加 20 且达到基准的 2 倍时提醒，每台取变化更明显的协议。折线末点是当前读数。',
  expiry: '按到期时间排序，30 天内提醒，7 天内重点标记。',
  resources: '每台显示占用最高的资源，达到 80% 提醒，达到 90% 重点标记。持续时间从本次打开总览起，按连续达到 90% 的采样计算。',
}
const empty: Record<Board, string> = {
  speed: '暂无在线网速数据', quota: '暂无流量限额数据', loss: '暂无线路探测数据',
  connections: '暂无连接数数据', expiry: '暂无到期记录', resources: '暂无资源数据',
}

function Track({ ratio }: { ratio: number }) {
  return <span className="st-track" aria-hidden="true"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, ratio))})` }} /></span>
}

function Trace({ values }: { values: (number | null)[] }) {
  const top = Math.max(1, ...values.map(n => n ?? 0))
  const path = connSparklinePath(values, top, 72, 20, 2)
  return <svg className="st-trace" viewBox="0 0 72 20" aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" /></svg>
}

function describe(row: Reading, server: ProbeServer, peak: number, speed: (v: number) => string, showPrice: boolean, showTrace: boolean, pressure?: PressureHistory):
  { main: string; sub: string; graphic?: ReactNode; detail?: string } {
  switch (row.kind) {
    case 'speed': {
      const format = (value?: number) => value === undefined ? '—' : speed(value)
      return { main: speed(row.value), sub: `↓ ${format(server.download_speed)}  ·  ↑ ${format(server.upload_speed)}`,
        graphic: <span className="st-split" aria-hidden="true">
          <i style={{ width: Math.max(0, server.download_speed || 0) / (peak || 1) * 100 + '%' }} />
          <i style={{ width: Math.max(0, server.upload_speed || 0) / (peak || 1) * 100 + '%' }} />
        </span> }
    }
    case 'quota': {
      const reset = trafficResetText(server)
      const remaining = `剩余 ${bytes(row.remaining, true, server.traffic_unit)}`
      const status = row.value >= 100 ? '额度已耗尽' : row.beforeReset ? `预计 ${row.estimate} 天用尽` : reset ? `${reset.split(' · ')[0]} 重置` : ''
      return { main: `${row.value.toFixed(1)}%`, sub: [remaining, status].filter(Boolean).join(' · '),
        detail: reset ? `重置时间 ${reset}` : undefined, graphic: <Track ratio={row.value / 100} /> }
    }
    case 'loss': {
      const ms = row.timeout ? '超时' : `${Math.round(row.latency!)} ms`
      const loss = row.value.toFixed(1) + '%'
      const name = row.target.label || row.target.key || `线路 ${row.line + 1}`
      const target = isIpv6Ping(row.target) && !/IPv6/i.test(name) ? name + ' IPv6' : name
      return { main: row.timeout ? '超时' : loss, sub: [target, row.timeout ? '丢包 ' + loss : ms].join(' · '),
        graphic: <span className="st-buckets" aria-hidden="true">{Array.from({ length: 12 }, (_, i) =>
          <i key={i} data-grade={lossGrade(qualityReading(row.target, i, 12))} />)}</span> }
    }
    case 'connections': {
      const baseline = row.baseline === undefined ? '历史不足' : `基准 ${Number(row.baseline.toFixed(1))}`
      const ratio = row.multiple !== undefined ? ` · ${Number(row.multiple.toFixed(1))} 倍` : row.baseline === 0 && row.value ? ` · +${row.value}` : ''
      return { main: row.value.toLocaleString('en-US'), sub: `${row.protocol} · ${baseline}${ratio}`,
        graphic: showTrace && row.history.some(n => n !== null) && <Trace values={[...row.history, row.value]} /> }
    }
    case 'expiry': {
      const currency = server.renewal_currency || 'CNY'
      const price = !showPrice ? '' : typeof server.renewal_price === 'number'
        ? formatMoney(server.renewal_price, currency, currency === 'CNY', true)
        : typeof server.renewal_price_cny === 'number' ? formatMoney(server.renewal_price_cny, 'CNY', true, true) : ''
      const cost = price && server.renewal_cycle ? price + '/' + CYCLE_LABELS[server.renewal_cycle] : price
      const left = row.days < 0 ? `已过期 ${-row.days} 天` : row.days === 0 ? '今日到期' : `${row.days} 天`
      return { main: left, sub: cost, detail: server.expires_at?.slice(0, 10) }
    }
    case 'resources': {
      const sample = pressure?.get(row.index)
      const minutes = sample && row.tone === 'bad' && sample.name === server.name && sample.resource === row.resource
        ? Math.floor((sample.last - sample.since) / 60_000) : 0
      const duration = minutes ? ` · 持续 ${minutes} 分钟` : ''
      return { main: `${row.value.toFixed(1)}%`, sub: row.resource + duration, graphic: <Track ratio={row.value / 100} /> }
    }
  }
}

type Events = { inspect: (row: Reading) => void; onHighlight: (key?: string) => void }

type ListProps = Events & { rows: Reading[]; data: ProbePayload; pressure?: PressureHistory }

function RankList({ rows, data, expanded, inspect, onHighlight, pressure }: ListProps & { expanded?: boolean }) {
  const speed = useNetworkSpeed()
  const { connectionChartEnabled } = useProbe()
  const list = useRef<HTMLDivElement>(null)
  const previous = useRef<string[]>([])
  // 每行等高。只对仍在前三名内的换位做短过渡，不在数据推送时读取页面布局。
  useLayoutEffect(() => {
    if (expanded || !list.current) return
    const siblings = Array.from(list.current.children)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      siblings.forEach((el, slot) => {
        const last = previous.current.indexOf(el.id)
        if (last >= 0 && last !== slot) el.animate?.([{ transform: `translateY(${(last - slot) * 100}%)` }, { transform: 'translateY(0)' }], { duration: 260, easing: 'ease-out' })
      })
    }
    previous.current = siblings.map(el => el.id)
  }, [rows, expanded])
  return <div className="st-rank-list" ref={list}>
    {(expanded ? rows : rows.slice(0, 3)).map((row, i) => {
      const server = data.servers![row.index]
      const name = serverName(server, row.index)
      const { main, sub, graphic, detail } = describe(row, server, rows[0].value, speed, data.show_price !== false, connectionChartEnabled === true, pressure)
      const id = `st-${row.kind}-${row.index}-${row.kind === 'loss' ? row.line : ''}`
      const highlight = () => onHighlight(serverCountry(server))
      return <button type="button" className="st-row" key={id} id={expanded ? undefined : id} data-tone={row.tone}
        title={[name, sub, main, detail].filter(Boolean).join(' · ')}
        onMouseEnter={highlight} onMouseLeave={() => onHighlight()} onFocus={highlight} onBlur={() => onHighlight()}
        onClick={() => { onHighlight(); inspect(row) }}>
        {row.kind === 'speed' && <span className="st-order">{String(i + 1).padStart(2, '0')}</span>}
        {row.kind === 'expiry' && <time dateTime={detail} className="st-date">{expanded ? detail : detail?.slice(5).replace('-', '/')}</time>}
        <div className="st-row-text"><b><Flag server={server} /><span><Twemoji>{name}</Twemoji></span></b>{sub && <small>{sub}</small>}</div>
        {row.kind === 'speed' && graphic}
        <div className="st-row-result"><strong>{main}</strong>{row.kind !== 'speed' && graphic}</div>
      </button>
    })}
  </div>
}

function AllRows({ board, rows, close, inspect, ...props }: ListProps & { board: Board; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement as HTMLElement | null
    el.showModal()
    // 在 dialog 从 DOM 移除前恢复焦点。从排行进详情时，抽屉也能记住原来的按钮。
    return () => {
      el.close()
      trigger?.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} className="st-all" data-board={board} aria-label={boardLabels[board]}
    onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === ref.current) close() }}>
    <section>
      <header className="st-heading"><h2>{boardLabels[board]} · {rows.length}</h2>
        <button type="button" className="st-icon" onClick={close} aria-label="关闭排行"><X size={18} /></button>
      </header>
      <p>{notes[board]}</p>
      <RankList {...props} rows={rows} expanded inspect={row => { close(); inspect(row) }} />
    </section>
  </dialog>
}

export function RankBoard({ board, rows, data, children, ...events }: ListProps & { board: Board; children?: ReactNode }) {
  const [all, setAll] = useState(false)
  const { updatedAt, fromSnapshot, error } = useProbe()
  const [pressure, setPressure] = useState<PressureHistory>(() => new Map())
  useEffect(() => {
    if (board !== 'resources') return
    const at = fromSnapshot || error || document.hidden ? undefined : updatedAt
    setPressure(previous => observePressure(previous, rows, data.servers ?? [], at))
  }, [board, rows, data.servers, updatedAt, fromSnapshot, error])
  const alerts = rows.filter(row => row.tone !== 'normal').length
  const measured = board !== 'connections' || rows.some(row => row.kind === 'connections' && row.baseline !== undefined)
  const list = { ...events, rows, data, pressure }
  return <section className="st-block st-board" data-board={board}>
    <header className="st-heading">
      <h2 title={notes[board]}>{boardLabels[board]}</h2>
      {alerts ? <span className="st-alert" data-tone={rows[0].tone}><i />{alerts} {board === 'loss' ? '条' : '台'}</span>
        : board !== 'speed' && !!rows.length && measured && <Check size={14} className="st-good" aria-label="暂无提醒" />}
      {rows.length > 0 && <button type="button" className="st-link" aria-label={`查看全部${boardLabels[board]}`} onClick={() => setAll(true)}>
        全部 {rows.length}<ArrowUpRight size={14} />
      </button>}
    </header>
    {children}
    {rows.length ? <RankList {...list} /> : <div className="st-wait">{empty[board]}</div>}
    {all && <AllRows {...list} board={board} close={() => { events.onHighlight(); setAll(false) }} />}
  </section>
}
