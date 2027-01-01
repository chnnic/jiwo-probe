// 子午线主题（主题名 meridian）的数据整理：状态结论、探测走势、资源表、吞吐曲线、地球上的几何。
// 界面参考 Meridian（Rosélune）的状态页重新写的，没有用它的代码（来源说明见 NOTICE.md）；
// 数据全部来自本站已有的主控快照字段。
import type { ProbeServer } from '../types'
import { cpuPct, dskPct, ramPct } from '../cosmos/cosmos-model.ts'
import { fleetTrend, nodeHealth, qualityNodes, qualitySlots, type FleetState } from '../cosmos/cosmos-quality.ts'

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const RAD = Math.PI / 180

// ---- 状态 ------------------------------------------------------------------

export type MeridianTone = 'ok' | 'warn' | 'bad' | 'none'

/** 「01 状态」的一句话结论：离线达到三成算严重 */
export function statusHeadline(servers: readonly Pick<ProbeServer, 'online'>[]): { tone: MeridianTone; text: string } {
  const total = servers.length
  const offline = servers.filter((server) => !server.online).length
  if (!total) return { tone: 'none', text: '主控还没有下发服务器' }
  if (offline === total) return { tone: 'bad', text: '全部服务器离线' }
  if (offline > 0) return { tone: offline >= total * 0.3 ? 'bad' : 'warn', text: `${offline} 台服务器离线` }
  return { tone: 'ok', text: '全部服务器运行正常' }
}

export interface ProbeRibbon {
  /** 近 1 小时每 5 分钟一格，旧到新；口径和网络质量页的全网走势一致 */
  cells: { state: FleetState; nodes: number; lossCount: number; slowCount: number }[]
  /** 在线服务器的综合线路里，探测正常的格数占比（0–100）；没有任何样本时为 undefined */
  okPct?: number
}

/** 「01 状态」的探测走势：主控没有历史在线率，这里用各台延迟探测近 1 小时的分桶 */
export function probeRibbon(servers: readonly ProbeServer[]): ProbeRibbon {
  const nodes = qualityNodes(servers, 'isp')
  const slots = qualitySlots(nodes)
  let sampled = 0, good = 0
  for (const node of nodes) {
    if (!node.server.online) continue
    for (const grade of nodeHealth(node, slots)) {
      if (grade === 'missing') continue
      sampled++
      if (grade === 'good') good++
    }
  }
  return {
    cells: fleetTrend(nodes, slots).map(({ state, nodes: count, lossCount, slowCount }) => ({ state, nodes: count, lossCount, slowCount })),
    okPct: sampled ? good / sampled * 100 : undefined,
  }
}

/** 百分比的写法：满 100 不带小数，其余两位（99.98） */
export const pctText = (value: number) => value >= 99.995 ? '100' : value.toFixed(2)

// ---- 资源表 ----------------------------------------------------------------

export interface ResourceRow { index: number; name: string; online: boolean; cpu?: number; mem?: number; disk?: number }

/**
 * 「02 资源」的行。服务器不超过 limit 台时照主控的顺序全部列出；更多时只列占用最高的 limit 台
 * （按 CPU / 内存 / 硬盘里最高的一项，离线的排最后）。离线服务器的 CPU、内存读数是旧的，不显示。
 */
export function resourceRows(servers: readonly ProbeServer[], limit: number): { rows: ResourceRow[]; ranked: boolean } {
  const rows = servers.map((server, index): ResourceRow => ({
    index, name: server.name || `服务器 ${index + 1}`, online: server.online,
    cpu: server.online ? cpuPct(server) : undefined, mem: server.online ? ramPct(server) : undefined, disk: dskPct(server),
  }))
  if (rows.length <= limit) return { rows, ranked: false }
  const peak = (row: ResourceRow) => row.online ? Math.max(row.cpu ?? 0, row.mem ?? 0, row.disk ?? 0) : -1
  return { rows: [...rows].sort((a, b) => peak(b) - peak(a) || a.index - b.index).slice(0, limit), ranked: true }
}

// ---- 吞吐曲线 --------------------------------------------------------------

export interface ThroughputSample { t: number; up: number; down: number }

