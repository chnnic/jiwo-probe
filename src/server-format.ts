import type { ProbeBucket, ProbePingSeries, ProbeServer } from './types.ts'
import { expiryTimestamp } from './renewal.ts'
import { primaryPing } from './ping-groups.ts'
import { trafficBase } from './traffic-display.ts'

export function formatAxisDateTime(unixSeconds: number, showMinutes = true): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    ...(showMinutes ? { minute: '2-digit' } : {}),
    hour12: false,
  }).format(new Date(unixSeconds * 1000))
}


/**
 * unit 是服务器的流量进制（traffic_unit），只有流量才传：decimal 按 1000 进位；
 * binary 按 1024、标 KiB / MiB / GiB；不传（内存、硬盘，以及进制混着的多台合计）按 1024、标 GB。
 */
export function bytes(value = 0, decimal = true, unit?: string): string {
  const base = trafficBase(unit)
  const units = unit === 'binary' ? ['B', 'KiB', 'MiB', 'GiB', 'TiB'] : ['B', 'KB', 'MB', 'GB', 'TB']
  let n = Math.max(0, value)
  let i = 0
  while (n >= base && i < units.length - 1) {
    n /= base
    i++
  }
  if (i === 4) {
    return `${Math.abs(n - Math.round(n)) < 1e-9 ? n.toFixed(0) : n.toFixed(2)} ${units[i]}`
  }
  // 整数不标 .0 (如 1000 GB 而非 1000.0 GB, 含 toFixed 后恰为 X.0 的值)
  let out = n.toFixed(decimal && i >= 2 ? 1 : 0)
  if (out.endsWith('.0')) out = out.slice(0, -2)
  return `${out} ${units[i]}`
}

/** 内存、硬盘的「已用 / 总量」，两个数共用总量的单位（0.4 / 1.9 GB、374 / 968 MB），按 1024 进位；没有总量时返回 undefined */
export function usagePair(used?: number, total?: number): string | undefined {
  if (used === undefined || !total || !Number.isFinite(total) || total <= 0) return undefined
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let divisor = 1
  let index = 0
  while (total / divisor >= 1024 && index < units.length - 1) {
    divisor *= 1024
    index++
  }
  const text = (value: number) => {
    const size = Math.max(0, value) / divisor
    return size >= 100 || index === 0 ? size.toFixed(0) : size.toFixed(1)
  }
  return `${text(used)} / ${text(total)} ${units[index]}`
}

export function expiring(server: ProbeServer): boolean {
  const expiry = expiryTimestamp(server)
  if (expiry === undefined) return false
  const days = (expiry - Date.now()) / 86400000
  return days >= 0 && days <= 30
}

export function expired(server: ProbeServer): boolean {
  const expiry = expiryTimestamp(server)
  return expiry !== undefined && expiry < Date.now()
}

export function remainingDays(value?: string): string {
  if (!value) return ''
  const days = Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000)
  if (days < 0) return `已过期 ${Math.abs(days)} 天`
  if (days === 0) return '今天到期'
  return `剩余 ${days} 天`
}

export function regionFlag(region?: string): string {
  const points = [...(region?.trim() || '')].map((char) => char.codePointAt(0) || 0)
  if (points.length === 2 && points.every((point) => point >= 0x1f1e6 && point <= 0x1f1ff)) return region!.trim()
  const country = region
    ?.trim()
    .split(/[·,\s]+/)[0]
    ?.toUpperCase()
  if (!country || !/^[A-Z]{2}$/.test(country)) return ''
  return String.fromCodePoint(...[...country].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65))
}

/**
 * 服务器所在地区：管理员在主控探针设置里手动选的国旗（region）优先；region_country 是许可证服务
 * 按 IP 网段自动识别的，只在没手动选时兜底。反过来的话 IP 库认错国家时手动改了也不生效。
 */
export function probeRegion(server: { region?: string; region_country?: string }): string {
  return server.region?.trim() || server.region_country?.trim() || ''
}

export function hasLeadingFlag(value: string): boolean {
  return /^\p{Regional_Indicator}{2}/u.test(value.trim())
}

