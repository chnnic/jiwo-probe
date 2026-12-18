// 深空星海主题的数据整理：总览、地区、需关注的节点、筛选排序、延迟档位。
// 界面移植自 Obsidian Cosmos（来源说明见 NOTICE.md），数据全部来自本站已有的主控快照字段。
import type { ProbeBucket, ProbeServer } from '../types'
import { logicalCpus, probeRegion } from '../server-format.ts'
import { globeCountryCode } from '../globe-regions.ts'
import { countryCodeToFlag, FLAG_OPTIONS } from '../country-flag.ts'
import { PROBE_ALERT_PCT, dailyTrafficTotals, diskPct, memPct, serverPing, sortProbeServers, type ProbeSortKey } from '../probe-overview.ts'
import { expiryTimestamp } from '../renewal.ts'

const COUNTRY_NAMES = new Map(FLAG_OPTIONS.map(({ code, label }) => [code, label]))
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const clampPct = (value: number | undefined) => value === undefined ? undefined : Math.max(0, Math.min(100, value))

export type CosmosTone = 'good' | 'warn' | 'bad'
/** 资源条的配色档：正常时 CPU 金、内存蓝、硬盘紫；80% 起橙、90% 起红 */
export type CosmosBarTone = 'gold' | 'ice' | 'nebula' | 'warn' | 'bad'
/** 资源占用偏高的阈值（上游的口径：80% 起提醒，90% 起告警） */
export const COSMOS_WARN_PCT = 80

export const cpuPct = (server: Pick<ProbeServer, 'cpu_pct'>) => finite(server.cpu_pct) ? clampPct(server.cpu_pct) : undefined
export const ramPct = (server: Pick<ProbeServer, 'mem_used' | 'mem_total'>) => clampPct(memPct(server as ProbeServer))
export const dskPct = (server: Pick<ProbeServer, 'disk_used' | 'disk_total'>) => clampPct(diskPct(server as ProbeServer))
export const quotaPct = (server: Pick<ProbeServer, 'traffic_used' | 'traffic_limit'>) =>
  finite(server.traffic_used) && finite(server.traffic_limit) && server.traffic_limit > 0 ? clampPct(server.traffic_used / server.traffic_limit * 100) : undefined

export function loadTone(percent: number | undefined): CosmosTone {
  if (percent === undefined) return 'good'
  return percent >= PROBE_ALERT_PCT ? 'bad' : percent >= COSMOS_WARN_PCT ? 'warn' : 'good'
}

export function barTone(percent: number | undefined, normal: 'gold' | 'ice' | 'nebula'): CosmosBarTone {
  const tone = loadTone(percent)
  return tone === 'good' ? normal : tone
}

/** 延迟档位：200ms 起偏高，400ms 起差；没有数据或超时为 muted */
export function latencyTone(ms: number | undefined): CosmosTone | 'muted' {
  if (!finite(ms) || ms < 0) return 'muted'
  return ms >= 400 ? 'bad' : ms >= 200 ? 'warn' : 'good'
}

/** 丢包档位：0.1% 起轻微，3% 起偏高，10% 起差 */
export function lossTone(loss: number | undefined): 'zero' | 'mild' | 'warn' | 'bad' | 'muted' {
  if (!finite(loss) || loss < 0) return 'muted'
  return loss >= 10 ? 'bad' : loss >= 3 ? 'warn' : loss >= 0.1 ? 'mild' : 'zero'
}

/** 状态带的一格：整格没数据为 missing；只有延迟没回（超时）为 bad */
export function ribbonGrade(bucket: ProbeBucket | undefined): 'missing' | 'good' | 'mild' | 'warn' | 'bad' {
  if (!bucket) return 'missing'
  const ms = finite(bucket.ms) && bucket.ms >= 0 ? bucket.ms : undefined
  const loss = finite(bucket.loss) && bucket.loss >= 0 ? bucket.loss : undefined
  if (ms === undefined && loss === undefined) return 'missing'
  if (ms === undefined) return 'bad'
  if ((loss ?? 0) >= 10 || ms >= 400) return 'bad'
  if ((loss ?? 0) >= 3 || ms >= 200) return 'warn'
  return (loss ?? 0) >= 0.1 ? 'mild' : 'good'
}