/** 往实时吞吐的样本里追加一条：同一时刻（1 秒内）只留最新的，超过 windowMs 的丢掉 */
export function pushThroughput(samples: ThroughputSample[], sample: ThroughputSample, windowMs: number): ThroughputSample[] {
  const last = samples[samples.length - 1]
  const next = last && sample.t - last.t < 1000 ? [...samples.slice(0, -1), sample] : [...samples, sample]
  const from = sample.t - windowMs
  return next[0] && next[0].t < from ? next.filter((item) => item.t >= from) : next
}

/** 纵轴的上限：把最大值向上取到 1 / 2 / 5 × 10ⁿ 这样的整数（单位已经换算好的数值） */
export function niceCeil(value: number): number {
  if (!finite(value) || value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  const lead = value / power
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power
}

/** 字节类的纵轴上限：先换成 base 进制下合适的单位，再取整，返回字节数 */
export function niceByteCeil(value: number, base = 1024): number {
  if (!finite(value) || value <= 0) return base
  const unit = base ** Math.min(5, Math.floor(Math.log(value) / Math.log(base)))
  return niceCeil(value / unit) * unit
}

// ---- 时间 ------------------------------------------------------------------

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const two = (value: number) => String(value).padStart(2, '0')

/** 顶栏的钟：访客本机的时间、日期和时区 */
export function clockParts(date: Date): { time: string; date: string; zone: string } {
  const offset = -date.getTimezoneOffset()
  const hours = Math.trunc(offset / 60), minutes = Math.abs(offset % 60)
  return {
    time: `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`,
    date: `${date.getFullYear()}/${two(date.getMonth() + 1)}/${two(date.getDate())} ${WEEKDAYS[date.getDay()]}`,
    zone: `UTC${offset >= 0 ? '+' : '−'}${Math.abs(hours)}${minutes ? `:${two(minutes)}` : ''}`,
  }
}

// 只有一个时区、或机房几乎都在同一个时区的国家和地区。美国、加拿大、俄罗斯、澳大利亚、巴西等跨多个时区的不放进来，
// 它们按服务器所在的州 / 省定时区（见 regionZone）。
const COUNTRY_ZONES: Record<string, string> = {
  CN: 'Asia/Shanghai', HK: 'Asia/Hong_Kong', MO: 'Asia/Macau', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', SG: 'Asia/Singapore',
  MY: 'Asia/Kuala_Lumpur', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', PH: 'Asia/Manila', IN: 'Asia/Kolkata', PK: 'Asia/Karachi', BD: 'Asia/Dhaka',
  AE: 'Asia/Dubai', SA: 'Asia/Riyadh', IL: 'Asia/Jerusalem', TR: 'Europe/Istanbul', KH: 'Asia/Phnom_Penh', NP: 'Asia/Kathmandu', LK: 'Asia/Colombo',
  GB: 'Europe/London', IE: 'Europe/Dublin', FR: 'Europe/Paris', DE: 'Europe/Berlin', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels', LU: 'Europe/Luxembourg',
  CH: 'Europe/Zurich', AT: 'Europe/Vienna', IT: 'Europe/Rome', ES: 'Europe/Madrid', PT: 'Europe/Lisbon', SE: 'Europe/Stockholm', NO: 'Europe/Oslo',
  DK: 'Europe/Copenhagen', FI: 'Europe/Helsinki', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', HU: 'Europe/Budapest', RO: 'Europe/Bucharest', BG: 'Europe/Sofia',
  GR: 'Europe/Athens', UA: 'Europe/Kyiv', MD: 'Europe/Chisinau', LT: 'Europe/Vilnius', LV: 'Europe/Riga', EE: 'Europe/Tallinn', IS: 'Atlantic/Reykjavik',
  RS: 'Europe/Belgrade', HR: 'Europe/Zagreb', SK: 'Europe/Bratislava', SI: 'Europe/Ljubljana',
  ZA: 'Africa/Johannesburg', EG: 'Africa/Cairo', NG: 'Africa/Lagos', KE: 'Africa/Nairobi', MA: 'Africa/Casablanca',
  NZ: 'Pacific/Auckland', AR: 'America/Argentina/Buenos_Aires', CL: 'America/Santiago', CO: 'America/Bogota', PE: 'America/Lima',
}

/** 国家代码对应的时区；跨多个时区的国家返回 undefined */
export const countryZone = (code: string): string | undefined => COUNTRY_ZONES[code.toUpperCase()]

// 跨多个时区的国家：州 / 省（主控下发的 region_name，英文）对应的时区，一个州跨两个时区的取人口多的那边。
// fallback 是州 / 省对不上时用的时区，只给机房几乎都在同一个时区的国家；美国、加拿大、澳大利亚对不上就不标时间。
const MULTI_ZONES: Record<string, { fallback?: string; zones: Record<string, string> }> = {
  US: { zones: {
    'America/New_York': 'Connecticut|Delaware|District of Columbia|Florida|Georgia|Indiana|Kentucky|Maine|Maryland|Massachusetts|Michigan|New Hampshire|New Jersey|New York|North Carolina|Ohio|Pennsylvania|Rhode Island|South Carolina|Vermont|Virginia|West Virginia',
    'America/Chicago': 'Alabama|Arkansas|Illinois|Iowa|Kansas|Louisiana|Minnesota|Mississippi|Missouri|Nebraska|North Dakota|Oklahoma|South Dakota|Tennessee|Texas|Wisconsin',
    'America/Denver': 'Colorado|Idaho|Montana|New Mexico|Utah|Wyoming',
    'America/Phoenix': 'Arizona',
    'America/Los_Angeles': 'California|Nevada|Oregon|Washington',
    'America/Anchorage': 'Alaska',
    'Pacific/Honolulu': 'Hawaii',
  } },
  CA: { zones: {
    'America/Toronto': 'Ontario|Quebec|Québec', 'America/Vancouver': 'British Columbia', 'America/Edmonton': 'Alberta', 'America/Winnipeg': 'Manitoba',
    'America/Regina': 'Saskatchewan', 'America/Halifax': 'Nova Scotia|New Brunswick|Prince Edward Island', 'America/St_Johns': 'Newfoundland and Labrador',
  } },
  AU: { zones: {
    'Australia/Sydney': 'New South Wales|Australian Capital Territory', 'Australia/Melbourne': 'Victoria', 'Australia/Brisbane': 'Queensland',
    'Australia/Adelaide': 'South Australia', 'Australia/Perth': 'Western Australia', 'Australia/Hobart': 'Tasmania', 'Australia/Darwin': 'Northern Territory',
  } },
  RU: { fallback: 'Europe/Moscow', zones: {
    'Asia/Yekaterinburg': 'Sverdlovsk Oblast|Sverdlovsk|Chelyabinsk Oblast|Tyumen Oblast', 'Asia/Omsk': 'Omsk Oblast', 'Asia/Novosibirsk': 'Novosibirsk Oblast|Novosibirsk',
    'Asia/Krasnoyarsk': 'Krasnoyarsk Krai', 'Asia/Irkutsk': 'Irkutsk Oblast', 'Asia/Vladivostok': 'Primorsky Krai|Primorye|Khabarovsk Krai|Khabarovsk',
  } },
  BR: { fallback: 'America/Sao_Paulo', zones: { 'America/Manaus': 'Amazonas' } },
  ID: { fallback: 'Asia/Jakarta', zones: { 'Asia/Makassar': 'Bali|South Sulawesi|East Kalimantan', 'Asia/Jayapura': 'Papua' } },
  MX: { fallback: 'America/Mexico_City', zones: { 'America/Tijuana': 'Baja California' } },
  KZ: { fallback: 'Asia/Almaty', zones: {} },
}
const STATE_ZONES = new Map<string, Map<string, string>>(Object.entries(MULTI_ZONES).map(([code, entry]) => [
  code, new Map(Object.entries(entry.zones).flatMap(([zone, names]) => names.split('|').map((name) => [name.toLowerCase(), zone] as [string, string]))),
]))

/**
 * 一个国家或地区的标签该用哪个时区：单一时区的直接给；跨多个时区的按各台服务器所在的州 / 省（region_name）数，
 * 取服务器最多的那个时区（一样多取时区名靠前的）。一台都对不上、这个国家又没有默认时区时返回 undefined（不标时间）。
 */
export function regionZone(code: string, states: readonly (string | undefined)[]): string | undefined {
  const key = code.toUpperCase()
  const single = COUNTRY_ZONES[key]
  if (single) return single
  const entry = MULTI_ZONES[key]
  if (!entry) return undefined
  const table = STATE_ZONES.get(key)!
  const counts = new Map<string, number>()
  for (const state of states) {
    const zone = (state && table.get(state.trim().toLowerCase())) || entry.fallback
    if (zone) counts.set(zone, (counts.get(zone) || 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? entry.fallback
}

// ---- 地球上的几何 ----------------------------------------------------------

/** 正射投影的朝向：画面正中对着的经纬度（度） */
export type GlobeView = [lon: number, lat: number]

/** 经纬度 → 以球心为原点的单位坐标：x 向右、y 向上、z 朝向观察者（z > 0 在正面） */
export function projectPoint(lon: number, lat: number, view: GlobeView): { x: number; y: number; z: number } {
  const delta = (lon - view[0]) * RAD, phi = lat * RAD, phi0 = view[1] * RAD
  const cosPhi = Math.cos(phi), flat = cosPhi * Math.cos(delta)
  return { x: cosPhi * Math.sin(delta), y: Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * flat, z: Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * flat }
}

/**
 * 地球一开始朝哪：各标记按台数加权的球面重心，纬度压到 ±35° 以内（两极朝前时大陆轮廓不好认）。
 * 没有标记时对着东亚。
 */
export function initialView(markers: readonly { lon: number; lat: number; weight: number }[]): GlobeView {
  let x = 0, y = 0, z = 0
  for (const marker of markers) {
    const weight = Math.max(1, marker.weight), cosLat = Math.cos(marker.lat * RAD)
    x += weight * cosLat * Math.cos(marker.lon * RAD)
    y += weight * cosLat * Math.sin(marker.lon * RAD)
    z += weight * Math.sin(marker.lat * RAD)
  }
  const length = Math.hypot(x, y, z)
  if (length < 1e-6) return [115, 25]
  return [Math.atan2(y, x) / RAD, Math.max(-35, Math.min(35, Math.asin(z / length) / RAD))]
}

/** 拖动时的朝向：经度不限、纬度限在 ±75° */
export function dragView(view: GlobeView, dx: number, dy: number, radius: number): GlobeView {
  const scale = 180 / Math.PI / Math.max(1, radius)
  let lon = (view[0] - dx * scale) % 360
  if (lon > 180) lon -= 360
  if (lon < -180) lon += 360
  return [lon, Math.max(-75, Math.min(75, view[1] + dy * scale))]
}

/** 此刻太阳直射点的经纬度（度）。赤纬用常见的近似式，误差不到 1°，画昼夜明暗足够 */
export function subsolarPoint(date: Date): [lon: number, lat: number] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0)
  const day = (date.getTime() - start) / 86400000
  const lat = -23.44 * Math.cos(2 * Math.PI * (day + 10) / 365.24)
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600
  let lon = (12 - hours) * 15
  if (lon < -180) lon += 360
  return [lon, lat]
}

export interface LabelBox { x: number; y: number; width: number; height: number; side: 'left' | 'right' }

/**
 * 给标记排标签：优先放在标记靠外的一侧（画面右半的放右边、左半的放左边），放不下换另一侧；
 * 两侧都会压到已经放好的标签、或者伸出画面的就不放（只留圆点，悬停看名字）。points 按重要程度排好序。
 * prefer 是这个标签上一次所在的一侧：还放得下就留在那一侧，地球转动时标签不会在两侧之间来回跳。
 * 小地球上相邻标记更密，指定 pinRadius 后还要避开其他标记的圆点。
 */
export function placeLabels(
  points: readonly { x: number; y: number; width: number; prefer?: 'left' | 'right' }[],
  bounds: { width: number; height: number; pinRadius?: number }, height = 24, gap = 12,
): (LabelBox | undefined)[] {
  const placed: LabelBox[] = []
  const r = bounds.pinRadius ?? 0
  const hits = (box: LabelBox) => box.x < 0 || box.x + box.width > bounds.width || box.y < 0 || box.y + box.height > bounds.height
    || (r > 0 && points.some(p => p.x + r > box.x && p.x - r < box.x + box.width && p.y + r > box.y && p.y - r < box.y + box.height))
    || placed.some((other) => box.x < other.x + other.width + 4 && other.x < box.x + box.width + 4 && box.y < other.y + other.height + 3 && other.y < box.y + box.height + 3)
  return points.map((point) => {
    const make = (side: 'left' | 'right'): LabelBox => ({ side, x: side === 'right' ? point.x + gap : point.x - gap - point.width, y: point.y - height / 2, width: point.width, height })
    const first = point.prefer ?? (point.x >= bounds.width / 2 ? 'right' : 'left')
    for (const side of [first, first === 'right' ? 'left' : 'right'] as const) {
      const box = make(side)
      if (!hits(box)) { placed.push(box); return box }
    }
    return undefined
  })
}

/** 标签文字大概多宽（像素）：汉字按 13、其余按 7.2 估，加上两边的留白 */
export function labelWidth(text: string, extra = 0): number {
  let width = 0
  for (const char of text) width += char.charCodeAt(0) > 0x2e7f ? 13 : 7.2
  return Math.ceil(width + 22 + extra)
}

// ---- 地球底图：点阵格子、压缩数据、主力地区、弧线 --------------------------------

/** 点阵的间距（度）：赤道上相邻两点隔这么远，越靠两极每圈的点越少，球面上疏密一致 */
export const DOT_STEP = 1.2
const DOT_LAT_LIMIT = 88.8

/**
 * 点阵的格子：一圈圈纬线，每圈的点数按纬线周长定，隔行错开半格（看起来是交错的网点而不是一条条经线）。
 * 生成底图数据的脚本和页面都按这个顺序走格子，数据里只存「第几格是陆地」的位。
 */
export function dotLattice(visit: (lon: number, lat: number, slot: number) => void): number {
  let slot = 0
  const rows = Math.floor(2 * DOT_LAT_LIMIT / DOT_STEP)
  for (let row = 0; row <= rows; row++) {
    const lat = -DOT_LAT_LIMIT + row * DOT_STEP
    const count = Math.max(1, Math.round(360 * Math.cos(lat * RAD) / DOT_STEP))
    const shift = row % 2 ? 0.5 : 0
    for (let column = 0; column < count; column++) {
      let lon = -180 + (column + shift) * 360 / count
      if (lon > 180) lon -= 360
      visit(lon, lat, slot++)
    }
  }
  return slot
}

/** 海岸线坐标的精度：一个单位 0.02°（Int16 放得下 ±180°，相邻点的差用 Int8 存，最多 ±2.54°） */
export const COAST_UNIT = 0.02

export interface GlobeBase {
  /** 陆地点阵：每 3 个数一个点（地理坐标系下的单位向量：x 指向 0°E、y 指向 90°E、z 指向北极） */
  dots: Float32Array
  /** 海岸线各段上的点，同样每 3 个数一个 */
  coast: Float32Array
  /** 每一段在 coast 里从第几个点开始，最后多一项是总点数 */
  rings: Uint32Array
}

/**
 * 解开底图数据（scripts/meridian/build-globe-data.mjs 生成的 globe-data.bin）：
 * [Uint32 点阵位图字节数][位图：第 n 格是陆地则第 n 位为 1][Uint32 段数]
 * 每段：[Uint16 点数][Int16 起点经度][Int16 起点纬度][其余各点相对上一点的差，Int8 × 2]，坐标单位 COAST_UNIT，小端。
 */
export function decodeGlobeData(buffer: ArrayBuffer): GlobeBase {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const maskBytes = view.getUint32(0, true)
  const dots: number[] = []
  const push = (lon: number, lat: number, out: number[]) => {
    const cosLat = Math.cos(lat * RAD)
    out.push(cosLat * Math.cos(lon * RAD), cosLat * Math.sin(lon * RAD), Math.sin(lat * RAD))
  }
  dotLattice((lon, lat, slot) => { if (slot >> 3 < maskBytes && bytes[4 + (slot >> 3)] & (1 << (slot & 7))) push(lon, lat, dots) })
  let offset = 4 + maskBytes
  const ringCount = view.getUint32(offset, true)
  offset += 4
  const coast: number[] = []
  const rings = new Uint32Array(ringCount + 1)
  for (let ring = 0; ring < ringCount; ring++) {
    rings[ring] = coast.length / 3
    const count = view.getUint16(offset, true)
    let lon = view.getInt16(offset + 2, true), lat = view.getInt16(offset + 4, true)
    offset += 6
    push(lon * COAST_UNIT, lat * COAST_UNIT, coast)
    for (let point = 1; point < count; point++) {
      lon += view.getInt8(offset)
      lat += view.getInt8(offset + 1)
      offset += 2
      push(lon * COAST_UNIT, lat * COAST_UNIT, coast)
    }
  }
  rings[ringCount] = coast.length / 3
  return { dots: new Float32Array(dots), coast: new Float32Array(coast), rings }
}

const angleBetween = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
  const dot = Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lon - b.lon) * RAD)
  return Math.acos(Math.max(-1, Math.min(1, dot)))
}

