// 转发链状态模型：与主控转发链列表、主控 CSS（正常 / 偏慢 / 异常）同一口径，供各主题的转发链视图使用。
// 延迟阈值沿用上游 Premium 转发页（forwardLatencyClass）：<80 良好、<160 一般、≥160 偏高、≤0 无数据。
// 出口组不探测下一跳，主控下发的 healthy 恒为 false，不参与健康判断。
import type { ForwardChainBucket, ForwardChainData, ForwardChainGroupData } from './types'

export type ForwardStatus = 'ok' | 'warn' | 'down'
export type HopTone = 'idle' | 'good' | 'ok' | 'hi' | 'down'

export const FORWARD_SLOW_MS = 160
export const FORWARD_WARN_LOSS = 5
export const FORWARD_DOWN_LOSS = 50

const ROLE_LABEL: Record<string, string> = { entry: '入口组', mid: '中转组', exit: '出口组' }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

export function latencyTone(ms: number | undefined): Exclude<HopTone, 'down'> {
  if (!finite(ms) || ms <= 0) return 'idle'
  if (ms < 80) return 'good'
  if (ms < FORWARD_SLOW_MS) return 'ok'
  return 'hi'
}

/** 被墙的入口：入口机连不上国内探测点，主控已把它从入口域名摘掉（v0.6.4-beta.1 起下发 walled）。 */
export const FORWARD_WALLED_NOTE = '入口机连不上国内探测点，主控已把它从入口域名摘掉，入口 IP 多半被墙'

/** 探针服务器列表里有的名字（快照的 servers）。传了才会去认「未探测」的成员，不传就按主控下发的 healthy 原样判断。 */
export type ProbedNames = ReadonlySet<string>

export const FORWARD_UNPROBED_NOTE = '这台不在探针的服务器列表里，主控也没有它到下一跳的探测数据'

/**
 * 这台是不是压根没被探测过。没接入探针的中转机（别家的转发机、没装 agent 的机器）主控拿不到它到下一跳的数据，
 * 下发的是 healthy=false、延迟 0、丢包 0、没有 ups —— 和「探测了但不通」只差在后者会带丢包或逐对结果。
 * 只凭这些分不清「没探测」和「agent 掉线」，所以再加一条：它不在探针的服务器列表里。列表里有的机器照旧算不可达。
 */
export function serverUnprobed(server: ForwardChainGroupData['servers'][number], probed?: ProbedNames): boolean {
  if (!probed || probed.has(server.name) || server.healthy || server.walled === true) return false
  if (finite(server.to_next_ms) && server.to_next_ms > 0) return false
  if (finite(server.loss_pct) && server.loss_pct > 0) return false
  return !(server.ups || []).some((up) => up && (typeof up.healthy === 'boolean' || (finite(up.ms) && up.ms > 0) || (finite(up.loss_pct) && up.loss_pct > 0)))
}

/** 一个组的可用情况；出口组返回 null（不参与判断）。
 *  被墙的入口到下一跳可能仍然探测正常，但已不接流量，不算可用；abnormal 是没被墙但探测异常的台数；
 *  unprobed 是没被探测过的台数（见 serverUnprobed），既不算可用也不算异常。 */
export function groupHealth(group: ForwardChainGroupData, probed?: ProbedNames): { healthy: number; total: number; walled: number; abnormal: number; unprobed: number } | null {
  if (group.role === 'exit') return null
  let healthy = 0
  let walled = 0
  let abnormal = 0
  let unprobed = 0
  for (const server of group.servers) {
    if (server.walled === true) walled++
    else if (server.healthy) healthy++
    else if (serverUnprobed(server, probed)) unprobed++
    else abnormal++
  }
  return { healthy, total: group.servers.length, walled, abnormal, unprobed }
}

/** 组到下一组的连线状态：组内无可用服务器时为 down（整组都没被探测过时为 idle），否则按延迟着色。 */
export function hopTone(group: ForwardChainGroupData, probed?: ProbedNames): HopTone {
  const health = groupHealth(group, probed)
  if (health && health.total > 0 && health.healthy === 0) return health.unprobed === health.total ? 'idle' : 'down'
  return latencyTone(group.to_next_ms)
}

