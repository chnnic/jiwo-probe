// 星澜大屏只读取主控已有的快照。每一行保留原始下标，排序后点开仍是同一台服务器。
import type { ProbePayload, ProbePingSeries, ProbeServer } from '../types'
import { cpuPct, dskPct, expiryBrief, lossTone, ramPct } from '../cosmos/cosmos-model.ts'
import { qualityReading } from '../cosmos/cosmos-quality.ts'
import { billableTraffic, dailyTrafficRows } from '../traffic-display.ts'
import { expiryTimestamp } from '../renewal.ts'
import { isPingAverage, primaryPing } from '../ping-groups.ts'
import { PROBE_ALERT_PCT } from '../probe-overview.ts'

export const boardLabels = {
  speed: '实时带宽', quota: '流量预警', loss: '线路丢包',
  connections: '连接异动', expiry: '到期提醒', resources: '资源压力',
}
export type Board = keyof typeof boardLabels
export type Tone = 'normal' | 'warn' | 'bad'
export type Resource = 'CPU' | '内存' | '硬盘'
type Connection = {
  kind: 'connections'; protocol: 'TCP' | 'UDP'; baseline?: number; multiple?: number
  history: (number | null)[]
}
type Metric =
  | { kind: 'speed' }
  | { kind: 'quota'; remaining: number; estimate?: number; beforeReset: boolean }
  | { kind: 'loss'; target: ProbePingSeries; line: number; timeout: boolean; latency?: number }
  | Connection
  | { kind: 'expiry'; days: number }
  | { kind: 'resources'; resource: Resource }

export type Reading = Metric & { index: number; value: number; tone: Tone }
export type Boards = Record<Board, Reading[]>
const DAY = 86400000
const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
export const mean = (values: (number | undefined)[]) => {
  const rows = values.filter(valid)
  return rows.length ? rows.reduce((sum, n) => sum + n, 0) / rows.length : undefined
}

export function resourceValues(server: ProbeServer): [Resource, number | undefined][] {
  return [
    ['CPU', valid(server.cpu_pct) ? cpuPct(server) : undefined],
    ['内存', valid(server.mem_used) ? ramPct(server) : undefined],
    ['硬盘', valid(server.disk_used) ? dskPct(server) : undefined],
  ]
}

type Pressure = { name?: string; resource: Resource; since: number; last: number }
export type PressureHistory = Map<number, Pressure>

// 从打开总览以来连续收到的高占用快照。两帧相隔超过 15 秒、离线、资源或节点变化都重新计时。
export function observePressure(previous: PressureHistory, rows: Reading[], servers: ProbeServer[], at?: number): PressureHistory {
  const next: PressureHistory = new Map()
  if (at !== undefined) {
    for (const row of rows) {
      if (row.kind !== 'resources' || row.tone !== 'bad') continue
      const { resource, index } = row
      const name = servers[index].name
      const last = previous.get(index)
      const same = last && last.name === name && last.resource === resource && at >= last.last && at - last.last <= 15_000
      next.set(index, { name, resource, since: same ? last.since : at, last: at })
    }
  }
  return !previous.size && !next.size ? previous : next
}

// 每日原始流量只有在整机双向计费、无校正时才和已用量可比。跳过今天和不完整的历史。
function quotaEstimate(server: ProbeServer, remaining: number, now: number) {
  if (server.traffic_source !== 'system' || server.traffic_stats_mode !== 'both' || server.traffic_adjustment ||
    server.traffic_used_estimated || server.daily_traffic_estimated || !server.period_start || !server.period_end ||
    server.traffic_used_scope !== 'configured_period') return
  const today = new Date(now)
  // 用本地日历取日界，再用 UTC 比较日期差，避免夏令时影响连续性。
  const date = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const reset = new Date(server.period_end.slice(0, 10) + 'T00:00:00').getTime()
  if (!(reset > now)) return
  const rows = dailyTrafficRows(server, 'period').filter(row => Date.parse(row.date) < date).slice(-7)
  const totals: number[] = []
  for (const row of rows.reverse()) {
    if (Date.parse(row.date) !== date - (totals.length + 1) * DAY || !valid(row.total)) break
    totals.push(row.total)
  }
  if (totals.length < 3) return
  const average = mean(totals)
  if (!average) return
  const days = remaining / average
  return { estimate: Math.ceil(days), beforeReset: now + days * DAY < reset }
}

