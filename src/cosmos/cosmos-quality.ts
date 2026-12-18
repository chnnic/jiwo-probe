// 深空星海主题「网络质量」页的数据整理：把各台服务器的延迟目标排成「节点 × 线路」矩阵。
// 页面照 Obsidian Cosmos 的 NetworkQualityPage（来源说明见 NOTICE.md）；数据全部来自主控快照里
// 每台服务器的 ping 字段（各目标的当前值加近 1 小时分桶），没有另外的接口。
import type { ProbeBucket, ProbePingSeries, ProbeServer } from '../types'
import { aggregatePingGroup, isIpv6Ping, isPingAverage, pingScope, pingTargetKey, primaryPing } from '../ping-groups.ts'
import { latencyStats, latencyTone, ribbonGrade } from './cosmos-model.ts'

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const valid = (value: unknown): value is number => finite(value) && value >= 0

export type QualityGroupBy = 'isp' | 'target'
export type QualityScope = 'telecom' | 'unicom' | 'mobile' | 'intl' | 'v6' | 'other'
export interface QualityColumn { id: string; name: string; kind: QualityGroupBy; scope: QualityScope }
/** 一格读数：ms 没有而 timeout 为真是探测超时；整格没有数据时这一格不存在 */
export interface QualityReading { ms?: number; loss?: number; timeout: boolean }
export type QualityTone = 'good' | 'warn' | 'bad' | 'muted'
export type QualityGrade = 'missing' | 'good' | 'warn' | 'bad'

const SCOPE_ORDER: QualityScope[] = ['telecom', 'unicom', 'mobile', 'intl', 'v6', 'other']
const SCOPE_NAMES: Record<QualityScope, string> = { telecom: '电信', unicom: '联通', mobile: '移动', intl: '海外', v6: 'IPv6', other: '其他' }

/** 一条线路归到哪一组：IPv6 目标单独一组（只有部分服务器开了，和 IPv4 不可比） */
export function qualityScope(series: Pick<ProbePingSeries, 'key' | 'label' | 'isp'>): QualityScope {
  if (isIpv6Ping(series)) return 'v6'
  const isp = series.isp?.trim().toLowerCase()
  if (isp === 'telecom' || isp === 'unicom' || isp === 'mobile') return isp
  if (/电信/.test(series.label)) return 'telecom'
  if (/联通/.test(series.label)) return 'unicom'
  if (/移动/.test(series.label)) return 'mobile'
  return pingScope(series as ProbePingSeries) === 'intl' ? 'intl' : 'other'
}

const linesOf = (server: Pick<ProbeServer, 'ping'>) => (server.ping || []).filter((item) => !isPingAverage(item.key || ''))

/**
 * 矩阵的列。按运营商合并：电信 / 联通 / 移动 / 海外 / IPv6 / 其他，只出现有服务器在测的组；
 * 按探测点展开：每个探测点一列，同组的挨在一起、组内按首次出现的顺序；在测的服务器多的组排前面
 * （只有少数服务器在测的探测点排在前面的话，矩阵开头几列大半是空的）。
 */
