// Pane 主题的数据整理：状态分级、按大洲分组、事件流、点阵图的量化、晨昏线。
// 界面参考 Komari Pane 与 Solid Glass（来源说明见 NOTICE.md），数据全部来自本站已有的主控快照字段。
import type { ProbeServer } from '../types'
import { logicalCpus, probeRegion } from '../server-format.ts'
import { globeCountryCode } from '../globe-regions.ts'
import { PROBE_ALERT_PCT, sortProbeServers, type ProbeSortKey } from '../probe-overview.ts'

export type PaneStatus = 'online' | 'high' | 'offline'
export type PaneContinent = 'AS' | 'EU' | 'NA' | 'SA' | 'OC' | 'AF'

export const PANE_CONTINENTS: { key: PaneContinent; label: string }[] = [
  { key: 'AS', label: '亚洲' }, { key: 'EU', label: '欧洲' }, { key: 'NA', label: '北美洲' },
  { key: 'SA', label: '南美洲' }, { key: 'OC', label: '大洋洲' }, { key: 'AF', label: '非洲' },
]

// ISO 3166-1 两位国家代码按大洲分组；没列出的代码归「未分组」
const CONTINENT_CODES: Record<PaneContinent, string> = {
  AS: 'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  EU: 'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  NA: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  SA: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  OC: 'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS',
  AF: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
}
const CONTINENT_OF = new Map<string, PaneContinent>(
  (Object.entries(CONTINENT_CODES) as [PaneContinent, string][]).flatMap(([continent, codes]) => codes.split(' ').map((code) => [code, continent] as [string, PaneContinent])),
)

export function serverCountry(server: Pick<ProbeServer, 'region' | 'region_country'>): string {
  return globeCountryCode(probeRegion(server)) || globeCountryCode(server.region_country || '')
}