export function quotaReading(server: ProbeServer, index: number, now: number): Reading | undefined {
  const used = billableTraffic(server), limit = server.traffic_limit
  if (!valid(used) || !valid(limit) || !limit) return
  const value = used / limit * 100
  const remaining = Math.max(0, limit - used)
  const forecast = remaining > 0 ? quotaEstimate(server, remaining, now) : undefined
  const beforeReset = !!forecast?.beforeReset
  const tone = value >= 100 || (beforeReset && forecast.estimate <= 3) ? 'bad'
    : beforeReset || (value >= 80 && !forecast) ? 'warn' : 'normal'
  return { kind: 'quota', index, value, remaining, tone, beforeReset, estimate: forecast?.estimate }
}

// 连接数和 UDP socket 分开计算。用中位数降低短暂峰值对基准的干扰，避免小基数放大误报。
function connectionReading(server: ProbeServer, index: number, protocol: 'TCP' | 'UDP'): Reading | undefined {
  const tcp = protocol === 'TCP'
  const value = tcp ? server.tcp_connections : server.udp_connections
  if (!valid(value)) return
  const history = (server.conn_history?.[tcp ? 'tcp' : 'udp'] ?? []).slice(-12)
  const samples = history.filter(valid).sort((a, b) => a - b)
  const mid = Math.floor(samples.length / 2)
  const baseline = samples.length < 4 ? undefined : samples.length % 2 ? samples[mid] : (samples[mid] + samples[mid - 1]) / 2
  const multiple = baseline ? value / baseline : undefined
  let tone: Tone = 'normal'
  if (baseline !== undefined && value - baseline >= 20 && value >= baseline * 2) {
    tone = value - baseline >= 50 && value >= baseline * 4 ? 'bad' : 'warn'
  }
  return { kind: 'connections', index, value, protocol, history, baseline, multiple, tone }
}

// 小基数的成倍涨幅不应盖过大规模增长。先分告警级别，再比较相对增幅。
function growth(row: Connection & { value: number }) {
  return row.baseline === undefined ? 0 : Math.max(0, row.value - row.baseline) / Math.max(20, row.baseline)
}

// 丢包榜只按丢包和超时着色。高延迟单独在延迟矩阵中判断。
export function lossGrade(reading: ReturnType<typeof qualityReading>) {
  if (reading?.timeout) return 'bad'
  const grade = lossTone(reading?.loss)
  return grade === 'mild' || grade === 'zero' ? 'good' : grade
}

const severity = { bad: 2, warn: 1, normal: 0 }
function rank(a: Reading, b: Reading) {
  const diff = severity[b.tone] - severity[a.tone]
  if (diff) return diff
  if (a.kind === 'expiry') return a.value - b.value
  if (a.kind === 'quota' && b.kind === 'quota' && (a.beforeReset || b.beforeReset)) {
    return Number(b.value >= 100) - Number(a.value >= 100) || Number(b.beforeReset) - Number(a.beforeReset) ||
      (a.estimate ?? Infinity) - (b.estimate ?? Infinity) || b.value - a.value
  }
  if (a.kind === 'connections' && b.kind === 'connections') {
    return growth(b) - growth(a) || b.value - a.value
  }
  if (a.kind === 'loss' && b.kind === 'loss') {
    return Number(b.timeout) - Number(a.timeout) || b.value - a.value || (b.latency ?? 0) - (a.latency ?? 0)
  }
  return b.value - a.value
}

