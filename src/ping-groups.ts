import type { ProbeBucket, ProbePingSeries } from './types'

/** 主控「延迟丢包探测点」最多选 6 个；Cloudflare 变量仍是 1～3 组。 */
export const MAX_CONTROLLER_PING_TARGETS = 6

export interface PingGroupConfig {
  count: 1 | 2 | 3 | 4 | 5 | 6
  defaultTargets: string[]
  intlTargets: string[]
  /** 主控的探测点（tri_isp）生效时为 true：槽位没命中就显示「—」，不拿国际目标补位（与主控探针页一致）。 */
  strict?: boolean
  /** 主控的探测点生效时带上 Cloudflare 的原设置：这台服务器一个探测点都没探（例如只探海外目标）时改用它。 */
  fallback?: PingGroupConfig
}

/**
 * 安装默认配置：部署脚本会自动创建缺失的 CF 同名变量，安装即启用三组。
 * 需要修改脚本默认值时，只改下面三项；中文、英文逗号或换行均可分隔目标。
 * CF 后台的同名运行时变量仍可覆盖默认值，普通部署不会重置后台自定义设置。
 * Ran 不使用这套卡片配置。
 */
export const PING_GROUP_SCRIPT_VARS: {
  PROBE_PING_GROUP_COUNT: 1 | 2 | 3
  PROBE_PING_DEFAULT_TARGETS: string
  PROBE_PING_INTL_TARGETS: string
} = {
  PROBE_PING_GROUP_COUNT: 3,
  PROBE_PING_DEFAULT_TARGETS: '平均延迟，内地延迟，海外延迟',
  // 依次候补：Cloudflare、Google、Telegram DC5。
  PROBE_PING_INTL_TARGETS: 'intl-web-cloudflare,intl-web-google,intl-tg-dc5',
}

export const PING_GROUP_DEFAULTS: PingGroupConfig = {
  count: PING_GROUP_SCRIPT_VARS.PROBE_PING_GROUP_COUNT,
  defaultTargets: PING_GROUP_SCRIPT_VARS.PROBE_PING_DEFAULT_TARGETS.split(/[,，\n]/).map(value => value.trim()),
  intlTargets: PING_GROUP_SCRIPT_VARS.PROBE_PING_INTL_TARGETS.split(/[,，\n]/).map(value => value.trim()).filter(Boolean),
}

export const PING_AVERAGES = [
  { key: '__avg__', label: '平均延迟', scope: 'all' },
  { key: '__avg_cn__', label: '内地延迟', scope: 'cn' },
  { key: '__avg_intl__', label: '海外延迟', scope: 'intl' },
] as const

/** 主控开启 IPv6 延迟后按服务器追加的目标（key 以 -v6 结尾，名称带「IPv6」），单独成一组平均。 */
export const PING_IPV6_AVERAGE = { key: '__avg_v6__', label: 'IPv6 延迟', scope: 'cn' } as const

export function isIpv6Ping(series: { key?: string; label?: string }): boolean {
  return /(^|[-_:])v6$/i.test(series.key?.trim() || '') || /\bIPv6\b/i.test(series.label || '')
}

/**
 * 整机汇总（平均延迟、内地 / 海外平均、榜单、网络质量、健康分）只算 IPv4 目标：
 * 只有部分服务器开了 IPv6 延迟，混进去会让这几台和其他服务器不可比。全是 IPv6 目标时退回全部。
 */
export function primaryPing<T extends { key?: string; label?: string }>(ping: readonly T[] = []): T[] {
  const ipv4 = ping.filter(item => !isIpv6Ping(item))
  return ipv4.length ? ipv4 : [...ping]
}