export function serverCountry(server: Pick<ProbeServer, 'region' | 'region_country'>): string {
  return globeCountryCode(probeRegion(server)) || globeCountryCode(server.region_country || '')
}

export const countryName = (code: string) => COUNTRY_NAMES.get(code) || code

// ---- 总览 ------------------------------------------------------------------

export interface CosmosOverview {
  total: number
  online: number
  offline: number
  onlinePct: number
  /** 在线服务器近 1 小时延迟的平均（各台先取自己的平均，见 probe-overview 的 serverPing） */
  latencyMs?: number
  cpuAvg?: number
  cpuHigh: number
  memAvg?: number
  memHigh: number
  /** 今天的流量合计；没有日流量数据时为 undefined */
  todayTraffic?: number
  /** 各台本期已用流量合计 */
  periodUsed: number
  speedIn: number
  speedOut: number
}

export function cosmosOverview(servers: ProbeServer[]): CosmosOverview {
  const online = servers.filter((server) => server.online)
  const average = (values: Array<number | undefined>) => {
    const valid = values.filter(finite)
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : undefined
  }
  const cpu = online.map(cpuPct), mem = online.map(ramPct)
  const today = dailyTrafficTotals(servers, 1)[0]
  return {
    total: servers.length,
    online: online.length,
    offline: servers.length - online.length,
    onlinePct: servers.length ? Math.round(online.length / servers.length * 100) : 0,
    latencyMs: average(online.map((server) => serverPing(server).latency)),
    cpuAvg: average(cpu),
    cpuHigh: cpu.filter((value) => (value ?? 0) >= COSMOS_WARN_PCT).length,
    memAvg: average(mem),
    memHigh: mem.filter((value) => (value ?? 0) >= COSMOS_WARN_PCT).length,
    todayTraffic: today?.total,
    periodUsed: servers.reduce((sum, server) => sum + Math.max(0, server.traffic_used ?? server.traffic_used_total ?? 0), 0),
    speedIn: online.reduce((sum, server) => sum + Math.max(0, server.download_speed || 0), 0),
    speedOut: online.reduce((sum, server) => sum + Math.max(0, server.upload_speed || 0), 0),
  }
}

// ---- 地区 ------------------------------------------------------------------

export interface CosmosRegion {
  /** 两位国家代码 */
  key: string
  label: string
  flag: string
  total: number
  online: number
  inSpeed: number
  outSpeed: number
}

/** 按国家代码归并，台数多的在前；地区认不出的服务器不进地区列表 */
export function cosmosRegions(servers: ProbeServer[]): CosmosRegion[] {
  const regions = new Map<string, CosmosRegion>()
  for (const server of servers) {
    const key = serverCountry(server)
    if (!key) continue
    const region = regions.get(key) || { key, label: countryName(key), flag: countryCodeToFlag(key), total: 0, online: 0, inSpeed: 0, outSpeed: 0 }
    region.total++
    if (server.online) {
      region.online++
      region.inSpeed += Math.max(0, server.download_speed || 0)
      region.outSpeed += Math.max(0, server.upload_speed || 0)
    }
    regions.set(key, region)
  }
  return [...regions.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key))
}

// ---- 大洲分组（工具栏的分组胶囊）--------------------------------------------

