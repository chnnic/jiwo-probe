// /api/series?metric=system 的点列摊成定长数组（移植自上游的 conn-sparkline.ts、resource-history.ts、probe-ranges.ts）。
// 接口每个指标只给有样本的桶 {t, value}；没样本的桶记 null，线在那里断开，不补 0，否则会画出假的谷底。
import type { ProbeConnHistory } from '../types.ts'

export type ProbeMetricPoint = { t: number; value: number }

export type ResourceSeriesInput = {
  cpu_pct?: ProbeMetricPoint[]
  mem_used?: ProbeMetricPoint[]
  mem_total?: ProbeMetricPoint[]
  disk_used?: ProbeMetricPoint[]
  disk_total?: ProbeMetricPoint[]
}

export type ResourceHistory = {
  times: number[]
  cpu: (number | null)[]
  mem: (number | null)[]
  disk: (number | null)[]
}

/** 每个桶的起点（unix 秒），从旧到新 */
function bucketTimes(generatedAt: number, bucketSec: number, buckets: number): number[] {
  const end = generatedAt - (generatedAt % bucketSec)
  return Array.from({ length: buckets }, (_, i) => end - (buckets - 1 - i) * bucketSec)
}

/** 连接数：与列表的 conn_history 同形，另带每个桶的起点给横轴和悬停提示用 */
export function connHistoryFromSeries(
  tcp: ProbeMetricPoint[] | undefined,
  udp: ProbeMetricPoint[] | undefined,
  generatedAt: number,
  bucketSec: number,
  buckets: number,
): ProbeConnHistory & { times: number[] } {
  const times = bucketTimes(generatedAt, bucketSec, buckets)
  const pick = (points?: ProbeMetricPoint[]) => {
    const byTime = new Map((points ?? []).map((p) => [p.t, Math.round(p.value)]))
    return times.map((t) => byTime.get(t) ?? null)
  }
  return { tcp: pick(tcp), udp: pick(udp), times }
}

const round1 = (v: number) => Math.round(v * 10) / 10
const clampPct = (v: number) => Math.min(100, Math.max(0, v))

/** CPU / 内存 / 硬盘使用率：内存、硬盘按同一个桶的已用和总量换算，总量缺失或为 0 的桶记 null */
export function resourceHistoryFromSeries(
  series: ResourceSeriesInput | undefined,
  generatedAt: number,
  bucketSec: number,
  buckets: number,
): ResourceHistory {
  const times = bucketTimes(generatedAt, bucketSec, buckets)
  const byTime = (points?: ProbeMetricPoint[]) => new Map((points ?? []).map((p) => [p.t, p.value]))
  const cpu = byTime(series?.cpu_pct)
  const ratio = (used?: ProbeMetricPoint[], total?: ProbeMetricPoint[]) => {
    const u = byTime(used)
    const tot = byTime(total)
    return times.map((t) => {
      const a = u.get(t)
      const b = tot.get(t)
      if (typeof a !== 'number' || typeof b !== 'number' || b <= 0) return null
      return round1(clampPct((a / b) * 100))
    })
  }
  return {
    times,
    cpu: times.map((t) => {
      const v = cpu.get(t)
      return typeof v === 'number' ? round1(clampPct(v)) : null
    }),
    mem: ratio(series?.mem_used, series?.mem_total),
    disk: ratio(series?.disk_used, series?.disk_total),
  }
}

/** 接口还没回来时的兜底桶数，与主控 probeSeriesRangeFor 一致 */
export function probeRangeBucketCount(key: string): number {
  if (key === '1h') return 12
  if (key === '6h') return 36
  if (key === '24h') return 48
  const days = Number.parseInt(key, 10)
  return days <= 3 ? days * 24 : days * 12
}
