// 喵星工坊用到的汇总计算。上游这些函数放在公共的 probe-overview / probe-health 里，
// 本 fork 的公共模块口径不同（按台算月成本、额度汇总直接读 traffic_used 等），
// 这里按上游的调用方式包一层，底下尽量用本 fork 已有的口径：
// 续费价格走 renewalPriceCny（外币没有换算价时不当人民币相加），永久续费不算到期也不算月成本，
// 延迟只算 IPv4 目标（primaryPing），健康分与其他主题同一份 serverHealth。
import { primaryPing } from '../ping-groups.ts'
import { CYCLE_MONTHS, isPermanent, renewalPriceCny } from '../renewal.ts'
import { serverHealth as sharedServerHealth, type HealthResult } from '../server-health.ts'
import type { ProbeServer } from '../types.ts'

export { connectionTotals, formatCapacity, formatSize } from '../probe-overview.ts'
export { upcomingExpiries } from '../renewal.ts'
export { resourcePercentage } from '../server-health.ts'

export const PROBE_LATENCY_GOOD_MS = 100
export const PROBE_LATENCY_FAIR_MS = 200

type PingServer = Pick<ProbeServer, 'online' | 'ping'>

/**
 * 在线服务器的网络质量：每台取各探测目标当前延迟的平均（失败的不计），
 * 再按 <100 / <200 / 其余（含全部超时）分三档；丢包取所有目标的平均。没有任何探测时返回 undefined。
 */
export function latencySummary(servers: PingServer[]) {
  const per = servers
    .map((server) => ({ server, ping: primaryPing(server.ping) }))
    .filter(({ server, ping }) => server.online && ping.length > 0)
    .map(({ ping }) => {
      const ok = ping.filter((p) => p.current_ms >= 0).map((p) => p.current_ms)
      const loss = ping.map((p) => p.loss_pct ?? 0)
      return {
        ms: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : undefined,
        loss: loss.reduce((a, b) => a + b, 0) / loss.length,
      }
    })
  if (!per.length) return undefined
  const ok = per.filter((p) => p.ms !== undefined).map((p) => p.ms!)
  return {
    avgMs: ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : undefined,
    avgLoss: per.reduce((a, p) => a + p.loss, 0) / per.length,
    good: per.filter((p) => p.ms !== undefined && p.ms < PROBE_LATENCY_GOOD_MS).length,
    fair: per.filter((p) => p.ms !== undefined && p.ms >= PROBE_LATENCY_GOOD_MS && p.ms < PROBE_LATENCY_FAIR_MS).length,
    poor: per.filter((p) => p.ms === undefined || p.ms >= PROBE_LATENCY_FAIR_MS).length,
  }
}

/** 按续费周期折算的月均成本（人民币）；永久、没填价格或周期、价格不大于 0 的不计。一台都没有时返回 undefined。 */
export function monthlyCost(servers: Array<Pick<ProbeServer, 'renewal_price' | 'renewal_price_cny' | 'renewal_currency' | 'renewal_cycle'>>): number | undefined {
  let total = 0
  let any = false
  for (const server of servers) {
    if (isPermanent(server)) continue
    const months = CYCLE_MONTHS[server.renewal_cycle ?? 'month']
    const price = renewalPriceCny(server)
    if (!months || !Number.isFinite(months) || !price || price <= 0) continue
    total += price / months
    any = true
  }
  return any ? total : undefined
}

/** 设了限额的服务器本期用量合计；used 由调用方按计费口径给。一台都没设限额时返回 undefined。 */
export function quotaSummary<T extends { traffic_limit?: number }>(servers: T[], used: (server: T) => number | undefined, warnPct = 80) {
  const limited = servers.filter((server) => (server.traffic_limit ?? 0) > 0)
  if (!limited.length) return undefined
  let totalUsed = 0
  let totalLimit = 0
  let warn = 0
  for (const server of limited) {
    const u = used(server) ?? 0
    totalUsed += u
    totalLimit += server.traffic_limit!
    if ((u / server.traffic_limit!) * 100 >= warnPct) warn++
  }
  return { used: totalUsed, limit: totalLimit, pct: (totalUsed / totalLimit) * 100, servers: limited.length, warn }
}

const ISSUE_EN: Record<string, string> = {
  服务器离线: 'Server offline',
  CPU压力过高: 'Critical CPU usage',
  CPU压力偏高: 'High CPU usage',
  内存压力过高: 'Critical Memory usage',
  内存压力偏高: 'High Memory usage',
  硬盘压力过高: 'Critical Disk usage',
  硬盘压力偏高: 'High Disk usage',
  网络延迟过高: 'Very high latency',
  网络延迟偏高: 'High latency',
  丢包严重: 'Severe packet loss',
  存在丢包: 'Packet loss',
  流量额度即将耗尽: 'Quota almost exhausted',
  流量额度偏高: 'High traffic usage',
  服务器已到期: 'Server expired',
  服务器即将到期: 'Renewal due soon',
}

/** 健康分与其他主题同一份算法；英文界面只把问题说明换成英文。 */
export function serverHealth(server: ProbeServer, zh = true): HealthResult {
  const result = sharedServerHealth(server)
  return zh ? result : { ...result, issues: result.issues.map((issue) => ISSUE_EN[issue] ?? issue) }
}
