import { serverUnprobed, type ProbedNames } from '../forward-model.ts'
import type { ForwardChainData, ForwardChainServerData } from '../types.ts'

export type RackHealthState = 'ok' | 'unknown' | 'fault'

/** unprobed 由 markUnprobedServers 标上：这台没被探测过，不是故障 */
type RackServer = ForwardChainServerData & { unprobed?: boolean }

// 出口没有下一跳时没有出向探测。由流量补全的中转组也没有逐机健康数据。
export function getServerRackState(
  srv: RackServer,
  role: 'entry' | 'mid' | 'exit',
  isInferredMid?: boolean
): RackHealthState {
  if (isInferredMid || srv.unprobed) return 'unknown'
  if (srv.healthy) return 'ok'
  if (role === 'exit' && srv.to_next_ms === 0 && (srv.loss_pct ?? 0) === 0) {
    return 'unknown'
  }
  return 'fault'
}

export function isUnprobed(srv: ForwardChainServerData): boolean {
  return (srv as RackServer).unprobed === true
}

/**
 * 给「未探测」的成员打上标记（判断同其他主题的转发链视图，见 forward-model.ts 的 serverUnprobed）：
 * 不在探针服务器列表里、又没有任何探测结果的机器，主控下发 healthy=false，但它不是不可达。
 * 没有需要标记的成员时原样返回，免得每一帧都换一批新对象。
 */
export function markUnprobedServers<T extends Pick<ForwardChainData, 'groups'>>(chains: T[], probed: ProbedNames): T[] {
  let touched = false
  const next = chains.map((chain) => {
    let chainTouched = false
    const groups = (chain.groups ?? []).map((group) => {
      if (!(group.servers ?? []).some((server) => serverUnprobed(server, probed))) return group
      chainTouched = true
      return { ...group, servers: group.servers.map((server) => (serverUnprobed(server, probed) ? { ...server, unprobed: true } : server)) }
    })
    if (!chainTouched) return chain
    touched = true
    return { ...chain, groups }
  })
  return touched ? next : chains
}