const aliases: Record<string, string> = {
  '平均': '__avg__', '平均延迟': '__avg__', '全部平均': '__avg__', avg: '__avg__',
  '内地延迟': '__avg_cn__', '国内延迟': '__avg_cn__', '内地平均': '__avg_cn__', '国内平均': '__avg_cn__', 'avg-cn': '__avg_cn__',
  '海外延迟': '__avg_intl__', '国际延迟': '__avg_intl__', '海外平均': '__avg_intl__', '国际平均': '__avg_intl__', 'avg-intl': '__avg_intl__',
  'ipv6延迟': '__avg_v6__', 'ipv6 延迟': '__avg_v6__', 'ipv6平均': '__avg_v6__', 'ipv6 平均': '__avg_v6__', 'avg-v6': '__avg_v6__',
}

export function normalizePingTarget(value: string): string {
  const trimmed = value.trim()
  const alias = trimmed.toLowerCase()
  return Object.hasOwn(aliases, alias) ? aliases[alias] : trimmed
}

function targetList(value: unknown): string[] | undefined {
  const list = typeof value === 'string' ? value.split(/[,，\n]/) : Array.isArray(value) ? value : []
  if (!list.some(item => typeof item === 'string' && item.trim())) return undefined
  // 默认目标保留空位置：例如“上海电信，，海外平均”的第二组走备用。
  return list.slice(0, 64).map(item => typeof item === 'string' ? normalizePingTarget(item) : '')
}

export function parsePingGroupConfig(input: { count?: unknown; defaultTargets?: unknown; intlTargets?: unknown } = {}): PingGroupConfig {
  const count = Number(input.count)
  return {
    count: count === 1 || count === 2 || count === 3 ? count : PING_GROUP_DEFAULTS.count,
    defaultTargets: (targetList(input.defaultTargets) || PING_GROUP_DEFAULTS.defaultTargets.map(normalizePingTarget)).slice(0, 3),
    // 留空使用上方的三项候补；填入名单后仅按该名单依次补位。
    intlTargets: targetList(input.intlTargets)?.filter(Boolean) || [...PING_GROUP_DEFAULTS.intlTargets],
  }
}

export const DEFAULT_PING_GROUP_CONFIG = parsePingGroupConfig()

/**
 * 主控开了「延迟丢包探测点」（公开接口的 tri_isp，v0.6.5 及更早叫「三网延迟」）时，卡片延迟组以主控选的探测点为准，
 * 覆盖 Cloudflare 运行时变量 PROBE_PING_* 的组数与默认目标；主控没开或没给出任何探测点时原样返回。
 * 原设置留在 fallback 里，供没有任何探测点的服务器使用（见 resolvePingGroups）。
 * 按 key 匹配（展示名可能被改）。顺序就是主控下发的顺序：v0.6.6 起管理员任选 1～6 个、可调顺序、同一家运营商可以选多个；
 * 老主控固定按电信、联通、移动三个槽位下发，同样照原顺序。重复的 key 只留第一个。
 */
export function applyTriIsp(config: PingGroupConfig, tri?: { enabled?: boolean; targets?: Array<{ isp?: string; key?: string }> } | null): PingGroupConfig {
  if (tri?.enabled !== true || !Array.isArray(tri.targets)) return config
  const keys = [...new Set(tri.targets.flatMap(item => item && typeof item.key === 'string' && item.key.trim() ? [item.key.trim()] : []))]
    .slice(0, MAX_CONTROLLER_PING_TARGETS)
  if (!keys.length) return config
  return { count: keys.length as PingGroupConfig['count'], defaultTargets: keys, intlTargets: config.intlTargets, strict: true, fallback: config }
}

export function pingScope(series: ProbePingSeries): 'cn' | 'intl' | 'unknown' {
  const isp = series.isp?.trim().toLowerCase()
  if (isp === 'intl' || /^intl[-_:]/i.test(series.key || '')) return 'intl'
  if (['telecom', 'unicom', 'mobile'].includes(isp || '') || /电信|联通|移动/.test(series.label)) return 'cn'
  // 不把无法分类的自定义目标当作国际目标，以免备用意外落回国内线路。
  return 'unknown'
}

export function pingTargetKey(series: ProbePingSeries): string {
  return series.key?.trim() || `${series.label.trim()}|${series.isp || ''}`
}