export type CosmosContinent = 'AS' | 'EU' | 'NA' | 'SA' | 'OC' | 'AF'
export type CosmosGroupKey = 'all' | CosmosContinent | 'none'
const CONTINENTS: { key: CosmosContinent; label: string; codes: string }[] = [
  { key: 'AS', label: '亚洲', codes: 'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE' },
  { key: 'EU', label: '欧洲', codes: 'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK' },
  { key: 'NA', label: '北美洲', codes: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI' },
  { key: 'SA', label: '南美洲', codes: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE' },
  { key: 'OC', label: '大洋洲', codes: 'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS' },
  { key: 'AF', label: '非洲', codes: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW' },
]
const CONTINENT_OF = new Map(CONTINENTS.flatMap((item) => item.codes.split(' ').map((code) => [code, item.key] as [string, CosmosContinent])))

export const continentOf = (code: string): CosmosContinent | undefined => CONTINENT_OF.get(code.toUpperCase())

/** 分组胶囊：全部 + 有服务器的大洲 + 未分组（地区认不出时）；只有一个大洲时不分组 */
export function groupTabs(servers: ProbeServer[]): { key: CosmosGroupKey; label: string; count: number }[] {
  const counts = new Map<CosmosGroupKey, number>()
  for (const server of servers) {
    const key = continentOf(serverCountry(server)) ?? 'none'
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const groups = [
    ...CONTINENTS.filter((item) => counts.has(item.key)).map((item) => ({ key: item.key as CosmosGroupKey, label: item.label, count: counts.get(item.key)! })),
    ...(counts.has('none') ? [{ key: 'none' as CosmosGroupKey, label: '未分组', count: counts.get('none')! }] : []),
  ]
  return [{ key: 'all', label: '全部', count: servers.length }, ...(groups.length > 1 ? groups : [])]
}

// ---- 筛选与排序 -------------------------------------------------------------

export type CosmosStatusFilter = 'all' | 'online' | 'offline'
export type CosmosSortKey = ProbeSortKey | 'disk' | 'uptime'
export const COSMOS_SORT_KEYS: CosmosSortKey[] = ['default', 'name', 'cpu', 'mem', 'disk', 'speed', 'traffic', 'latency', 'uptime', 'expiry']
export const COSMOS_SORT_LABELS: Record<CosmosSortKey, string> = {
  default: '默认排序', name: '名称', cpu: 'CPU', mem: '内存', disk: '硬盘', speed: '网速', traffic: '流量用量', latency: '延迟', uptime: '在线时长', expiry: '到期日',
}

export interface CosmosSelection { group: CosmosGroupKey; region: string; status: CosmosStatusFilter; query: string; sort: CosmosSortKey }

/** 筛选 + 排序；返回项带原始序号（详情页按序号打开）。没有该项数据的排最后，相同时保持主控顺序 */
export function selectServers(servers: ProbeServer[], selection: CosmosSelection): { server: ProbeServer; index: number }[] {
  const query = selection.query.trim().toLowerCase()
  const list = servers.map((server, index) => ({ server, index })).filter(({ server }) => {
    if (selection.status === 'online' && !server.online) return false
    if (selection.status === 'offline' && server.online) return false
    const code = serverCountry(server)
    if (selection.region && code !== selection.region) return false
    if (selection.group !== 'all' && (continentOf(code) ?? 'none') !== selection.group) return false
    if (!query) return true
    return [server.name, server.region, server.region_name, server.region_city, server.region_country, countryName(code), server.provider_name, server.cpu_model, server.os]
      .filter(Boolean).join(' ').toLowerCase().includes(query)
  })
  if (selection.sort === 'disk' || selection.sort === 'uptime') {
    const value = (server: ProbeServer) => selection.sort === 'disk' ? dskPct(server) : server.online && finite(server.uptime) ? server.uptime : undefined
    return [...list].sort((a, b) => {
      const va = value(a.server), vb = value(b.server)
      if (va === undefined && vb === undefined) return a.index - b.index
      if (va === undefined) return 1
      if (vb === undefined) return -1
      return vb - va || a.index - b.index
    })
  }
  return sortProbeServers(list, selection.sort, (server) => (server as ProbeServer).traffic_used)
}

// ---- 需关注的节点 -----------------------------------------------------------

export interface CosmosReason { kind: 'offline' | 'cpu' | 'memory' | 'disk' | 'traffic' | 'loss' | 'latency' | 'expiry'; level: 'bad' | 'warn'; label: string; reading: string }
export interface CosmosIssue { index: number; name: string; reasons: CosmosReason[] }

const pctReading = (value: number) => `${value.toFixed(value >= 99.95 ? 0 : 1)} %`

/**
 * 一台服务器哪里需要关注，最严重的在前。离线只报离线（离线机器的资源读数是旧的）；
 * 资源 80% 起提醒、90% 起告警；近 1 小时平均丢包 3% 起、延迟 200ms 起；3 天内到期或已过期。
 */
export function serverReasons(server: ProbeServer, now = Date.now()): CosmosReason[] {
  const reasons: CosmosReason[] = []
  const expiry = expiryTimestamp(server)
  if (expiry !== undefined) {
    const days = Math.ceil((expiry - now) / 86400000)
    if (days < 0) reasons.push({ kind: 'expiry', level: 'bad', label: '已过期', reading: `${-days} 天` })
    else if (days <= 3) reasons.push({ kind: 'expiry', level: 'warn', label: days === 0 ? '今日到期' : '即将到期', reading: days === 0 ? '' : `${days} 天` })
  }
  if (!server.online) return [{ kind: 'offline', level: 'bad', label: '节点离线', reading: '' }, ...reasons]
  const resource = (kind: CosmosReason['kind'], name: string, value: number | undefined) => {
    if (value === undefined || value < COSMOS_WARN_PCT) return
    reasons.push({ kind, level: value >= PROBE_ALERT_PCT ? 'bad' : 'warn', label: `${name}使用率${value >= PROBE_ALERT_PCT ? '过高' : '偏高'}`, reading: pctReading(value) })
  }
  resource('cpu', 'CPU ', cpuPct(server))
  resource('memory', '内存', ramPct(server))
  resource('disk', '硬盘', dskPct(server))
  const quota = quotaPct(server)
  if (quota !== undefined && quota >= COSMOS_WARN_PCT) reasons.push({ kind: 'traffic', level: quota >= PROBE_ALERT_PCT ? 'bad' : 'warn', label: '周期流量将用尽', reading: pctReading(quota) })
  const ping = serverPing(server)
  if (finite(ping.loss) && ping.loss >= 3) reasons.push({ kind: 'loss', level: ping.loss >= 10 ? 'bad' : 'warn', label: '丢包偏高', reading: `${ping.loss.toFixed(1)} %` })
  if (finite(ping.latency) && ping.latency >= 200) reasons.push({ kind: 'latency', level: ping.latency >= 400 ? 'bad' : 'warn', label: '延迟偏高', reading: `${ping.latency.toFixed(0)} ms` })
  return reasons.sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1))
}

/** 需关注的节点：离线的在前，其次告警，再次提醒；同级保持主控顺序 */
export function attentionList(servers: ProbeServer[], now = Date.now()): CosmosIssue[] {
  const rank = (issue: CosmosIssue) => issue.reasons[0].kind === 'offline' ? 0 : issue.reasons[0].level === 'bad' ? 1 : 2
  return servers
    .flatMap((server, index) => {
      const reasons = serverReasons(server, now)
      return reasons.length ? [{ index, name: server.name || `服务器 ${index + 1}`, reasons }] : []
    })
    .sort((a, b) => rank(a) - rank(b) || a.index - b.index)
}

export const reasonText = (reason: CosmosReason) => reason.reading ? `${reason.label} · ${reason.reading}` : reason.label

// ---- 读数 ------------------------------------------------------------------

/** 「12天」「3小时」「25分」：卡片上的在线时长 */
export function uptimeShort(seconds?: number): string {
  if (!finite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  if (days > 0) return `${days}天`
  const hours = Math.floor(seconds / 3600)
  return hours > 0 ? `${hours}小时` : `${Math.max(1, Math.floor(seconds / 60))}分`
}

/** 「12 天 3 小时」：详情页的在线时长 */
export function uptimeLong(seconds?: number): string {
  if (!finite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600), minutes = Math.floor(seconds % 3600 / 60)
  return days > 0 ? `${days} 天 ${hours} 小时` : hours > 0 ? `${hours} 小时 ${minutes} 分` : `${minutes} 分`
}

/** 卡片上的到期文字与档位：永久不显示；已过期、今日到期、7 天内为红，30 天内为橙 */
export function expiryBrief(server: Pick<ProbeServer, 'renewal_cycle' | 'expires_at'>, now = Date.now()): { text: string; tone?: 'bad' | 'warn' } | undefined {
  if (server.renewal_cycle === 'permanent') return { text: '长期' }
  const at = expiryTimestamp(server)
  if (at === undefined) return undefined
  const days = Math.ceil((at - now) / 86400000)
  if (days < 0) return { text: `已过期 ${-days}天`, tone: 'bad' }
  if (days === 0) return { text: '今日到期', tone: 'bad' }
  return { text: `剩 ${days}天`, tone: days <= 7 ? 'bad' : days <= 30 ? 'warn' : undefined }
}

/** 1 分钟、5 分钟、15 分钟负载，以及 1 分钟负载占逻辑 CPU 数的比例 */
export function loadInfo(server: Pick<ProbeServer, 'loadavg' | 'cpu_cores' | 'cpu_threads'>): { values: number[]; pct?: number } | undefined {
  const values = (server.loadavg || '').split(/\s+/).slice(0, 3).map(Number.parseFloat).filter(Number.isFinite)
  if (!values.length) return undefined
  const cpus = logicalCpus(server)
  return { values, pct: cpus ? Math.min(100, values[0] / cpus * 100) : undefined }
}

// ---- 历史数据（/api/series）--------------------------------------------------

export type CosmosMetricPoint = { t: number; value: number | null }
export type CosmosSystemSeries = Partial<Record<'cpu_pct' | 'mem_used' | 'mem_total' | 'upload_speed' | 'download_speed', CosmosMetricPoint[]>>
export interface CosmosSystemHistory { /** 毫秒时间戳 */ times: number[]; cpu: (number | null)[]; mem: (number | null)[]; up: (number | null)[]; down: (number | null)[] }

/** 各项指标各有各的时间戳：按时间戳对齐成等长的几列，缺样留空，不补零 */
export function alignSystemSeries(series: CosmosSystemSeries): CosmosSystemHistory {
  const rows = new Map<number, Record<string, number | null>>()
  for (const [metric, points] of Object.entries(series)) {
    for (const point of points || []) {
      if (!finite(point?.t) || point.t <= 0) continue
      const row = rows.get(point.t) || {}
      row[metric] = finite(point.value) && point.value >= 0 ? point.value : null
      rows.set(point.t, row)
    }
  }
  const seconds = [...rows.keys()].sort((a, b) => a - b)
  const column = (pick: (row: Record<string, number | null>) => number | null | undefined) => seconds.map((time) => pick(rows.get(time)!) ?? null)
  return {
    times: seconds.map((time) => time * 1000),
    cpu: column((row) => row.cpu_pct),
    mem: column((row) => row.mem_used != null && row.mem_total != null && row.mem_total > 0 ? row.mem_used / row.mem_total * 100 : null),
    up: column((row) => row.upload_speed),
    down: column((row) => row.download_speed),
  }
}

/** 延迟历史各格的毫秒时间戳：最后一格结束于 generatedAt 所在的整格 */
export function bucketTimes(length: number, generatedAt: number, bucketSec: number): number[] {
  if (!finite(generatedAt) || !finite(bucketSec) || bucketSec <= 0) return []
  const end = generatedAt - generatedAt % bucketSec
  return Array.from({ length }, (_, index) => (end - (length - 1 - index) * bucketSec) * 1000)
}

/** 一条延迟线路的统计：有效样本的平均、P95、平均丢包、抖动（相邻样本差的平均） */
export function latencyStats(buckets: readonly ProbeBucket[]): { avg?: number; p95?: number; loss?: number; jitter?: number; samples: number } {
  const ms = buckets.map((bucket) => bucket?.ms).filter((value): value is number => finite(value) && value >= 0)
  const loss = buckets.map((bucket) => bucket?.loss).filter((value): value is number => finite(value) && value >= 0)
  if (!ms.length) return { samples: 0, loss: loss.length ? loss.reduce((a, b) => a + b, 0) / loss.length : undefined }
  const sorted = [...ms].sort((a, b) => a - b)
  let jitter = 0
  for (let index = 1; index < ms.length; index++) jitter += Math.abs(ms[index] - ms[index - 1])
  return {
    avg: ms.reduce((a, b) => a + b, 0) / ms.length,
    p95: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)],
    loss: loss.length ? loss.reduce((a, b) => a + b, 0) / loss.length : undefined,
    jitter: ms.length > 1 ? jitter / (ms.length - 1) : undefined,
    samples: ms.length,
  }
}