/**
 * 弧线从哪个地区出发：服务器最多的；一样多时取离其余各地区总路程最短的（居中的那个，弧线最短最不乱），
 * 还一样就按代码排，保证数据每次刷新结果不变。
 */
export function pickHub<T extends { key: string; lon: number; lat: number; total: number }>(markers: readonly T[]): T | undefined {
  if (!markers.length) return undefined
  const most = Math.max(...markers.map((marker) => marker.total))
  const spread = (marker: T) => markers.reduce((sum, other) => sum + angleBetween(marker, other), 0)
  return markers.filter((marker) => marker.total === most)
    .map((marker) => ({ marker, spread: spread(marker) }))
    .sort((a, b) => a.spread - b.spread || a.marker.key.localeCompare(b.marker.key))[0].marker
}

/**
 * 两地之间抬离地表的弧线：沿大圆取 segments + 1 个点，中段按 sin 抬高，越远抬得越高（对跖点约 0.26 个半径）。
 * 返回地理坐标系下的坐标（每 3 个数一个点，长度大于 1 的就是离地的部分）。
 */
export function arcVectors(from: { lon: number; lat: number }, to: { lon: number; lat: number }, segments = 64): Float32Array {
  const unit = (point: { lon: number; lat: number }) => {
    const cosLat = Math.cos(point.lat * RAD)
    return [cosLat * Math.cos(point.lon * RAD), cosLat * Math.sin(point.lon * RAD), Math.sin(point.lat * RAD)]
  }
  const a = unit(from), b = unit(to)
  const angle = angleBetween(from, to)
  const altitude = 0.04 + 0.22 * angle / Math.PI
  const out = new Float32Array((segments + 1) * 3)
  const sin = Math.sin(angle)
  for (let step = 0; step <= segments; step++) {
    const t = step / segments
    // 两点几乎重合或正好对跖时球面插值没有定义，退回直线插值再归一
    const wa = sin < 1e-6 ? 1 - t : Math.sin((1 - t) * angle) / sin, wb = sin < 1e-6 ? t : Math.sin(t * angle) / sin
    let x = a[0] * wa + b[0] * wb, y = a[1] * wa + b[1] * wb, z = a[2] * wa + b[2] * wb
    const length = Math.hypot(x, y, z) || 1
    const lift = (1 + altitude * Math.sin(Math.PI * t)) / length
    x *= lift; y *= lift; z *= lift
    out.set([x, y, z], step * 3)
  }
  return out
}

