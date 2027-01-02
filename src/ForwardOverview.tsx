import { Fragment, useMemo, useState, type CSSProperties } from 'react'
import { ChevronDown, Network } from 'lucide-react'
import type { ProbePayload, ProbeServer } from './types'
import { availabilityCells, availabilityPct, chainLiveSpeed, chainTraffic, chainTrafficDay, type TrafficRoleGroup, flowDuration, FORWARD_TRAFFIC_NOTE, FORWARD_UNPROBED_NOTE, FORWARD_WALLED_NOTE, formatAvailability, formatJitter, flowLevel, formatGb, forwardSummary, groupHealth, hasUnprobedHop, hopMatrices, hopTone, latencyTone, mayHaveRouteSelection, routeFork, serverUnprobed, sortChains, trendCells, trustedTrendRange, type ForwardStatus } from './forward-model'
import { useNetworkSpeed } from './use-network-speed'
import { ForwardTrendChart } from './deferred'
import './probe-history.css'

const roles = { entry: '入口', mid: '中转', exit: '出口' }
const STATUS_LABEL: Record<ForwardStatus, string> = { ok: '正常', warn: '偏慢', down: '异常' }
const latency = (value?: number) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? `${Math.round(value)} ms` : '—'
const loss = (value?: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${value.toFixed(1)}%` : '—'
const time = (value: number) => new Date(value * 1000).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const day = (value: string) => value.slice(5).replace('-', '/')
// 主控按 bucket_sec 汇总一次延迟与丢包（默认 300 秒）；页面每 3 秒刷新，数字只在下一轮探测后变化
const probeInterval = (bucketSec?: number) => `主控每 ${Math.max(1, Math.round((bucketSec || 300) / 60))} 分钟探测一次`
// 放在页首后默认折叠；访客展开或折叠后记在本浏览器
const OPEN_KEY = 'probe-forward-open'
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1' } catch { return false } }

/** 各节点流量按 入口 → 中转 → 出口 分组列出，组标题带小计，组内从大到小。 */
function TrafficByRole({ groups }: { groups: TrafficRoleGroup<{ name: string; group: string; gb: number }>[] }) {
  return <ol className="probe-forward-top">
    {groups.map((group) => <Fragment key={group.role || 'other'}>
      <li className="probe-forward-top-role"><span>{group.label}</span><strong>{formatGb(group.gb)}</strong></li>
      {group.servers.map((server) => <li key={`${group.role}-${server.name}`}><span title={server.name}>{server.name}</span><small>{server.group}</small><strong>{formatGb(server.gb)}</strong></li>)}
    </Fragment>)}
  </ol>
}

/**
 * 转发链总览（各主题共用，Premium 有自己的转发页）。沿用主控快照/展示开关，不另开轮询。
 * 与主控转发链列表、主控 CSS 同一口径：顶部汇总正常 / 偏慢 / 异常，问题链路置顶并写明原因，
 * 拓扑的组与连线按状态着色，另展示接口已下发的 7 天流量。判断规则见 forward-model.ts。
 */
/** alwaysOpen：转发链单独占一页的主题（深空星海）用，始终展开、不记折叠状态；
 *  only：只看这一条链的详情（星澜的转发链卡片点开后用），不画汇总标题和链路列表 */
export function ForwardOverview({ data, alwaysOpen = false, remember = true, only }: { data: ProbePayload; alwaysOpen?: boolean; remember?: boolean; only?: string }) {
  const [selected, setSelected] = useState('')
  // 选中的某一天（按链记录，切换链路时自动回到 7 天汇总）
  const [daySel, setDaySel] = useState<{ chain: string; index: number } | null>(null)
  const [open, setOpen] = useState(() => alwaysOpen || (remember && readOpen()))
  const networkSpeed = useNetworkSpeed()
  // 转发链里的服务器按名称对应快照里的实时上下行（byte/s），每 3 秒随快照刷新
  const liveByName = useMemo(() => new Map((data.servers || []).filter((server) => server.name).map((server) => [server.name as string, server])), [data.servers])
  const liveBytes = (server?: ProbeServer) => server ? (server.upload_speed || 0) + (server.download_speed || 0) : 0
  if (data.show_forward === false || (!data.show_forward && !data.forward?.length)) return null
  // 快照里有服务器列表时，不在列表里又没有探测数据的转发成员算「未探测」（见 serverUnprobed）
  const probed = useMemo(() => liveByName.size ? new Set(liveByName.keys()) : undefined, [liveByName])
  const chains = sortChains(data.forward || [], probed)
  const summary = forwardSummary(data.forward || [], probed)
  const current = chains.find((item) => item.chain.name === (only ?? selected)) || chains[0]
  const chain = current?.chain
  const traffic = chain ? chainTraffic(chain) : null
  const fork = chain ? routeFork(chain) : null
  const matrices = useMemo(() => chain ? hopMatrices(chain) : [], [chain])
  // 两端凑不齐各跳的格先不画（见 trustedTrendRange）；趋势和范围都没变就沿用同一个数组，免得图表每 3 秒白画一遍
  const [trendStart, trendEnd] = chain ? trustedTrendRange(chain) : [0, 0]
  const chainTrend = chain?.trend
  const trend = useMemo(() => (chainTrend || []).slice(trendStart, trendEnd), [chainTrend, trendStart, trendEnd])
  const chainSpeed = chain ? chainLiveSpeed(chain) : null
  const partialE2e = chain ? hasUnprobedHop(chain, probed) : false
  const chainAvailability = chain ? availabilityPct(chain) : null
  const jitter = chain ? formatJitter(chain.jitter_ms) : null
  const peak = traffic ? Math.max(...traffic.daily.map((item) => item.gb), 0) : 0
  const dayIndex = chain && daySel?.chain === chain.name ? daySel.index : null
  const dayDetail = chain && dayIndex !== null ? chainTrafficDay(chain, dayIndex) : null
  return <details className="probe-forward" data-always-open={alwaysOpen || undefined} data-only={only !== undefined || undefined} open={open} onToggle={(event) => {
    if (alwaysOpen) { event.currentTarget.open = true; return }
    const next = event.currentTarget.open
    setOpen(next)
    if (!remember) return
    try { localStorage.setItem(OPEN_KEY, next ? '1' : '0') } catch { /* 隐私模式下不记忆 */ }
  }}>
    <summary><Network size={17} /><h2>转发链拓扑与延迟</h2>
      <span className="probe-forward-summary">共 {summary.total} 条<b data-status="ok">正常 {summary.ok}</b><b data-status="warn">偏慢 {summary.warn}</b><b data-status="down">异常 {summary.down}</b></span>
      <ChevronDown size={16} /></summary>
    {!open ? null : !chain || !current ? <p className="probe-forward-empty">暂无转发链数据，等待主控探测上报。</p> : <div className="probe-forward-content">
      {only === undefined && <div className="probe-forward-chains" role="group" aria-label="转发链列表（异常与偏慢置顶）">
        {chains.map((item) => {
          const total = chainTraffic(item.chain)?.total
          const availability = availabilityPct(item.chain)
          const speed = chainLiveSpeed(item.chain)
          const dayCells = availabilityCells(item.chain)
          const hourCells = dayCells ? null : trendCells(item.chain)
          return <button type="button" key={item.chain.name} data-status={item.status} aria-pressed={item === current} onClick={() => setSelected(item.chain.name)} title={item.reasons.join('；') || STATUS_LABEL[item.status]}>
            {/* 固定三行：链名与延迟、丢包 / 可用率 / 7 天流量、网速与原因；单行放不下就截断（完整原因见悬停），
                每张卡同高，有无流量、有无告警都不会把整行撑高 */}
            <span className="probe-forward-chain-head"><span className="probe-forward-chain-name"><i aria-hidden="true" /><span>{item.chain.name}</span></span><strong data-tone={latencyTone(item.chain.end_to_end_ms)}>{latency(item.chain.end_to_end_ms)}</strong></span>
            <span className="probe-forward-chain-stats"><span title={probeInterval(item.chain.bucket_sec)}>丢包 {loss(item.chain.loss_pct)}</span>{availability !== null && <span title="近 24 小时可用率">可用 {formatAvailability(availability)}</span>}{total !== undefined && <span title={`流量由${FORWARD_TRAFFIC_NOTE}`}>7 天 {formatGb(total)}</span>}</span>
            <span className="probe-forward-chain-foot">
              {speed && <span className="probe-forward-chain-speed" data-active={speed.total > 0 || undefined} title="入口在这条链上的实时下行 / 上行">↓ {networkSpeed(speed.down)} ↑ {networkSpeed(speed.up)}</span>}
              {item.reasons.length > 0 && <small>{item.reasons.join(' · ')}</small>}
            </span>
            {dayCells ? <span className="probe-forward-cells" data-span="day" aria-label="近 24 小时状态">
              {dayCells.map((cell) => <i key={cell.key} data-tone={cell.tone} title={cell.label} />)}
            </span> : !!hourCells?.length && <span className="probe-forward-cells" aria-label={`近 ${Math.round(hourCells.length * (item.chain.bucket_sec || 300) / 60)} 分钟状态`}>
              {hourCells.map((cell) => <i key={cell.ts} data-tone={cell.tone} title={cell.label} />)}
            </span>}
          </button>
        })}
      </div>}
      <div className="probe-forward-detail" data-status={current.status}>
        <header><h3><i aria-hidden="true" />{chain.name}<span>{STATUS_LABEL[current.status]}</span></h3>
          <span title={partialE2e ? '各段延迟相加，未探测的一段不在里面' : undefined}>端到端 <strong>{latency(chain.end_to_end_ms)}</strong>{partialE2e && <small className="probe-forward-interval">（不含未探测的一段）</small>}</span>{jitter && <span title="端到端延迟的波动幅度">抖动 <strong>{jitter}</strong></span>}<span>丢包 <strong>{loss(chain.loss_pct)}</strong><small className="probe-forward-interval">（{probeInterval(chain.bucket_sec)}）</small></span>
          {chainAvailability !== null && <span>24 小时可用 <strong>{formatAvailability(chainAvailability)}</strong></span>}
          {chainSpeed && <span title="入口在这条链上的实时下行 / 上行">当前网速 <strong>↓ {networkSpeed(chainSpeed.down)}</strong> <strong>↑ {networkSpeed(chainSpeed.up)}</strong></span>}
          {current.reasons.length > 0 && <p>{current.reasons.join('；')}</p>}
        </header>
        <div className="probe-forward-topology" aria-label={`${chain.name} 转发拓扑`}>
          {chain.groups.map((group, index) => {
            const isFork = fork?.hop === index
            const health = groupHealth(group, probed)
            // 未探测的成员不计入可用 / 异常；整组都没被探测过时不着色
            const known = health ? health.total - health.unprobed : 0
            const groupStatus = !health || known === 0 ? undefined : health.healthy === 0 ? 'down' : health.healthy < known ? 'warn' : 'ok'
            const tone = hopTone(group, probed)
            const unprobedHop = !!health && health.total > 0 && known === 0
            // 连线光点：速度按到下一组的延迟，密度按本组服务器的实时流量
            const groupBytes = group.servers.reduce((sum, server) => sum + liveBytes(liveByName.get(server.name)), 0)
            const hopBytes = chainSpeed ? chainSpeed.total : groupBytes
            const flow = tone === 'down' ? 0 : flowLevel(hopBytes)
            return <Fragment key={`${group.name}-${index}`}>
              <section className="probe-forward-group" data-status={groupStatus}>
                <h3><small>{roles[group.role]}</small><span title={group.name}>{group.name}</span>{health && <em>{known > 0 ? `${health.healthy}/${known} 可用` : health.total > 0 ? '未探测' : '0/0 可用'}{health.walled > 0 && ` · ${health.walled} 被墙`}{known > 0 && health.unprobed > 0 && ` · ${health.unprobed} 未探测`}</em>}</h3>
                <ul>{group.servers.map((server, i) => {
                  const live = liveByName.get(server.name)
                  const unprobed = group.role !== 'exit' && serverUnprobed(server, probed)
                  return <li key={`${server.name}-${i}`}>
                    {group.role !== 'exit' && <i data-healthy={unprobed ? 'unknown' : server.healthy && !server.walled} title={server.walled ? '被墙' : server.healthy ? '探测正常' : unprobed ? '未探测' : '探测异常'} />}
                    <span title={server.name}>{server.name}</span>
                    {server.walled && <small className="probe-forward-walled" title={FORWARD_WALLED_NOTE}>被墙</small>}
                    {live && <em className="probe-forward-speed" data-active={flowLevel(liveBytes(live)) > 0 || undefined} title="实时上行 / 下行">
                      <span>↑ {networkSpeed(live.upload_speed)}</span><span>↓ {networkSpeed(live.download_speed)}</span>
                    </em>}
                    {group.role !== 'exit' && <strong data-tone={server.healthy ? latencyTone(server.to_next_ms) : unprobed ? 'idle' : 'down'} title={unprobed ? FORWARD_UNPROBED_NOTE : undefined}>{server.healthy ? latency(server.to_next_ms) : unprobed ? '未探测' : '不可达'}</strong>}
                    {group.role !== 'exit' && typeof server.loss_pct === 'number' && server.loss_pct > 0 && <small className="probe-forward-server-loss" title="本台到下一跳的丢包率">丢包 {loss(server.loss_pct)}</small>}
                    {server.route && <small className="probe-forward-route-tag" title="当前走的路">→ {server.route}</small>}
                  </li>
                })}</ul>
              </section>
              {isFork && fork && <div className="probe-forward-fork" role="group" aria-label="选路段">
                <p>选路段{fork.policy && <> · {fork.policy}</>}</p>
                {fork.routes.map((route) => {
                  const routeBytes = (route.selected_by || []).reduce((sum, name) => sum + liveBytes(liveByName.get(name)), 0)
                  const routeFlow = route.selected && route.tone !== 'down' ? flowLevel(routeBytes) : 0
                  return <div key={route.name} className="probe-forward-route" data-selected={route.selected || undefined}>
                    <div className="probe-forward-route-head">
                      <strong>{route.name}</strong>
                      <span className="probe-forward-route-via">{route.via.length ? route.via.map((name) => <em key={name}>{name}</em>) : <em data-direct>直连</em>}</span>
                      <b data-tone={route.tone}>{latency(route.latency_ms)}</b>
                      {route.loss_pct > 0 && <small data-tone={route.loss_pct >= 5 ? 'down' : 'ok'}>丢包 {loss(route.loss_pct)}</small>}
                    </div>
                    <span className="probe-forward-hop" data-tone={route.tone} data-flow={routeFlow} style={{ '--fw-flow-duration': `${flowDuration(route.latency_ms)}s` } as CSSProperties}><i aria-hidden="true" /></span>
                    <small className="probe-forward-route-by">{route.selected ? `在用${route.selected_by?.length ? `：${route.selected_by.join('、')}` : ''}` : '备用'}</small>
                  </div>
                })}
              </div>}
              {!isFork && index < chain.groups.length - 1 && <span className="probe-forward-hop" data-tone={tone} data-flow={flow}
                style={{ '--fw-flow-duration': `${flowDuration(group.to_next_ms)}s` } as CSSProperties}
                title={tone === 'down' ? '该组无可用服务器' : unprobedHop ? '这一段没有探测数据：本组的机器没有接入探针' : `到下一组 ${latency(group.to_next_ms)} · ${chainSpeed ? '本链实时' : '本组实时'} ${networkSpeed(hopBytes)}`}>
                <b>{tone === 'down' ? '中断' : unprobedHop ? '未探测' : latency(group.to_next_ms)}</b><i aria-hidden="true" />
              </span>}
            </Fragment>
          })}
        </div>
        {matrices.map((matrix) => <div className="probe-forward-matrix" key={`${matrix.from}>${matrix.to}`}>
          <h4>逐台延迟 · {matrix.from} → {matrix.to}<small>行是本组每台，列是下一组每台</small></h4>
          <div className="probe-forward-matrix-scroll"><table>
            <thead><tr><th scope="col" />{matrix.targets.map((target) => <th scope="col" key={target} title={target}><span>{target}</span></th>)}</tr></thead>
            <tbody>{matrix.rows.map((row, i) => <tr key={`${row.name}-${i}`}>
              <th scope="row" title={row.name}><span>{row.name}</span></th>
              {row.cells.map((cell, j) => cell
                ? <td key={j} data-tone={cell.tone} title={`${row.name} → ${matrix.targets[j]}${cell.loss > 0 ? ` · 丢包 ${loss(cell.loss)}` : ''}`}>{cell.tone === 'down' && !(cell.ms && cell.ms > 0) ? '不可达' : latency(cell.ms ?? undefined)}{cell.loss > 0 && <small>丢 {loss(cell.loss)}</small>}</td>
                : <td key={j} data-tone="idle">—</td>)}
            </tr>)}</tbody>
          </table></div>
        </div>)}
        {mayHaveRouteSelection(chain) && <p className="probe-forward-note">主控接口暂未提供选路结构：连续多个中转组可能是「选路段」里的并行路线（按最低延迟择一），此处按顺序画出，端到端延迟按各段相加，可能偏高。</p>}
        <div className="probe-forward-panels">
          {!!trend.length && <div className="probe-forward-panel"><h4>端到端延迟与丢包 · 近 {Math.round(trend.length * (chain.bucket_sec || 300) / 60)} 分钟
              <span className="probe-forward-legend"><i data-series="latency" />延迟<i data-series="loss" />丢包</span></h4>
            <div className="probe-forward-trend" role="img" aria-label={`${chain.name} 端到端延迟与丢包趋势`}>
              {/* 延迟用左轴（ms），丢包用右轴（%，至少显示到 10%，避免 0% 贴底时看不出来） */}
              <ForwardTrendChart trend={trend} />
            </div>
          </div>}
          {traffic && traffic.total <= 0 && <div className="probe-forward-panel"><h4>近 7 天无流量<small className="probe-forward-interval">（{FORWARD_TRAFFIC_NOTE}）</small></h4></div>}
          {traffic && traffic.total > 0 && <div className="probe-forward-panel"><h4>近 7 天流量 · 合计 {formatGb(traffic.total)}<small className="probe-forward-interval">（{FORWARD_TRAFFIC_NOTE}）</small></h4>
            <div className="probe-forward-bars" role="group" aria-label={`${chain.name} 近 7 天每日流量，点击某天查看明细`} data-selected={dayIndex !== null || undefined}>
              {traffic.daily.map((item, index) => <button type="button" key={item.date} aria-pressed={dayIndex === index} title={`${item.date} · ${formatGb(item.gb)}${dayIndex === index ? ' · 再次点击返回 7 天汇总' : ' · 点击查看当日明细'}`}
                onClick={() => setDaySel(dayIndex === index ? null : { chain: chain.name, index })}>
                <i style={{ height: `${peak > 0 ? Math.max(item.gb > 0 ? 4 : 0, item.gb / peak * 100) : 0}%` }} /><small>{day(item.date)}</small>
              </button>)}
            </div>
            {dayDetail ? <div className="probe-forward-day" aria-live="polite">
              <p><strong>{dayDetail.date}</strong> 当日合计 <strong>{formatGb(dayDetail.total)}</strong><button type="button" onClick={() => setDaySel(null)}>返回 7 天汇总</button></p>
              {dayDetail.groups.length > 0
                ? <TrafficByRole groups={dayDetail.groups} />
                : <p className="probe-forward-empty">当天各节点均无流量。</p>}
            </div> : <>
              <p className="probe-forward-hint">点击柱子查看当天各节点流量</p>
              {traffic.groups.length > 0 && <TrafficByRole groups={traffic.groups} />}
            </>}
          </div>}
        </div>
      </div>
    </div>}
  </details>
}