export function continentOf(code: string): PaneContinent | undefined {
  return CONTINENT_OF.get(code.toUpperCase())
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const ratio = (used?: number, total?: number) => finite(used) && finite(total) && total > 0 ? Math.min(100, Math.max(0, used / total * 100)) : undefined

export const cpuPct = (server: Pick<ProbeServer, 'cpu_pct'>) => finite(server.cpu_pct) ? Math.max(0, Math.min(100, server.cpu_pct)) : undefined
export const memPct = (server: Pick<ProbeServer, 'mem_used' | 'mem_total'>) => ratio(server.mem_used, server.mem_total)
export const diskPct = (server: Pick<ProbeServer, 'disk_used' | 'disk_total'>) => ratio(server.disk_used, server.disk_total)
export const quotaPct = (server: Pick<ProbeServer, 'traffic_used' | 'traffic_limit'>) => ratio(server.traffic_used, server.traffic_limit)

/** 1 分钟负载及其占逻辑 CPU 数的比例（见 server-format 的 logicalCpus） */
export function loadInfo(server: Pick<ProbeServer, 'loadavg' | 'cpu_cores' | 'cpu_threads'>): { load1: number; pct?: number } | undefined {
  const load1 = Number.parseFloat(server.loadavg || '')
  if (!Number.isFinite(load1)) return undefined
  const cpus = logicalCpus(server)
  return { load1, pct: cpus ? Math.min(100, load1 / cpus * 100) : undefined }
}

/** 在线、高载（CPU 或内存到 90%）、离线 */
export function paneStatus(server: ProbeServer): PaneStatus {
  if (!server.online) return 'offline'
  return (cpuPct(server) ?? 0) >= PROBE_ALERT_PCT || (memPct(server) ?? 0) >= PROBE_ALERT_PCT ? 'high' : 'online'
}

export function meterTone(percent: number | undefined): 'bad' | 'warn' | undefined {
  if (percent === undefined) return undefined
  return percent >= PROBE_ALERT_PCT ? 'bad' : percent >= 70 ? 'warn' : undefined
}

export function statusCounts(servers: ProbeServer[]): Record<PaneStatus, number> & { total: number } {
  const counts = { online: 0, high: 0, offline: 0, total: servers.length }
  for (const server of servers) counts[paneStatus(server)]++
  return counts
}

export type PaneGroupKey = 'all' | PaneContinent | 'none'

/** 分组标签：全部 + 有服务器的大洲 + 未分组（地区认不出时） */
export function groupTabs(servers: ProbeServer[]): { key: PaneGroupKey; label: string; count: number }[] {
  const counts = new Map<PaneGroupKey, number>()
  for (const server of servers) {
    const key = continentOf(serverCountry(server)) ?? 'none'
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [
    { key: 'all' as PaneGroupKey, label: '全部', count: servers.length },
    ...PANE_CONTINENTS.filter((item) => counts.has(item.key)).map((item) => ({ key: item.key as PaneGroupKey, label: item.label, count: counts.get(item.key)! })),
    ...(counts.has('none') ? [{ key: 'none' as PaneGroupKey, label: '未分组', count: counts.get('none')! }] : []),
  ]
}

export type PaneSortKey = ProbeSortKey | 'disk' | 'uptime'
export const PANE_SORT_KEYS: PaneSortKey[] = ['default', 'name', 'cpu', 'mem', 'disk', 'speed', 'traffic', 'latency', 'uptime', 'expiry']
export const PANE_SORT_LABELS: Record<PaneSortKey, string> = {
  default: '默认', name: '名称', cpu: 'CPU', mem: '内存', disk: '磁盘', speed: '网速', traffic: '流量', latency: '延迟', uptime: '在线时长', expiry: '到期日',
}

export interface PaneSelection { group: PaneGroupKey; query: string; onlineOnly: boolean; sort: PaneSortKey; country?: string }

/** 筛选 + 排序；返回项带原始序号（详情页按序号打开）。没有该项数据的排最后，相同时保持主控顺序。 */
export function selectPaneServers(servers: ProbeServer[], selection: PaneSelection): { server: ProbeServer; index: number }[] {
  const query = selection.query.trim().toLowerCase()
  const list = servers.map((server, index) => ({ server, index })).filter(({ server }) => {
    if (selection.onlineOnly && !server.online) return false
    const code = serverCountry(server)
    if (selection.country && code !== selection.country) return false
    if (selection.group !== 'all' && (continentOf(code) ?? 'none') !== selection.group) return false
    if (!query) return true
    return [server.name, server.region, server.region_name, server.region_city, server.region_country, server.provider_name, server.cpu_model, server.os]
      .filter(Boolean).join(' ').toLowerCase().includes(query)
  })
  if (selection.sort === 'disk' || selection.sort === 'uptime') {
    const value = (server: ProbeServer) => selection.sort === 'disk' ? diskPct(server) : server.online && finite(server.uptime) ? server.uptime : undefined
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

/** 「48d 14h」「3h 20m」「12m」 */
export function uptimeShort(seconds?: number): string {
  if (!finite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600), minutes = Math.floor(seconds % 3600 / 60)
  return days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

/** 「UTC+8」「UTC-3:30」 */
export function utcOffsetLabel(offsetMinutes: number): string {
  const east = -offsetMinutes
  const hours = Math.trunc(Math.abs(east) / 60), minutes = Math.abs(east) % 60
  return `UTC${east < 0 ? '-' : '+'}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`
}

// ---- 事件流 ----------------------------------------------------------------

export interface PaneEvent {
  id: string
  at: number
  name: string
  index: number
  region: string
  tone: 'danger' | 'warn' | 'ok'
  title: string
  detail: string
}

const eventName = (server: ProbeServer, index: number) => server.name || `服务器 ${index + 1}`

function highDetail(server: ProbeServer): string {
  const cpu = cpuPct(server), mem = memPct(server), load = loadInfo(server)
  return [
    cpu !== undefined && cpu >= PROBE_ALERT_PCT ? `CPU ${cpu.toFixed(1)}% 高载` : '',
    mem !== undefined && mem >= PROBE_ALERT_PCT ? `内存 ${mem.toFixed(0)}% 高载` : '',
    load ? `Load ${load.load1.toFixed(2)}` : '',
  ].filter(Boolean).join(' · ')
}

function stateEvent(server: ProbeServer, index: number, status: PaneStatus, at: number): PaneEvent | undefined {
  if (status === 'online') return undefined
  const lastSeen = status === 'offline' && server.last_seen ? Date.parse(server.last_seen) : NaN
  return {
    id: `${eventName(server, index)}:${status}:${at}`, at: Number.isFinite(lastSeen) ? lastSeen : at, name: eventName(server, index), index, region: probeRegion(server),
    tone: status === 'offline' ? 'danger' : 'warn', title: status === 'offline' ? '节点离线' : '负载偏高',
    detail: status === 'offline' ? '心跳中断' : highDetail(server),
  }
}

/** 页面打开时的现状：离线与高载的服务器各记一条，离线的排前面 */
export function initialEvents(servers: ProbeServer[], now: number): PaneEvent[] {
  const events = servers.flatMap((server, index) => stateEvent(server, index, paneStatus(server), now) ?? [])
  return events.sort((a, b) => (a.tone === 'danger' ? 0 : 1) - (b.tone === 'danger' ? 0 : 1) || b.at - a.at)
}

/** 两帧之间的状态变化（按服务器名对应）：离线、恢复在线、进入或解除高载 */
export function diffEvents(previous: ProbeServer[], next: ProbeServer[], now: number): PaneEvent[] {
  const before = new Map(previous.map((server, index) => [eventName(server, index), paneStatus(server)]))
  return next.flatMap((server, index) => {
    const name = eventName(server, index)
    const was = before.get(name), status = paneStatus(server)
    if (was === undefined || was === status) return []
    if (status !== 'online') {
      const event = stateEvent({ ...server, last_seen: undefined }, index, status, now)
      return event ? [event] : []
    }
    return [{
      id: `${name}:online:${now}`, at: now, name, index, region: probeRegion(server), tone: 'ok' as const,
      title: was === 'offline' ? '恢复在线' : '负载回落', detail: was === 'offline' ? '心跳恢复' : highDetail(server) || `CPU ${(cpuPct(server) ?? 0).toFixed(1)}%`,
    }]
  })
}

/** 新事件放最前，总数封顶 */
export function mergeEvents(list: PaneEvent[], added: PaneEvent[], limit = 60): PaneEvent[] {
  return added.length ? [...added, ...list].slice(0, limit) : list
}

// ---- 点阵图 ----------------------------------------------------------------

/**
 * 画布第 column 列对应原始数据的哪一格（数据比列多时是这一段的第一格）。
 * 数据比列少时：stretch 为真就拉伸铺满（历史图），否则靠右、左边留空（从打开页面起慢慢攒的实时图），留空的列返回 -1。
 */
export function columnSource(column: number, length: number, columns: number, stretch = false): number {
  if (length <= 0 || columns <= 0) return -1
  if (length <= columns && !stretch) return column - (columns - length)
  return Math.min(length - 1, Math.floor(column * length / columns))
}

/** 把一串数值对齐到固定列数：多了按段取平均（缺样不算），少了靠右留空或拉伸铺满（见 columnSource） */
export function resampleColumns(values: readonly (number | null)[], columns: number, stretch = false): (number | null)[] {
  if (columns <= 0) return []
  if (values.length <= columns) return Array.from({ length: columns }, (_, column) => { const index = columnSource(column, values.length, columns, stretch); return index < 0 ? null : values[index] })
  return Array.from({ length: columns }, (_, column) => {
    const start = Math.floor(column * values.length / columns), end = Math.max(start + 1, Math.floor((column + 1) * values.length / columns))
    let sum = 0, count = 0
    for (let i = start; i < end; i++) { const value = values[i]; if (value !== null && Number.isFinite(value)) { sum += value; count++ } }
    return count ? sum / count : null
  })
}

/** 同一分段里只要有一格为真就为真（丢包标记用） */
export function resampleFlags(flags: readonly boolean[], columns: number, stretch = false): boolean[] {
  if (columns <= 0) return []
  if (flags.length <= columns) return Array.from({ length: columns }, (_, column) => { const index = columnSource(column, flags.length, columns, stretch); return index >= 0 && flags[index] })
  return Array.from({ length: columns }, (_, column) => {
    const start = Math.floor(column * flags.length / columns), end = Math.max(start + 1, Math.floor((column + 1) * flags.length / columns))
    return flags.slice(start, end).some(Boolean)
  })
}

/** 每列点亮几格：缺样为 -1，有数值至少点亮 1 格（0 也算有数据，贴底一格） */
export function slatLevels(values: readonly (number | null)[], rows: number, max: number): number[] {
  return values.map((value) => {
    if (value === null || !Number.isFinite(value)) return -1
    if (!(max > 0)) return 1
    return Math.max(1, Math.min(rows, Math.round(Math.max(0, value) / max * rows)))
  })
}

/** 刻度上限取 1 / 2 / 5 × 10ⁿ，至少为 floor */
export function niceMax(peak: number, floor = 1): number {
  const value = Math.max(floor, Number.isFinite(peak) ? peak : 0)
  const power = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 5, 10]) if (step * power >= value - 1e-9) return step * power
  return 10 * power
}

/** 网速刻度上限（byte/s）：换成显示单位后是 1 / 2 / 5 × 10ⁿ（bits 按 1000 进位，bytes 按 1024） */
export function niceSpeedMax(peakBytesPerSecond: number, unit: 'bits' | 'bytes'): number {
  const base = unit === 'bits' ? 1000 : 1024
  let value = Math.max(0, Number.isFinite(peakBytesPerSecond) ? peakBytesPerSecond : 0) * (unit === 'bits' ? 8 : 1)
  let scale = 1
  while (value >= base) { value /= base; scale *= base }
  let nice = niceMax(value, 1)
  if (nice >= base) { nice = 1; scale *= base }
  return nice * scale / (unit === 'bits' ? 8 : 1)
}

// ---- 晨昏线 ----------------------------------------------------------------

/** 太阳直射点 [经度, 纬度]（度）。低精度公式，画晨昏线够用（误差约 1°）。 */
export function subsolarPoint(time: number): [number, number] {
  const days = time / 86400000 - 10957.5 // 自 J2000.0（2000-01-01 12:00 UTC）起的天数
  const rad = Math.PI / 180
  const meanLongitude = (280.46 + 0.9856474 * days) % 360
  const anomaly = ((357.528 + 0.9856003 * days) % 360) * rad
  const ecliptic = (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad
  const obliquity = (23.439 - 0.0000004 * days) * rad
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(ecliptic))
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(ecliptic), Math.cos(ecliptic))
  const equationOfTime = ((meanLongitude * rad - rightAscension + Math.PI * 3) % (Math.PI * 2) - Math.PI) / rad // 度
  const utcHours = (time % 86400000 + 86400000) % 86400000 / 3600000
  let longitude = -(utcHours - 12) * 15 - equationOfTime
  longitude = ((longitude + 540) % 360) - 180
  return [longitude, declination / rad]
}

/** 该点此刻是否在夜半球 */
export function isNight(longitude: number, latitude: number, sun: [number, number]): boolean {
  const rad = Math.PI / 180
  const cosZenith = Math.sin(latitude * rad) * Math.sin(sun[1] * rad) + Math.cos(latitude * rad) * Math.cos(sun[1] * rad) * Math.cos((longitude - sun[0]) * rad)
  return cosZenith < 0
}

// ---- 地图标记 --------------------------------------------------------------

export interface PaneMapMarker {
  code: string
  counts: Record<PaneStatus, number>
  total: number
  servers: { name: string; index: number; status: PaneStatus }[]
}

/** 同一国家的服务器并成一个标记，带三种状态的台数 */
export function mapMarkers(servers: ProbeServer[]): PaneMapMarker[] {
  const markers = new Map<string, PaneMapMarker>()
  servers.forEach((server, index) => {
    const code = serverCountry(server)
    if (!code) return
    const marker = markers.get(code) || { code, counts: { online: 0, high: 0, offline: 0 }, total: 0, servers: [] }
    const status = paneStatus(server)
    marker.counts[status]++
    marker.total++
    marker.servers.push({ name: eventName(server, index), index, status })
    markers.set(code, marker)
  })
  return [...markers.values()].sort((a, b) => a.code.localeCompare(b.code))
}

// ---- 历史数据（/api/series）------------------------------------------------

export type PaneMetricPoint = { t: number; value: number | null }
export type PaneSystemSeries = Partial<Record<'cpu_pct' | 'mem_used' | 'mem_total' | 'disk_used' | 'disk_total' | 'upload_speed' | 'download_speed' | 'tcp_connections' | 'udp_connections', PaneMetricPoint[]>>

export interface PaneSystemHistory {
  times: number[]
  cpu: (number | null)[]
  mem: (number | null)[]
  up: (number | null)[]
  down: (number | null)[]
}

/** 各项指标各有各的时间戳：按时间戳对齐成等长的几列，缺样留空，不补零 */
export function alignSystemSeries(series: PaneSystemSeries): PaneSystemHistory {
  const rows = new Map<number, Record<string, number | null>>()
  for (const [metric, points] of Object.entries(series)) {
    for (const point of points || []) {
      if (!finite(point?.t) || point.t <= 0) continue
      const row = rows.get(point.t) || {}
      row[metric] = finite(point.value) && point.value >= 0 ? point.value : null
      rows.set(point.t, row)
    }
  }
  const times = [...rows.keys()].sort((a, b) => a - b)
  const column = (pick: (row: Record<string, number | null>) => number | null | undefined) => times.map((time) => pick(rows.get(time)!) ?? null)
  return {
    times,
    cpu: column((row) => row.cpu_pct),
    mem: column((row) => row.mem_used != null && row.mem_total != null && row.mem_total > 0 ? row.mem_used / row.mem_total * 100 : null),
    up: column((row) => row.upload_speed),
    down: column((row) => row.download_speed),
  }
}

/** 一条延迟线路拆成点阵图的两列：延迟（超时或没数据为空）、是否有丢包或超时 */
export function pingColumns(buckets: readonly { ms: number; loss: number }[]): { values: (number | null)[]; flags: boolean[] } {
  return {
    values: buckets.map((bucket) => finite(bucket?.ms) && bucket.ms >= 0 ? bucket.ms : null),
    flags: buckets.map((bucket) => !!bucket && ((finite(bucket.loss) && bucket.loss > 0) || (bucket.ms < 0 && bucket.loss >= 0))),
  }
}

/** 延迟历史各格的时间戳：最后一格结束于 generatedAt 所在的整格 */
export function bucketTimes(length: number, generatedAt: number, bucketSec: number): number[] {
  if (!finite(generatedAt) || !finite(bucketSec) || bucketSec <= 0) return []
  const end = generatedAt - generatedAt % bucketSec
  return Array.from({ length }, (_, index) => end - (length - 1 - index) * bucketSec)
}