export function buildBoards(data: ProbePayload, now: number): Boards {
  const boards: Boards = { speed: [], quota: [], loss: [], connections: [], expiry: [], resources: [] }
  for (const [index, server] of (data.servers ?? []).entries()) {
    // 离线机器仍会到期，额度也不会因为离线而消失。
    const at = expiryTimestamp(server)
    if (at !== undefined && data.show_renewal_timeline !== false) {
      const days = Math.ceil((at - now) / DAY)
      boards.expiry.push({ kind: 'expiry', index, value: at, days, tone: expiryBrief(server, now)?.tone ?? 'normal' })
    }
    if (data.show_traffic_quota !== false) {
      const quota = quotaReading(server, index, now)
      if (quota) boards.quota.push(quota)
    }
    if (!server.online) continue
    if (data.show_traffic_hotspots !== false && (valid(server.upload_speed) || valid(server.download_speed))) {
      const value = (valid(server.upload_speed) ? server.upload_speed : 0) + (valid(server.download_speed) ? server.download_speed : 0)
      boards.speed.push({ kind: 'speed', index, value, tone: 'normal' })
    }
    // 逐条线路排，保留同一节点的不同目标，避免被全网平均数掩盖。
    for (const [line, target] of (server.ping ?? []).entries()) {
      if (isPingAverage(target.key || '')) continue
      const reading = qualityReading(target, null, 0)
      if (reading?.loss === undefined) continue
      const grade = lossGrade(reading)
      boards.loss.push({ kind: 'loss', index, target, line, value: reading.loss, latency: reading.ms, timeout: reading.timeout,
        tone: grade === 'bad' || grade === 'warn' ? grade : 'normal' })
    }
    const connections = [connectionReading(server, index, 'TCP'), connectionReading(server, index, 'UDP')]
      .filter((item): item is Reading => !!item).sort(rank)
    if (connections.length) boards.connections.push(connections[0])
    if (data.show_resource_heatmap !== false) {
      const [resource, value] = resourceValues(server).sort((a, b) => (b[1] ?? -1) - (a[1] ?? -1))[0]
      if (valid(value)) boards.resources.push({ kind: 'resources', index, resource, value,
        tone: value >= PROBE_ALERT_PCT ? 'bad' : value >= 80 ? 'warn' : 'normal' })
    }
  }
  for (const rows of Object.values(boards)) rows.sort(rank)
  return boards
}

// 与卡片一致，优先用 IPv4 目标。各台历史长度不同，按最近的五分钟对齐，缺样不当成 0。
export function fleetPing(servers: ProbeServer[]) {
  const lines = servers.filter(s => s.online).flatMap(s => primaryPing(s.ping?.filter(line => !isPingAverage(line.key || ''))))
  const slots = Math.min(12, lines.reduce((n, line) => Math.max(n, line.buckets?.length ?? 0), 0))
  const point = (offset: number | null) => {
    const readings = lines.map(line => qualityReading(line, offset, slots))
    return { latency: mean(readings.map(r => r?.ms)), loss: mean(readings.map(r => r?.loss)) }
  }
  return { ...point(null), history: Array.from({ length: slots }, (_, i) => point(i)) }
}

// 走势沿用每日原始上下行，排除主控从累计值倒推的日流量。
export function dailyFlow(servers: ProbeServer[]) {
  const points = new Map<number, { t: number; up: number; down: number }>()
  for (const server of servers) {
    if (server.daily_traffic_estimated) continue
    for (const row of dailyTrafficRows(server, 'recent7')) {
      const t = Date.parse(row.date + 'T12:00:00')
      if (!Number.isFinite(t) || !valid(row.uplink) || !valid(row.downlink)) continue
      const point = points.get(t) ?? { t, up: 0, down: 0 }
      point.up += row.uplink
      point.down += row.downlink
      points.set(t, point)
    }
  }
  return [...points.values()].sort((a, b) => a.t - b.t).slice(-7)
}
