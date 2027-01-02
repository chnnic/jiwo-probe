import type { ProbeBucket, ProbePayload, ProbePingSeries } from '../types'
import { isIpv6Ping, isPingAverage, pingTargetOptions, type PingTargetOption } from '../ping-groups.ts'
import { probeRangeBucketSec } from '../probe-ranges.ts'
import { bucketTimes } from '../cosmos/cosmos-model.ts'
import type { ReturnRouteLine } from '../return-routes'
import { buildSmoothSeries } from '../cosmos/spline.ts'

type SeriesPayload = {
  success: boolean
  generated_at?: number
  bucket_sec?: number
  all_series?: ProbePingSeries[]
  series?: ProbePingSeries
}
export type CardHistory = {
  generatedAt: number
  bucketSec: number
  series: ProbePingSeries[]
  byKey: Map<string, ProbeBucket[]>
}

const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
const sampled = (b?: ProbeBucket) => valid(b?.ms) || valid(b?.loss)
const timedOut = (ms?: number, loss?: number) => typeof ms === 'number' && Number.isFinite(ms) && ms < 0 && valid(loss)
const DAY = 86400

/** 卡片和详情用同一批真实探测点。按 key 对齐，分组平均沿用卡片的 IPv4 / IPv6 口径。 */
export function parseCardHistory(payload: SeriesPayload, now: number): CardHistory | undefined {
  if (!payload?.success) return
  const bucketSec = payload.bucket_sec ?? probeRangeBucketSec('24h')
  if (!Number.isInteger(bucketSec) || bucketSec <= 0 || bucketSec > DAY) return
  const generatedAt = valid(payload.generated_at) && payload.generated_at > 0 && payload.generated_at < 1e11
    ? Math.floor(payload.generated_at) : Math.floor(now / 1000)
  const limit = Math.floor(DAY / bucketSec)
  const all = Array.isArray(payload.all_series) ? payload.all_series : []
  const series = all.flatMap(s => {
    if (!Array.isArray(s?.buckets)) return []
    const key = typeof s.key === 'string' ? s.key.trim() : ''
    const label = typeof s.label === 'string' && s.label.trim() ? s.label : key
    if (!label || isPingAverage(key)) return []
    return [{ ...s, key, label, buckets: s.buckets.slice(-limit) }]
  })
  // 旧主控可能只下发一条整机平均线。只能给平均目标用，不能拿来替代某条探测线路。
  const single = payload.series
  if (!series.length && single && Array.isArray(single.buckets)) {
    const key = single.key?.trim() || '__avg__'
    const buckets = single.buckets.slice(-limit)
    const label = key === '__avg__' ? '平均延迟' : single.label
    if (label && buckets.some(sampled)) return { generatedAt, bucketSec, series: [{ ...single, key, label, buckets }], byKey: new Map([[key, buckets]]) }
  }
  if (!series.some(s => s.buckets.some(sampled))) return
  const byKey = new Map<string, ProbeBucket[]>()
  for (const option of pingTargetOptions(series)) {
    if (option.series) byKey.set(option.key, option.series.buckets)
  }
  return { generatedAt, bucketSec, series, byKey }
}

// 只信探测点或主控目标的明确运营商，不按显示名、顺序或城市猜测。缺少某个 IP 版本的回程时不借用另一版。
export function matchedRoute(target: PingTargetOption | undefined, lines: ReturnRouteLine[], tri?: ProbePayload['tri_isp']) {
  if (!target?.series || target.scope === 'intl' || isPingAverage(target.key)) return
  const ipv6 = isIpv6Ping(target.series)
  const fromController = tri?.enabled && Array.isArray(tri.targets) && tri.targets.find(item => item?.key?.trim() === target.key)
  const carrier = (target.series.isp?.trim() || (fromController && fromController.isp) || '').trim().toLowerCase()
  const line = lines.find(line => line.carrier === carrier)
  if (!line) return
  const route = ipv6 ? line.v6 : line.known ? line : undefined
  if (!route) return
  return { line, type: route.routeType, premium: route.premium }
}

/** 平均延迟、内地延迟有时会指向同一个 IPv6 平均目标。只合并确实同 key 的行，缺测的目标仍各自保留。 */
export function uniqueV6Rows<T extends { target?: PingTargetOption }>(groups: T[]) {
  return groups.filter(({ target }, index) => !target || groups.findIndex(row => row.target?.key === target.key) === index)
}

export function lossLevel(loss?: number) {
  if (!valid(loss)) return 'missing'
  return loss === 0 ? 'zero' : loss < 1 ? 'yellow' : loss < 5 ? 'orange' : 'red'
}

export function lossText(loss?: number) {
  if (!valid(loss)) return '—'
  if (loss > 0 && loss < .01) return '<0.01%'
  // 临界值不可四舍五入到另一种告警颜色。
  if (loss < 1 && loss > .99) return '<1%'
  if (loss < 5 && loss > 4.99) return '<5%'
  return Number(loss.toFixed(2)) + '%'
}