export function regionLabel(server: ProbeServer): string {
  const city = server.region_city?.trim()
  const area = server.region_name?.trim()
  const country = server.region_country?.trim()
  if (!city && !area) return ''
  return [city, area].filter(Boolean).join(' · ')
}

export function regionCountryLabel(server: ProbeServer): string {
  return server.region_country?.trim() || ''
}

export function pct(used = 0, total = 0): number {
  return total > 0 ? Math.min(100, (used * 100) / total) : 0
}

/**
 * 负载（loadavg）是按逻辑 CPU 计的：4 核 8 线程的机器负载到 8 才算满。
 * 主控的 cpu_cores 是物理核数、cpu_threads 是逻辑 CPU 数，换算负载占比要用后者；
 * 老 agent 没报线程数时退回核数。
 */
export function logicalCpus(server: { cpu_cores?: number; cpu_threads?: number }): number | undefined {
  const counts = [server.cpu_threads, server.cpu_cores].filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0)
  return counts.length ? Math.max(...counts) : undefined
}


/** 整机平均（只算 IPv4 目标，见 primaryPing） */
export function averagePing(allSeries: ProbePingSeries[]): ProbePingSeries {
  const series = primaryPing(allSeries)
  const count = series[0]?.buckets.length || 0
  const buckets: ProbeBucket[] = Array.from({ length: count }, (_, index) => {
    const values = series.map((item) => item.buckets[index]).filter(Boolean)
    const ms = values.filter((v) => v.ms >= 0).map((v) => v.ms)
    const loss = values.filter((v) => v.loss >= 0).map((v) => v.loss)
    return {
      ms: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : -1,
      loss: loss.length ? loss.reduce((a, b) => a + b, 0) / loss.length : -1,
    }
  })
  const current = series.filter((item) => item.current_ms >= 0).map((item) => item.current_ms)
  return {
    key: '__avg__',
    label: '平均',
    current_ms: current.length ? current.reduce((a, b) => a + b, 0) / current.length : -1,
    loss_pct: series.length ? series.reduce((sum, item) => sum + item.loss_pct, 0) / series.length : 0,
    buckets,
  }
}


export function lossScale(rows: Array<Record<string, string | number | null>>) {
  const peak = Math.max(
    0,
    ...rows.flatMap((row) =>
      Object.entries(row)
        .filter(([key]) => key !== 'time')
        .map(([, value]) => (typeof value === 'number' ? value : 0)),
    ),
  )
  const scales = [
    { max: 0.1, step: 0.025 },
    { max: 0.2, step: 0.05 },
    { max: 0.5, step: 0.1 },
    { max: 1, step: 0.25 },
    { max: 2, step: 0.5 },
    { max: 5, step: 1 },
    { max: 10, step: 2 },
    { max: 20, step: 5 },
    { max: 50, step: 10 },
    { max: 100, step: 25 },
  ]
  const selected = scales.find((item) => peak <= item.max) ?? scales[scales.length - 1]
  return {
    max: selected.max,
    ticks: Array.from(
      { length: Math.round(selected.max / selected.step) + 1 },
      (_, index) => Number((index * selected.step).toFixed(3)),
    ),
  }
}


export function formatLossTick(value: number): string {
  const digits = value < 0.1 ? 3 : value < 1 ? 2 : value < 10 ? 1 : 0
  // 只去小数点后的末尾 0；整数刻度不能动（100 → 1、50 → 5 的错）
  const text = value.toFixed(digits)
  return `${text.includes('.') ? text.replace(/\.?0+$/, '') : text}%`
}

/**
 * 服务器搜索：在名称、地区（代码、名称、城市、国家）、服务商里找，不分大小写；
 * 空格隔开的多个词要全部命中（「hk 电信」）。空查询算命中。
 */
export function matchesServerSearch(server: Pick<ProbeServer, 'name' | 'region' | 'region_name' | 'region_city' | 'region_country' | 'provider_name'>, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = [server.name, server.region, server.region_name, server.region_city, server.region_country, server.provider_name].filter(Boolean).join(' ').toLowerCase()
  return words.every(word => haystack.includes(word))
}
