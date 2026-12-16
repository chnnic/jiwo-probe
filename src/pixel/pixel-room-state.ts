import { latencySummary } from './pixel-overview.ts'
import { pixelRouteLines } from './pixel-detail-data.ts'
import type { ProbeServer } from '../types.ts'

// 只有机房、机柜数量和地图坐标决定寻路。实时指标和报警不应中断在途巡检。
export function roomLayoutKey(
  rooms: { roomKey: string; cx: number; cy: number; servers: unknown[] }[]
) {
  return JSON.stringify(
    rooms.map((r) => [r.roomKey, r.cx, r.cy, r.servers.length])
  )
}

export function estimateDesktopCardH(
  server: ProbeServer,
  roomServerCount: number
): number {
  if (!server.online) return roomServerCount > 1 ? 148 : 118
  let h = 246
  const routes = pixelRouteLines(server)
  if (routes.length) h += 34
  // IPv6 走另一条线的那一家多写一行「v6 线路」
  if (routes.some((line) => line.differs)) h += 11
  if (roomServerCount > 1) h += 30
  return h
}

// 与地区汇总共用同一统计口径。未配置探测与全部超时分别显示。
export function serverPing(server: ProbeServer, zh: boolean) {
  const quality = latencySummary([server])
  if (!quality)
    return { latency: '—', loss: '—', timedOut: false, hasLoss: false }
  const { avgMs, avgLoss } = quality
  return {
    latency: avgMs !== undefined ? `${avgMs} ms` : zh ? '超时' : 'Timeout',
    loss: `${avgLoss.toFixed(1)}%`,
    timedOut: avgMs === undefined,
    hasLoss: avgLoss > 0,
  }
}

type RackStatus = 'healthy' | 'fast' | 'overload' | 'offline'

function resourcePercent(used?: number, total?: number) {
  if (used == null || !total || total <= 0) return undefined
  return Math.min(100, Math.max(0, (used / total) * 100))
}

// 机柜、名称标签和巡检猫共用同一份快照，避免报警后又按 CPU 选错机器。
export function serverMetrics(s: ProbeServer, zh: boolean) {
  const cpuPct = s.cpu_pct ?? 0
  const memPct = resourcePercent(s.mem_used, s.mem_total)
  const diskPct = resourcePercent(s.disk_used, s.disk_total)
  const trafficUsed = s.traffic_used ?? s.traffic_used_total ?? 0
  const trafficPct =
    s.traffic_limit && s.traffic_limit > 0
      ? (trafficUsed / s.traffic_limit) * 100
      : 0
  const speedBps = (s.download_speed ?? 0) + (s.upload_speed ?? 0)

  // 仅在已超阈值的指标之间比较。使用率相同时优先显示硬盘、内存。
  const resources = [
    { name: zh ? '硬盘' : 'Disk', pct: diskPct, threshold: 92 },
    { name: zh ? '内存' : 'RAM', pct: memPct, threshold: 90 },
    { name: 'CPU', pct: s.cpu_pct, threshold: 85 },
  ]
  let alertPct = 0
  let alertText = ''
  if (s.online) {
    for (const { name, pct, threshold } of resources) {
      if (pct != null && pct >= threshold && pct > alertPct) {
        alertPct = pct
        alertText = `${name} ${pct.toFixed(0)}%`
      }
    }
  }

  let status: RackStatus = 'healthy'
  if (!s.online) status = 'offline'
  else if (alertText) status = 'overload'
  else if (speedBps >= 20 * 1024 * 1024) status = 'fast'

  const cpuText = s.cpu_pct != null ? `CPU ${cpuPct.toFixed(0)}%` : undefined
  let statusText = alertText || cpuText || (zh ? '在线' : 'Online')
  if (!s.online) statusText = zh ? '离线' : 'OFF'

  return {
    status,
    statusText,
    labelStatus: s.online ? alertText : statusText,
    alertPct,
    loadPct: alertPct || cpuPct,
    roomLoad: Math.max(cpuPct, (memPct ?? 0) * 0.82, alertPct),
    trafficPct,
    speedBps,
  }
}

export function roomAlert<T extends { status: RackStatus; alertPct: number }>(
  nodes: T[]
): T | undefined {
  let target: T | undefined
  for (const node of nodes) {
    if (node.status !== 'offline' && node.status !== 'overload') continue
    if (!target || node.alertPct > target.alertPct) target = node
  }
  return target
}

// 保留地理排序，优先在分区边界换行。能合排时不让一个地区独占一行。
export function packRoomRows<T extends { continent: string }>(
  rooms: T[],
  columns: number
): T[][] {
  const rows: T[][] = []
  const capacity = Math.max(1, Math.floor(columns))
  for (let start = 0; start < rooms.length;) {
    const remaining = rooms.length - start
    const count = Math.ceil(remaining / capacity)
    // 给后续行留足位置，并在列数允许时保证每行至少两个机房。
    const minWidth = Math.min(2, Math.floor(remaining / count))
    const min = Math.max(minWidth, remaining - (count - 1) * capacity)
    const max = Math.min(capacity, remaining - (count - 1) * minWidth)
    let width = Math.ceil(remaining / count)
    for (let n = max; n >= min; n--) {
      if (rooms[start + n - 1].continent !== rooms[start + n]?.continent) {
        width = n
        break
      }
    }
    rows.push(rooms.slice(start, start + width))
    start += width
  }
  return rows
}