/** 拖动速度（像素 / 毫秒）。按时间平滑，避免高频指针事件或最后一小步让甩动忽快忽慢。 */
export interface DragVelocity { vx: number; vy: number }

export function sampleDrag(previous: DragVelocity, dx: number, dy: number, ms: number): DragVelocity {
  const dt = Math.max(1, ms)
  const weight = 1 - Math.exp(-dt / 32)
  return {
    vx: previous.vx * (1 - weight) + dx / dt * weight,
    vy: previous.vy * (1 - weight) + dy / dt * weight,
  }
}

export function releaseDrag({ vx, vy }: DragVelocity, idleMs: number, radius: number): DragVelocity | null {
  // 停稳再松手不滑行。快甩的初速限制在每秒约 344°，缩放时保持相同的角速度上限。
  const speed = Math.hypot(vx, vy)
  if (idleMs >= 100 || speed < 0.025 || radius <= 0) return null
  const scale = Math.min(1, radius * 0.006 / speed) * Math.exp(-Math.max(0, idleMs - 16) / 30)
  return { vx: vx * scale, vy: vy * scale }
}

export function glideView(view: GlobeView, velocity: DragVelocity, ms: number, radius: number) {
  // 和深空星海一样每秒按 exp(-4.5t) 衰减。积分求位移，刷新率不影响滑行距离。
  const decay = Math.exp(-0.0045 * ms)
  const travel = (1 - decay) / 0.0045
  const next = dragView(view, velocity.vx * travel, velocity.vy * travel, radius)
  const vx = velocity.vx * decay
  const vy = Math.abs(next[1]) === 75 ? 0 : velocity.vy * decay
  return { view: next, velocity: Math.hypot(vx, vy) < 0.002 ? null : { vx, vy } }
}