export function latencyText(ms?: number, loss?: number) {
  return valid(ms) ? Math.round(ms) + ' ms' : timedOut(ms, loss) ? '超时' : '—'
}

function rangeText(seconds: number) {
  if (seconds % 60) return '近' + seconds + '秒'
  const minutes = seconds / 60
  const hours = Math.floor(minutes / 60)
  return '近' + (hours ? hours + '小时' : '') + (minutes % 60 ? minutes % 60 + '分' + (hours ? '' : '钟') : '')
}

/** 一张卡只用一套时间轴，短序列向右对齐，不跨缺口画线，也不把 1 小时快照拉伸成 24 小时。 */
export function pingWindow(targets: (PingTargetOption | undefined)[], history: CardHistory | undefined, updatedAt: number) {
  const remote = targets.map(target => target && history?.byKey.get(target.key))
  const useHistory = !!history && remote.some(row => row?.some(sampled))
  const rows = useHistory ? remote : targets.map(target => target?.series?.buckets?.slice(-12))
  const bucketSec = useHistory ? history.bucketSec : probeRangeBucketSec('1h')
  const generatedAt = useHistory ? history.generatedAt : Math.floor(updatedAt / 1000)
  const count = Math.max(0, ...rows.map(row => row?.length ?? 0))
  const times = bucketTimes(count, generatedAt, bucketSec)
  const label = count && rows.some(row => row?.some(sampled)) ? rangeText(count * bucketSec) : '暂无历史'
  return {
    label, times, bucketSec, useHistory,
    // 保留完整历史桶的引用，实时数值更新时不用重新生成曲线。
    rows: rows.map(row => row?.length === count ? row : Array.from({ length: count }, (_, i) => row?.[i + row.length - count])),
  }
}

/** 详情复用被点击线路的时间段。返回的桶数不足时，按实际长度选择时间范围。 */
export function detailHistory(key: string, snapshot: ProbePingSeries[], history: CardHistory | undefined, updatedAt: number) {
  const row = history?.byKey.get(key)
  if (!history || !row?.some(sampled)) {
    return { range: '1h' as const, series: snapshot, generatedAt: Math.floor(updatedAt / 1000), bucketSec: probeRangeBucketSec('1h') }
  }
  const seconds = row.length * history.bucketSec
  const range = seconds <= 3600 ? '1h' : seconds <= 21600 ? '6h' : '24h'
  const series = history.series.map(s => s.buckets.length <= row.length ? s : { ...s, buckets: s.buckets.slice(-row.length) })
  return { range, series, generatedAt: history.generatedAt, bucketSec: history.bucketSec } as const
}

type Slot = ProbeBucket | undefined
export function plotPing(row: Slot[]) {
  const values = row.map(b => valid(b?.ms) ? b.ms : null)
  const samples = values.filter(valid)
  const peak = samples.length ? Math.max(...samples) : undefined
  const low = samples.length ? Math.min(...samples) : 0
  const spread = Math.max(2, (peak ?? 0) - low, low * .08)
  const fractions = row.map((_, i) => (i + .5) / row.length)
  // 每个点画在自己那一格的中间（和丢包柱对齐），首尾两格各空出半格；格子少时（转发链一小时 12 格）折线两头明显够不到
  // 时间轴的两端，所以首尾有样本时把折线平着接到边上。
  const curve = buildSmoothSeries([values[0] ?? null, ...values, values[values.length - 1] ?? null], {
    width: 360, height: 32, padTop: 12, padBottom: 2,
    min: peak === 0 ? -1 : Math.max(0, (peak ?? 0) - spread * 1.18), max: peak ?? 1, xFractions: [0, ...fractions, 1],
  })
  // 同一行的丢包按峰值缩放，非零至少留 3px，0% 只画淡基线，整格无数据留空。
  const scale = Math.max(5, ...row.map(b => valid(b?.loss) ? b.loss : 0))
  const bars = { zero: '', yellow: '', orange: '', red: '' }
  let timeouts = ''
  const width = 360 / Math.max(1, row.length) * .74
  row.forEach((b, i) => {
    if (!b || !valid(b.loss)) return
    const x = 360 * fractions[i]
    if (timedOut(b.ms, b.loss)) timeouts += 'M' + x.toFixed(2) + ' 23v6'
    const level = lossLevel(b.loss)
    if (level === 'missing') return
    const height = b.loss === 0 ? 1.6 : 3 + 12 * b.loss / scale
    bars[level] += 'M' + (x - width / 2).toFixed(2) + ' 16v-' + height.toFixed(2) + 'h' + width.toFixed(2) + 'V16Z'
  })
  return { ...curve, bars, timeouts, peak, peakX: peak === undefined ? 0 : fractions[values.indexOf(peak)], hasSamples: row.some(sampled) }
}
