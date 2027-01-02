import type { ForwardChainData, ProbeBucket } from '../types'
import { completeTrend, groupHealth, hopTone, routeFork, type HopTone, type ProbedNames } from '../forward-model.ts'

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const ms = (value?: number) => finite(value) && value > 0 ? `${Math.round(value)} ms` : '—'

/**
 * 转发链卡片上的端到端走势：和服务器卡片的延迟、丢包走势用同一套画法（plotPing），所以整理成同样的格子。
 * 只取可信的那几格（completeTrend）；没有延迟也没有丢包的格是无数据，留空；没有延迟但有丢包的按超时画。
 * times 是每格结束的时间（毫秒），和服务器卡片的时间轴同一口径。
 */
export function chainTrendRow(chain: Pick<ForwardChainData, 'trend' | 'bucket_sec'>, nowMs = Date.now()) {
  const bucketSec = finite(chain.bucket_sec) && chain.bucket_sec > 0 ? chain.bucket_sec : 300
  const trend = completeTrend(chain, nowMs)
  const row = trend.map((point): ProbeBucket | undefined => {
    const latency = finite(point.e2e_ms) && point.e2e_ms > 0 ? point.e2e_ms : undefined
    const loss = finite(point.loss) && point.loss >= 0 ? point.loss : undefined
    if (latency === undefined && !loss) return undefined
    return { ms: latency ?? -1, loss: loss ?? 0 }
  })
  return { row, times: trend.map(point => (point.ts + bucketSec) * 1000), bucketSec, minutes: Math.round(trend.length * bucketSec / 60) }
}

export type ChainHopRoute = { name: string; via: string; selected: boolean; tone: HopTone; value: string }
export type ChainHop = {
  role: 'entry' | 'mid' | 'exit'
  name: string
  /** 「2/3 可用」「未探测」；出口组不参与判断，留空 */
  health: string
  /** 到下一组的延迟着色；出口组没有下一组，是 end */
  tone: HopTone | 'end'
  value: string
  /** 选路段从这一组分叉时才有 */
  routes?: ChainHopRoute[]
  policy?: string
}

/** 卡片上的转发路径：每组一行，写可用台数和到下一组的延迟；判断口径与共用的转发链视图一致。 */
export function chainHops(chain: ForwardChainData, probed?: ProbedNames): ChainHop[] {
  const fork = routeFork(chain)
  return chain.groups.map((group, index) => {
    const health = groupHealth(group, probed)
    const known = health ? health.total - health.unprobed : 0
    const unprobed = !!health && health.total > 0 && known === 0
    const parts = !health ? [] : [
      known > 0 ? `${health.healthy}/${known} 可用` : health.total > 0 ? '未探测' : '0/0 可用',
      health.walled > 0 ? `${health.walled} 被墙` : '',
      known > 0 && health.unprobed > 0 ? `${health.unprobed} 未探测` : '',
    ]
    const last = index === chain.groups.length - 1
    const tone = last ? 'end' as const : hopTone(group, probed)
    const forked = fork?.hop === index
    return {
      role: group.role, name: group.name, health: parts.filter(Boolean).join(' · '), tone,
      // 分叉的一组，延迟写在各条路上
      value: last || forked ? '' : tone === 'down' ? '中断' : unprobed ? '未探测' : ms(group.to_next_ms),
      ...(forked && fork && {
        policy: fork.policy,
        routes: fork.routes.map(route => ({
          name: route.name, via: route.via.length ? route.via.join(' → ') : '直连', selected: route.selected, tone: route.tone, value: ms(route.latency_ms),
        })),
      }),
    }
  })
}

/** 进度条的占比：端到端延迟按 320 ms 满格（160 ms 是偏慢线，正好在一半），丢包按 10% 满格（5% 是提醒线）。 */
export const latencyPct = (value?: number) => finite(value) && value > 0 ? Math.min(100, value / 320 * 100) : undefined
export const lossPct = (value?: number) => finite(value) && value >= 0 ? Math.min(100, value * 10) : undefined