export function isPingAverage(key: string): boolean {
  return key === PING_IPV6_AVERAGE.key || PING_AVERAGES.some(average => average.key === key)
}

const mean = (values: number[]) => {
  const valid = values.filter(value => Number.isFinite(value) && value >= 0)
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : -1
}

export function aggregatePingGroup(series: ProbePingSeries[], key: string, label: string): ProbePingSeries {
  const length = Math.max(0, ...series.map(item => item.buckets.length))
  const buckets: ProbeBucket[] = Array.from({ length }, (_, index) => {
    // 各线路可能只有部分历史；按最近一个桶对齐，不把缺失历史当作 0。
    const rows = series.flatMap(item => {
      const bucket = item.buckets[item.buckets.length - length + index]
      return bucket ? [bucket] : []
    })
    return { ms: mean(rows.map(row => row.ms)), loss: mean(rows.map(row => row.loss)) }
  })
  return { key, label, current_ms: mean(series.map(item => item.current_ms)), loss_pct: mean(series.map(item => item.loss_pct)), buckets }
}

export interface PingTargetOption {
  key: string
  label: string
  scope: 'all' | 'cn' | 'intl' | 'unknown'
  series?: ProbePingSeries
}

export function pingTargetOptions(ping: ProbePingSeries[]): PingTargetOption[] {
  const lines = [...new Map(ping.filter(item => !isPingAverage(item.key || '')).map(item => [pingTargetKey(item), item])).values()]
  const primary = primaryPing(lines)
  const ipv6 = lines.filter(isIpv6Ping)
  return [
    ...PING_AVERAGES.map(average => {
      const selected = average.scope === 'all' ? primary : primary.filter(item => pingScope(item) === average.scope)
      return { ...average, series: selected.length ? aggregatePingGroup(selected, average.key, average.label) : undefined }
    }),
    // 没开 IPv6 延迟的服务器不出现这一项，以免每张卡片的下拉都多一个「无目标」。
    ...(ipv6.length ? [{ ...PING_IPV6_AVERAGE, series: aggregatePingGroup(ipv6, PING_IPV6_AVERAGE.key, PING_IPV6_AVERAGE.label) }] : []),
    ...lines.map(item => ({ key: pingTargetKey(item), label: item.label, scope: pingScope(item), series: { ...item, key: pingTargetKey(item) } })),
  ]
}

export type PingChartGroup = 'all' | 'cn' | 'idc' | 'v6'

/** 趋势图「全部 / 内地 / 海外 / IPv6」分组：内地、海外只放 IPv4 线路，IPv6 线路和 IPv6 平均单独一组 */
export function inPingChartGroup(series: ProbePingSeries, group: PingChartGroup): boolean {
  if (group === 'all') return true
  const key = series.key || ''
  if (group === 'v6') return key === PING_IPV6_AVERAGE.key || (!isPingAverage(key) && isIpv6Ping(series))
  if (isPingAverage(key) || isIpv6Ping(series)) return false
  return /电信|联通|移动/.test(series.label) === (group === 'cn')
}

/**
 * 历史接口（/api/series）的线路列表：主控给的平均线把 IPv6 目标也算了进去，
 * 有 IPv6 目标时按 IPv4 目标重算平均，并补一条 IPv6 平均，和卡片口径一致。
 */
export function historyPingSeries(average: ProbePingSeries | undefined, all: ProbePingSeries[] = [], label = '平均'): ProbePingSeries[] {
  const ipv6 = all.filter(isIpv6Ping)
  if (!ipv6.length) return [...(average ? [{ ...average, key: '__avg__', label }] : []), ...all]
  return [
    aggregatePingGroup(primaryPing(all), '__avg__', label),
    aggregatePingGroup(ipv6, PING_IPV6_AVERAGE.key, PING_IPV6_AVERAGE.label),
    ...all,
  ]
}