/** 这条链上有没有整组都没被探测过的一段：端到端延迟是各段相加，这一段不在里面。 */
export function hasUnprobedHop(chain: ForwardChainData, probed?: ProbedNames): boolean {
  return chain.groups.some((group) => {
    const health = groupHealth(group, probed)
    return !!health && health.total > 0 && health.unprobed === health.total
  })
}

export function chainStatus(chain: ForwardChainData, probed?: ProbedNames): { status: ForwardStatus; reasons: string[] } {
  const down: string[] = []
  const warn: string[] = []
  const hasLatency = (finite(chain.end_to_end_ms) && chain.end_to_end_ms > 0)
    || (chain.trend || []).some((point) => finite(point.e2e_ms) && point.e2e_ms > 0)
  if (!hasLatency) down.push('暂无有效延迟数据')
  for (const group of chain.groups) {
    const health = groupHealth(group, probed)
    // 整组都没被探测过：这一段通不通探针不知道，不拿它报异常，链路状态看主控给的端到端延迟和丢包
    const known = health ? health.total - health.unprobed : 0
    if (!health || known === 0) continue
    const label = ROLE_LABEL[group.role] ?? group.name
    if (health.healthy === 0) down.push(health.walled === known ? `${label}全部被墙` : `${label}无可用服务器`)
    else {
      if (health.walled > 0) warn.push(`${label} ${health.walled}/${known} 台被墙`)
      if (health.abnormal > 0) warn.push(`${label} ${health.abnormal}/${known} 台探测异常`)
    }
  }
  if (finite(chain.loss_pct) && chain.loss_pct >= FORWARD_DOWN_LOSS) down.push(`丢包 ${chain.loss_pct.toFixed(1)}%`)
  else if (finite(chain.loss_pct) && chain.loss_pct >= FORWARD_WARN_LOSS) warn.push(`丢包 ${chain.loss_pct.toFixed(1)}%`)
  if (finite(chain.end_to_end_ms) && chain.end_to_end_ms >= FORWARD_SLOW_MS) warn.push(`端到端 ${Math.round(chain.end_to_end_ms)} ms`)
  if (down.length) return { status: 'down', reasons: [...down, ...warn] }
  if (warn.length) return { status: 'warn', reasons: warn }
  return { status: 'ok', reasons: [] }
}

const ORDER: Record<ForwardStatus, number> = { down: 0, warn: 1, ok: 2 }