export function qualityColumns(servers: readonly Pick<ProbeServer, 'ping'>[], groupBy: QualityGroupBy): QualityColumn[] {
  const targets = new Map<string, QualityColumn>()
  const counts = new Map<string, number>()
  const scopes = new Set<QualityScope>()
  for (const server of servers) for (const line of linesOf(server)) {
    const scope = qualityScope(line)
    scopes.add(scope)
    const id = pingTargetKey(line)
    if (!targets.has(id)) targets.set(id, { id, name: line.label, kind: 'target', scope })
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  if (groupBy === 'isp') return SCOPE_ORDER.filter((scope) => scopes.has(scope)).map((scope) => ({ id: scope, name: SCOPE_NAMES[scope], kind: 'isp', scope }))
  const coverage = new Map<QualityScope, number>()
  for (const column of targets.values()) coverage.set(column.scope, Math.max(coverage.get(column.scope) || 0, counts.get(column.id) || 0))
  const rank = (scope: QualityScope) => -(coverage.get(scope) || 0) * SCOPE_ORDER.length + SCOPE_ORDER.indexOf(scope)
  return [...targets.values()].sort((a, b) => rank(a.scope) - rank(b.scope))
}

export interface QualityNode {
  index: number
  server: ProbeServer
  /** 综合：IPv4 目标的平均（和首页卡片的「综合」同一口径） */
  overall: ProbePingSeries
  /** 各列的线路；按运营商合并时是这一组目标的平均 */
  series: Map<string, ProbePingSeries>
  /** 这台服务器在测的全部探测点 */
  lines: ProbePingSeries[]
}

/** 有延迟目标的服务器才进矩阵；index 是它在主控列表里的位置 */
export function qualityNodes(servers: readonly ProbeServer[], groupBy: QualityGroupBy): QualityNode[] {
  return servers.flatMap((server, index) => {
    const lines = linesOf(server)
    if (!lines.length) return []
    const series = new Map<string, ProbePingSeries>()
    if (groupBy === 'target') for (const line of lines) series.set(pingTargetKey(line), line)
    else for (const scope of SCOPE_ORDER) {
      const group = lines.filter((line) => qualityScope(line) === scope)
      if (group.length) series.set(scope, aggregatePingGroup(group, scope, SCOPE_NAMES[scope]))
    }
    return [{ index, server, overall: aggregatePingGroup(primaryPing(lines), '__avg__', '综合'), series, lines }]
  })
}

/** 矩阵里共有多少个时段：各线路分桶数的最大值（主控给近 1 小时、每 5 分钟一格，共 12 格） */
export function qualitySlots(nodes: readonly QualityNode[]): number {
  return Math.max(0, ...nodes.flatMap((node) => node.lines.map((line) => line.buckets?.length || 0)))
}

/** 第 slot 个时段（0 最旧）对应这条线路的哪一格：各线路按最近一格对齐 */
function bucketAt(series: ProbePingSeries, slot: number, slots: number): ProbeBucket | undefined {
  const buckets = series.buckets || []
  return buckets[buckets.length - slots + slot]
}

/** 一条线路的读数：slot 为 null 取当前值，否则取那个时段的分桶 */
export function qualityReading(series: ProbePingSeries | undefined, slot: number | null, slots: number): QualityReading | undefined {
  if (!series) return undefined
  const ms = slot === null ? series.current_ms : bucketAt(series, slot, slots)?.ms
  const loss = slot === null ? series.loss_pct : bucketAt(series, slot, slots)?.loss
  if (!finite(ms) && !finite(loss)) return undefined
  // 延迟和丢包都是 -1：这一格没有样本
  if (!valid(ms) && !valid(loss)) return undefined
  return { ms: valid(ms) ? ms : undefined, loss: valid(loss) ? loss : undefined, timeout: !valid(ms) }
}

/** 读数的颜色：超时或丢包 ≥10% 为差，丢包 ≥3% 至少偏高，其余按延迟档位 */
export function readingTone(reading: QualityReading | undefined): QualityTone {
  if (!reading) return 'muted'
  if (reading.timeout || (reading.loss ?? 0) >= 10) return 'bad'
  const tone = latencyTone(reading.ms)
  if (tone === 'bad') return 'bad'
  return (reading.loss ?? 0) >= 3 || tone === 'warn' ? 'warn' : tone
}

/** 节点一行的质量走势：综合线路各时段的档位，不足的时段在前面补空 */
export function nodeHealth(node: QualityNode, slots: number): QualityGrade[] {
  return Array.from({ length: slots }, (_, slot) => {
    const grade = ribbonGrade(bucketAt(node.overall, slot, slots))
    return grade === 'mild' ? 'good' : grade
  })
}

/** 最近一次偏高或异常在第几个时段；没有为 -1 */
export const lastIssueSlot = (health: readonly QualityGrade[]) => health.reduce((last, grade, slot) => grade === 'warn' || grade === 'bad' ? slot : last, -1)

/** 这台节点在这个时段有没有线路偏高或异常（综合或任一列） */
export function nodeHasIssue(node: QualityNode, slot: number | null, slots: number): boolean {
  const flagged = (series: ProbePingSeries) => { const tone = readingTone(qualityReading(series, slot, slots)); return tone === 'warn' || tone === 'bad' }
  return flagged(node.overall) || node.lines.some(flagged)
}

/** 综合线路近 1 小时的抖动（相邻分桶延迟差的平均） */
export const nodeJitter = (node: QualityNode) => latencyStats(node.overall.buckets || []).jitter

export interface QualitySummary { total: number; online: number; monitored: number; lineCount: number; issueLineCount: number }

/** 页头的汇总：在线台数、有延迟监控的台数、线路数（节点 × 探测点）和其中偏高或异常的条数 */
export function qualitySummary(servers: readonly ProbeServer[], nodes: readonly QualityNode[], slot: number | null, slots: number): QualitySummary {
  let lineCount = 0, issueLineCount = 0
  for (const node of nodes) for (const line of node.lines) {
    lineCount++
    const tone = readingTone(qualityReading(line, slot, slots))
    if (tone === 'warn' || tone === 'bad') issueLineCount++
  }
  return { total: servers.length, online: servers.filter((server) => server.online).length, monitored: nodes.length, lineCount, issueLineCount }
}

export type FleetState = 'no-data' | 'ok' | 'warn' | 'bad'
export interface FleetBucket { state: FleetState; nodes: number; baselineMs?: number; lossCount: number; slowCount: number }
export const FLEET_STATE_LABELS: Record<FleetState, string> = { 'no-data': '该时段暂无探测样本', ok: '该时段探测正常', warn: '部分节点异常', bad: '大面积异常' }

const median = (values: number[]) => {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * 全网健康走势：每个时段看在线节点的综合线路。
 * 离线节点不算（那是节点掉线，不是线路质量）；偏高或异常的节点达到 5%（至少 1 台）为「部分节点异常」，
 * 异常的节点达到 20% 为「大面积异常」。基线是各节点延迟的中位数。
 */
export function fleetTrend(nodes: readonly QualityNode[], slots: number): FleetBucket[] {
  const online = nodes.filter((node) => node.server.online)
  return Array.from({ length: slots }, (_, slot) => {
    const ms: number[] = []
    let count = 0, issue = 0, bad = 0, lossCount = 0, slowCount = 0
    for (const node of online) {
      const bucket = bucketAt(node.overall, slot, slots)
      const grade = ribbonGrade(bucket)
      if (grade === 'missing' || !bucket) continue
      count++
      if (valid(bucket.ms)) ms.push(bucket.ms)
      if (grade === 'warn' || grade === 'bad') issue++
      if (grade === 'bad') bad++
      if (valid(bucket.loss) && bucket.loss >= 3) lossCount++
      if (!valid(bucket.ms) || bucket.ms >= 200) slowCount++
    }
    const state: FleetState = !count ? 'no-data' : bad >= Math.max(1, Math.ceil(count * 0.2)) ? 'bad' : issue >= Math.max(1, Math.ceil(count * 0.05)) ? 'warn' : 'ok'
    return { state, nodes: count, baselineMs: median(ms), lossCount, slowCount }
  })
}

export type QualitySort = { by: 'overall' | 'jitter' | 'lastIssue'; dir: 'asc' | 'desc' } | { by: 'column'; id: string; dir: 'asc' | 'desc' }

/** 排序：没有读数的排最后，超时排在有读数的后面；不排序时保持主控的顺序 */
export function sortQualityNodes(nodes: readonly QualityNode[], sort: QualitySort | undefined, slot: number | null, slots: number): QualityNode[] {
  if (!sort) return [...nodes]
  const value = (node: QualityNode): number | undefined => {
    if (sort.by === 'jitter') return nodeJitter(node)
    if (sort.by === 'lastIssue') { const last = lastIssueSlot(nodeHealth(node, slots)); return last < 0 ? undefined : last }
    const reading = qualityReading(sort.by === 'column' ? node.series.get(sort.id) : node.overall, slot, slots)
    return !reading ? undefined : reading.timeout ? Number.MAX_SAFE_INTEGER : reading.ms
  }
  const direction = sort.dir === 'asc' ? 1 : -1
  return nodes.map((node) => ({ node, value: value(node) })).sort((a, b) => {
    if (a.value === undefined || b.value === undefined) return a.value === b.value ? a.node.index - b.node.index : a.value === undefined ? 1 : -1
    return (a.value - b.value) * direction || a.node.index - b.node.index
  }).map((item) => item.node)
}

/** 搜索：节点名、地区、服务商，或它在测的探测点名称 */
export function filterQualityNodes(nodes: readonly QualityNode[], query: string, issuesOnly: boolean, slot: number | null, slots: number): QualityNode[] {
  const needle = query.trim().toLowerCase()
  return nodes.filter((node) => {
    if (issuesOnly && !nodeHasIssue(node, slot, slots)) return false
    if (!needle) return true
    const { server } = node
    return [server.name, server.region, server.region_name, server.provider_name, ...node.lines.map((line) => line.label)].some((text) => typeof text === 'string' && text.toLowerCase().includes(needle))
  })
}

/** 时段的说法：主控不给各格的时间，按「每格 5 分钟、最后一格是最近」来算 */
export function slotLabel(slot: number, slots: number, bucketMin = 5): string {
  const ago = (slots - 1 - slot) * bucketMin
  return ago <= 0 ? `最近 ${bucketMin} 分钟` : `${ago}～${ago + bucketMin} 分钟前`
}