function matchTarget(value: string, options: PingTargetOption[]): PingTargetOption | undefined {
  const token = normalizePingTarget(value)
  const keyed = options.find(item => item.key === token)
  if (keyed) return keyed.series ? keyed : undefined
  const labels = options.filter(item => item.series && item.label.toLowerCase() === token.toLowerCase())
  // 同名自定义目标不猜，使用 key 即可消歧。
  return labels.length === 1 ? labels[0] : undefined
}

export interface ResolvedPingGroup {
  requested: string
  target?: PingTargetOption
  fallback: boolean
}

/** 这台服务器有没有 IPv6 目标（有才出现 v4 / v6 切换） */
export function hasIpv6Targets(options: PingTargetOption[]): boolean {
  return options.some(item => item.key === PING_IPV6_AVERAGE.key && item.series)
}

/**
 * 卡片切到 v6 时一组显示什么：
 * - 线路换成同一探测点的 IPv6 目标（key 的 -v4 换成 -v6，或 key 加 -v6，或名称加「IPv6」）；这台服务器没探那一条时，
 *   留名称、数值显示「—」（target 为空）；
 * - 平均延迟、内地延迟换成「IPv6 延迟」（IPv6 目标的平均）；
 * - 海外目标和海外延迟没有 IPv6 对应项，保持原样；本来就是 IPv6 的也保持原样。
 */
export function ipv6Counterpart(target: PingTargetOption, options: PingTargetOption[]): { target?: PingTargetOption; label: string } {
  const keep = { target, label: target.label }
  if (target.key === PING_IPV6_AVERAGE.key || target.scope === 'intl') return keep
  if (isPingAverage(target.key)) {
    const average = options.find(item => item.key === PING_IPV6_AVERAGE.key && item.series)
    return { target: average, label: PING_IPV6_AVERAGE.label }
  }
  if (isIpv6Ping(target)) return keep
  const swapped = target.key.replace(/([-_:])v4$/i, '$1v6')
  const keys = swapped === target.key ? [`${target.key}-v6`] : [swapped, `${target.key}-v6`]
  const label = `${target.label.trim()} IPv6`
  const byKey = options.find(item => item.series && keys.includes(item.key))
  if (byKey) return { target: byKey, label: byKey.label }
  const byLabel = options.filter(item => item.series && !isPingAverage(item.key) && item.label.trim().toLowerCase() === label.toLowerCase())
  return byLabel.length === 1 ? { target: byLabel[0], label: byLabel[0].label } : { label }
}

export function resolvePingGroups(options: PingTargetOption[], config: PingGroupConfig, overrides: Array<string | null> = []): ResolvedPingGroup[] {
  // 主控三网延迟：这台服务器一个代表点都没有时，整张卡片退回 Cloudflare 的设置，而不是三行全空。
  if (config.fallback && !config.defaultTargets.some(value => matchTarget(value, options))) return resolvePingGroups(options, config.fallback, overrides)
  const used = new Set<string>()
  const groups = Array.from({ length: config.count }, (_, index): ResolvedPingGroup => ({
    requested: overrides[index] ?? config.defaultTargets[index] ?? '', fallback: false,
  }))
  // 先保留手动选择，再保留所有默认命中项，避免前一组备用占掉后一组的默认目标。
  const order = groups.map((_, index) => index).sort((a, b) => Number(!!overrides[b]) - Number(!!overrides[a]))
  for (const index of order) {
    const group = groups[index]
    const target = matchTarget(group.requested, options)
    if (target && !used.has(target.key)) {
      group.target = target
      used.add(target.key)
    }
  }
  const backups = (config.intlTargets.length ? config.intlTargets : PING_GROUP_DEFAULTS.intlTargets)
    .flatMap(value => {
      const item = matchTarget(value, options)
      return item?.scope === 'intl' ? [item] : []
    })
  for (const group of groups) {
    if (group.target || config.strict) continue
    const target = backups.find(item => !used.has(item.key))
    if (target) {
      group.target = target
      group.fallback = true
      used.add(target.key)
    }
  }
  return groups
}