/** 异常置顶、偏慢其次，同状态保持主控原顺序。 */
export function sortChains(chains: ForwardChainData[], probed?: ProbedNames) {
  return chains
    .map((chain, index) => ({ chain, index, ...chainStatus(chain, probed) }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.index - b.index)
}

export function forwardSummary(chains: ForwardChainData[], probed?: ProbedNames) {
  const counts = { total: chains.length, ok: 0, warn: 0, down: 0 }
  for (const chain of chains) counts[chainStatus(chain, probed).status]++
  return counts
}

// 主控每 15 分钟批量结算一次各转发链流量，接口不下发这个周期（2026-10-08 实测，主控开发者确认）
export const FORWARD_TRAFFIC_SETTLE_MINUTES = 15
export const FORWARD_TRAFFIC_NOTE = `主控每 ${FORWARD_TRAFFIC_SETTLE_MINUTES} 分钟更新一次`

const TRAFFIC_ROLES = [
  { role: 'entry', label: '入口' },
  { role: 'mid', label: '中转' },
  { role: 'exit', label: '出口' },
]

export type TrafficRoleGroup<T> = { role: string; label: string; gb: number; servers: T[] }

/**
 * 按角色分组：入口 → 中转 → 出口（没有中转就只有两组），组内按流量从大到小；主控若下发其他角色归入最后的「其他」。
 * 不按流量混排、不截断，中转节点流量小也会列出。
 */
export function groupTrafficByRole<T extends { role: string; gb: number }>(servers: T[]): TrafficRoleGroup<T>[] {
  const known = new Set(TRAFFIC_ROLES.map((item) => item.role))
  return [...TRAFFIC_ROLES, { role: '', label: '其他' }]
    .map(({ role, label }) => {
      const members = servers.filter((server) => (role ? server.role === role : !known.has(server.role))).sort((a, b) => b.gb - a.gb)
      return { role, label, gb: members.reduce((sum, server) => sum + server.gb, 0), servers: members }
    })
    .filter((group) => group.servers.length > 0)
}

/** 7 天流量：每天各节点合计，以及按角色分组的各节点 7 天用量（0 流量节点不列出）；无数据返回 null。 */
export function chainTraffic(chain: ForwardChainData) {
  const traffic = chain.traffic
  if (!traffic?.days?.length || !traffic.servers?.length) return null
  const daily = traffic.days.map((date, i) => ({
    date,
    gb: traffic.servers.reduce((sum, server) => sum + (finite(server.daily_gb?.[i]) ? server.daily_gb[i] : 0), 0),
  }))
  const groups = groupTrafficByRole(traffic.servers
    .filter((server) => finite(server.total_gb) && server.total_gb > 0)
    .map((server) => ({ name: server.name, group: server.group, role: server.role, gb: server.total_gb })))
  const total = finite(traffic.total_gb) ? traffic.total_gb : daily.reduce((sum, day) => sum + day.gb, 0)
  return { daily, groups, total }
}

export function formatGb(gb: number): string {
  if (!finite(gb) || gb <= 0) return '0 GB'
  if (gb >= 1000) return `${(gb / 1024).toFixed(2)} TB`
  if (gb >= 100) return `${Math.round(gb)} GB`
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  return `${Math.max(1, Math.round(gb * 1024))} MB`
}

/** 某一天的流量明细：当天合计与各节点用量（按角色分组、组内从多到少，0 流量不列出）；越界或无数据返回 null。 */
export function chainTrafficDay(chain: ForwardChainData, dayIndex: number) {
  const traffic = chain.traffic
  if (!traffic?.days?.length || !traffic.servers?.length || dayIndex < 0 || dayIndex >= traffic.days.length) return null
  const servers = traffic.servers
    .map((server) => ({ name: server.name, group: server.group, role: server.role, gb: finite(server.daily_gb?.[dayIndex]) ? server.daily_gb[dayIndex] : 0 }))
    .filter((server) => server.gb > 0)
  return { date: traffic.days[dayIndex], total: servers.reduce((sum, server) => sum + server.gb, 0), groups: groupTrafficByRole(servers) }
}

// 主控取最近 1 小时的采样再按 bucket_sec 分桶，接口不下发这个时间窗（2026-11-30 实测：12～13 格 × 5 分钟）
export const FORWARD_TREND_WINDOW_SEC = 3600
// 一格里至少要有这么长时间的采样才画出来：各台各跳约 60～100 秒上报一次，不到两分钟凑不齐
export const FORWARD_TREND_SETTLE_SEC = 120

/**
 * 趋势里可信的那一段 [start, end)。主控把一格里凑到的各跳延迟相加，凑不齐就少加几跳：
 * - 最新一格：整点刚过的头一分钟只有一两台报上来，三跳的链只剩第一跳（实测 304 ms 的链显示 112 ms）；
 * - 最旧一格：时间窗的起点落在这一格中间，快移出窗口时同样只剩一两台的采样（多入口的链还可能偏高）。
 * 两端各自被时间窗盖住不足 FORWARD_TREND_SETTLE_SEC 的先不画，等凑齐了（最新）或干脆移出去（最旧）。
 * 时间用访客设备的时钟，差几十秒不影响；设备时钟比最新一格还早时不信它，最新一格照画。只有一格时不动。
 */
export function trustedTrendRange(chain: Pick<ForwardChainData, 'trend' | 'bucket_sec'>, nowMs = Date.now()): [number, number] {
  const trend = chain.trend || []
  if (trend.length < 2) return [0, trend.length]
  const bucketSec = finite(chain.bucket_sec) && chain.bucket_sec > 0 ? chain.bucket_sec : 300
  const settle = Math.min(FORWARD_TREND_SETTLE_SEC, bucketSec)
  const now = nowMs / 1000
  const start = trend[0].ts + bucketSec - (now - FORWARD_TREND_WINDOW_SEC) < settle ? 1 : 0
  const age = now - trend[trend.length - 1].ts
  const end = age >= 0 && age < settle ? trend.length - 1 : trend.length
  return [start, Math.max(start, end)]
}

/** 趋势里可信的那几格（见 trustedTrendRange）；没有要去掉的格时原样返回同一个数组。 */
export function completeTrend(chain: Pick<ForwardChainData, 'trend' | 'bucket_sec'>, nowMs = Date.now()): ForwardChainBucket[] {
  const trend = chain.trend || []
  const [start, end] = trustedTrendRange(chain, nowMs)
  return start === 0 && end === trend.length ? trend : trend.slice(start, end)
}

export type CellTone = ForwardStatus | 'idle'

/** 链路卡片状态条：每个 bucket 一格，判断口径与整条链一致（无数据为 idle）。 */
// 状态条一条链几百格、每格两个时间：复用同一个格式化器，toLocaleTimeString 每次都要新建一个，慢得多。
const CLOCK_FORMAT = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const clock = (ms: number) => CLOCK_FORMAT.format(ms)

export function trendCells(chain: ForwardChainData, nowMs = Date.now()): { ts: number; tone: CellTone; label: string }[] {
  return completeTrend(chain, nowMs).map((point) => {
    const ms = finite(point.e2e_ms) ? point.e2e_ms : -1
    const lossPct = finite(point.loss) ? point.loss : -1
    const tone: CellTone = ms <= 0 && lossPct <= 0 ? 'idle'
      : lossPct >= FORWARD_DOWN_LOSS ? 'down'
      : lossPct >= FORWARD_WARN_LOSS || ms >= FORWARD_SLOW_MS ? 'warn'
      : 'ok'
    const time = clock(point.ts * 1000)
    const label = tone === 'idle' ? `${time} · 无数据` : `${time} · ${Math.round(ms)} ms · 丢包 ${lossPct.toFixed(1)}%`
    return { ts: point.ts, tone, label }
  })
}

// 编码与上游 4cf4ae7 的类型注释一致：o 正常、d 降级、b 中断、n 无数据；不认识的字符按无数据
const CELL_TONE: Record<string, CellTone> = { o: 'ok', d: 'warn', b: 'down', n: 'idle' }
const CELL_LABEL: Record<CellTone, string> = { ok: '正常', warn: '降级', down: '中断', idle: '无数据' }
const DAY_MS = 24 * 3600 * 1000

/**
 * 近 24 小时状态条（主控 v0.5.6-beta.6 起的 cells）：每个字符一格、按时间先后排列，最后一格是当前。
 * 主控不下发时返回 null。
 */
export function availabilityCells(chain: ForwardChainData, now = Date.now()): { key: number; tone: CellTone; label: string }[] | null {
  const cells = chain.cells
  if (typeof cells !== 'string' || !cells.length) return null
  const span = DAY_MS / cells.length
  return [...cells].map((char, index) => {
    const tone = CELL_TONE[char] ?? 'idle'
    const end = now - (cells.length - 1 - index) * span
    return { key: index, tone, label: `约 ${clock(end - span)}–${clock(end)} · ${CELL_LABEL[tone]}` }
  })
}

/** 近 24 小时可用率（百分比）；主控下发 0–1，未下发返回 null。 */
export function availabilityPct(chain: ForwardChainData): number | null {
  const value = chain.availability_24h
  if (!finite(value) || value < 0) return null
  return Math.min(100, value <= 1 ? value * 100 : value)
}

/** 可用率文字：满格写 100%，接近满格保留两位小数，免得 99.96% 被四舍五入成 100%。 */
export function formatAvailability(pct: number): string {
  if (pct >= 100) return '100%'
  if (pct >= 99) return `${(Math.floor(pct * 100) / 100).toFixed(2)}%`
  return `${(Math.floor(pct * 10) / 10).toFixed(1)}%`
}

export function formatJitter(ms: number | null | undefined): string | null {
  if (!finite(ms) || ms < 0) return null
  return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`
}

/** 入口在这条链上的实时上下行（byte/s，主控 v0.5.6-beta.6 起）；未下发返回 null。 */
export function chainLiveSpeed(chain: ForwardChainData): { up: number; down: number; total: number } | null {
  if (!finite(chain.speed_up) && !finite(chain.speed_down)) return null
  const up = finite(chain.speed_up) && chain.speed_up > 0 ? chain.speed_up : 0
  const down = finite(chain.speed_down) && chain.speed_down > 0 ? chain.speed_down : 0
  return { up, down, total: up + down }
}

/**
 * 主控接口只下发按顺序排列的组，不含选路结构：连续两个以上中转组既可能是串联，也可能是
 * 「选路段」里的多条并行路线（例如入口直连 / 经组 3 / 经组 4 按最低延迟择一）。
 */
export function mayHaveRouteSelection(chain: ForwardChainData): boolean {
  if (chain.routes?.length) return false // 新版主控已下发选路结构
  let run = 0
  for (const group of chain.groups) {
    run = group.role === 'mid' ? run + 1 : 0
    if (run >= 2) return true
  }
  return false
}

// 与上游 Premium 转发页（c6839d2）同一组策略名
const POLICY_LABEL: Record<string, string> = { lowest_latency: '最低延迟优先', failover: '按顺序故障转移', weighted: '按权重分流' }

/**
 * 选路段（主控 v0.5.6-beta.4 起，#1136）：groups[route_hop] 之后分叉成多条路，汇合到下一组。
 * 返回分叉位置、各条路（含状态色）与策略说明；没有选路段或位置不合法时返回 null。
 */
export function routeFork(chain: ForwardChainData) {
  const routes = chain.routes
  const hop = chain.route_hop
  if (!routes?.length || !finite(hop) || hop < 0 || hop >= chain.groups.length - 1) return null
  const policy = [
    chain.route_policy ? POLICY_LABEL[chain.route_policy] ?? chain.route_policy : '',
    finite(chain.failover_ms) && chain.failover_ms > 0 ? `故障转移 ${chain.failover_ms} ms` : '',
  ].filter(Boolean).join(' · ')
  return {
    hop,
    policy,
    routes: routes.map((route) => ({
      ...route,
      tone: (finite(route.loss_pct) && route.loss_pct >= FORWARD_DOWN_LOSS ? 'down' : latencyTone(route.latency_ms)) as HopTone,
    })),
  }
}

export interface HopMatrixCell { ms: number | null; loss: number; tone: HopTone }
export interface HopMatrix {
  from: string
  to: string
  targets: string[]
  rows: Array<{ name: string; cells: Array<HopMatrixCell | null> }>
}

/**
 * 逐台延迟矩阵（主控 v0.6.2 起的 server.ups）：每一跳一张表，行是本组每台，列是下一组每台。
 * 下一组只有一台时与每台自己的 to_next_ms 重复，不出表；主控没开矩阵开关时返回空数组。
 */
export function hopMatrices(chain: ForwardChainData): HopMatrix[] {
  const result: HopMatrix[] = []
  chain.groups.forEach((group, index) => {
    const targets: string[] = []
    for (const server of group.servers) {
      for (const up of server.ups || []) if (up?.name && !targets.includes(up.name)) targets.push(up.name)
    }
    if (targets.length < 2) return
    result.push({
      from: group.name,
      to: chain.groups[index + 1]?.name || '下一组',
      targets,
      rows: group.servers.map((server) => ({
        name: server.name,
        cells: targets.map((target) => {
          const up = server.ups?.find((item) => item.name === target)
          if (!up) return null
          const lossPct = finite(up.loss_pct) ? up.loss_pct : 0
          const down = up.healthy === false || lossPct >= FORWARD_DOWN_LOSS
          return { ms: up.ms, loss: lossPct, tone: down ? 'down' : latencyTone(up.ms ?? undefined) }
        }),
      })),
    })
  })
  return result
}

export type FlowLevel = 0 | 1 | 2 | 3

/** 按一组服务器的实时上下行合计（主控下发为 byte/s，按 bit/s 分档）划分连线流动档位。 */
export function flowLevel(bytesPerSecond: number): FlowLevel {
  const bps = bytesPerSecond * 8
  if (!finite(bps) || bps < 50_000) return 0
  if (bps < 1_000_000) return 1
  if (bps < 20_000_000) return 2
  return 3
}

/**
 * 连线光点流动一轮的秒数：延迟越低越快，按档位取值（与延迟色阶同一组界线）。
 * 不随毫秒连续变化：快照每 3 秒刷新，时长一变浏览器就按新时长重算进度，光点会跳一下。
 */
export function flowDuration(ms: number | undefined): number {
  if (!finite(ms) || ms <= 0) return 2.4
  if (ms < 30) return 1
  if (ms < 80) return 1.6
  if (ms < FORWARD_SLOW_MS) return 2.4
  return 3.2
}
