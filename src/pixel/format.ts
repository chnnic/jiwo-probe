// 喵星工坊的速率和流量写法：流量以 GB / GiB 起算、按各台的进制；网速跟随全站网速单位。
import type { ProbeServer } from '../types.ts'
import { DEFAULT_NETWORK_SPEED_UNIT, formatNetworkSpeed, type NetworkSpeedUnit } from '../network-speed.ts'
import { billableTraffic, trafficBase } from '../traffic-display.ts'

let speedUnit: NetworkSpeedUnit = DEFAULT_NETWORK_SPEED_UNIT

/** 全站网速单位（PROBE_NETWORK_SPEED_UNIT）。画布里的文字不在 React 里，页面渲染时在这里记一份。 */
export function setNetSpeedUnit(unit: NetworkSpeedUnit): void {
  speedUnit = unit
}

export function billingTrafficUsed(server: ProbeServer): number {
  return billableTraffic(server) ?? server.traffic_used_up ?? 0
}

/** 入参是字节每秒，按全站网速单位显示（默认 Mbps，可改成 MB/s） */
export function formatNetSpeed(bytesPerSec: number): string {
  return formatNetworkSpeed(bytesPerSec, speedUnit)
}

/** 转发链的实时速率，与机房里的网速同一单位 */
export const formatBitSpeed = formatNetSpeed

/** 机房地板、标签上的短写法（4.6M、381K），数值与 formatNetSpeed 同一单位 */
export function compactNetSpeed(bytesPerSec: number): string {
  const value = speedUnit === 'bits' ? bytesPerSec * 8 : bytesPerSec
  const base = speedUnit === 'bits' ? 1000 : 1024
  if (!(value > 0)) return '0K'
  const m = value / base ** 2
  if (m >= 1000) return `${(m / base).toFixed(1)}G`
  if (m >= 10) return `${Math.round(m)}M`
  if (m >= 1) return `${m.toFixed(1)}M`
  return `${Math.round(value / base)}K`
}

export function formatTrafficCompact(
  bytes: number,
  unit?: string
): string {
  const divisor = trafficBase(unit)
  const units = unit === 'binary' ? ['GiB', 'TiB', 'PiB'] : ['GB', 'TB', 'PB']
  if (!bytes || bytes <= 0) return `0 ${units[0]}`
  let val = bytes / divisor ** 3
  let i = 0
  // 到 1000 就进下一级(除数仍是 1024):「1000 GB」四位数太长,探针卡片里会把前面的标签挤成省略号
  while (val >= 1000 && i < units.length - 1) {
    val /= divisor
    i++
  }
  const digits = val < 10 ? 1 : 0 // 小值留 1 位,大值取整
  return `${val.toFixed(digits).replace(/\.0$/, '')} ${units[i]}`
}
