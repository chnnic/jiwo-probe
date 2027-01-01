export type ThemeName = 'pixel' | 'flat' | 'anime' | 'glass' | 'sweet' | 'meow' | 'mono' | 'lumina' | 'premium' | 'ran' | 'glassmorphism' | 'emerald' | 'lite' | 'luminaplus' | 'nezha' | 'pane' | 'pixel-room' | 'cosmos' | 'meridian' | 'startide'

export interface ProbeBackgroundAppearance {
  url: string
  /** 0 = 原图，1 = 完全被主题底色覆盖。 */
  overlay?: number
  /** CSS background-position，默认 center。 */
  position?: 'center' | 'top' | 'bottom' | 'left' | 'right'
  /** all 或逗号分隔后得到的主题名；省略时应用到全部主题。 */
  themes?: string[]
}

export interface ProbeAppearance {
  theme: ThemeName
  color_mode?: 'light' | 'dark' | 'system'
  revision?: string
  background?: ProbeBackgroundAppearance
}

export interface ProbeBucket {
  ms: number
  loss: number
}

export interface ProbePingSeries {
  key?: string
  label: string
  isp?: string
  current_ms: number
  loss_pct: number
  buckets: ProbeBucket[]
}

/** 主控连接数近 1 小时：12 个 5 分钟均值，旧到新；null 为缺样。 */
export interface ProbeConnHistory {
  tcp: (number | null)[]
  udp: (number | null)[]
}

export interface ProbeServer {
  name?: string
  region?: string
  region_country?: string
  region_name?: string
  region_city?: string
  online: boolean
  /** 离线时的最后心跳（RFC3339）；在线时不下发 */
  last_seen?: string
  upload_speed?: number
  download_speed?: number
  traffic_used?: number
  traffic_used_up?: number
  traffic_used_down?: number
  traffic_used_total?: number
  traffic_limit?: number
  /** 服务器流量进制：decimal 时 1 GB = 1000³ 字节，其余按 1024³（主控 #2092） */
  traffic_unit?: 'binary' | 'decimal' | string
  traffic_source?: 'xray' | 'system'
  traffic_stats_mode?: 'both' | 'upload' | 'download' | 'max'
  traffic_adjustment?: number
  traffic_used_scope?: 'configured_period' | 'counter_since_reset' | string
  traffic_used_estimated?: boolean
  period_start?: string
  period_end?: string
  daily_traffic_scope?:
    | 'configured_period_and_recent_7d'
    | 'recent_7d'
    | string
  daily_traffic_start?: string
  daily_traffic_end?: string
  daily_traffic_estimated?: boolean
  boot_traffic_up?: number
  boot_traffic_down?: number
  boot_traffic_scope?: 'current_boot' | string
  cumulative_up?: number
  cumulative_down?: number
  cumulative_traffic_scope?: 'current_boot' | string
  daily_traffic?: Array<{
    date: string
    uplink: number
    downlink: number
    total: number
  }>
  cpu_pct?: number
  loadavg?: string
  mem_used?: number
  mem_total?: number
  disk_used?: number
  disk_total?: number
  uptime?: number
  cpu_model?: string
  cpu_cores?: number
  cpu_threads?: number
  os?: string
  kernel?: string
  arch?: string
  /** agent 跑在 Docker 容器里（喵星工坊的服务器明细显示「运行环境」） */
  in_docker?: boolean
  /** 整机 TCP ESTABLISHED 连接数，不等于代理用户数。 */
  tcp_connections?: number
  /** 整机 UDP socket 数。 */
  udp_connections?: number
  /** 主控关闭连接数折线图时不下发此字段。 */
  conn_history?: ProbeConnHistory
  unlocks?: ProbeUnlock[]
  ping?: ProbePingSeries[]
  expires_at?: string
  renewal_price?: number
  renewal_price_cny?: number
  renewal_cycle?: 'month' | 'quarter' | 'half_year' | 'year' | 'two_year' | 'three_year' | 'five_year' | 'permanent'
  renewal_currency?: string
  provider_name?: string
  provider_url?: string
  /** 服务商 logo（主控缓存地址，主控 v0.6.3 起）；主控没匹配到或关了展示时不下发 */
  provider_logo?: string
  telecom_paid_peer?: boolean
  return_routes?: ProbeReturnRoute[]
  /** IPv6 回程（主控 v0.6.6 起，开了「同时测 IPv6 回程」且这台有 IPv6 结果才有） */
  return_routes_v6?: ProbeReturnRoute[]
  /** 主控 v0.6.6-beta.14 起：管理员设了这台不在探针上显示回程（此时不下发 return_routes） */
  return_route_hidden?: boolean
}

export interface ProbeUnlock {
  service: string
  status: string
  region?: string
  tested_at?: string
}

export interface ProbeReturnRoute {
  carrier: 'telecom' | 'unicom' | 'mobile'
  region?: string
  route_type: string
  tested_at?: string
}

export interface ProbePayload {
  enabled: boolean
  block_login?: boolean
  show_name?: boolean
  /** 主控关了价格展示时为 false；价格字段本身也会被省略（v0.6.5 起） */
  show_price?: boolean
  show_globe?: boolean
  show_forward?: boolean
  show_daily_trend?: boolean
  show_traffic_hotspots?: boolean
  show_traffic_7d?: boolean
  show_resource_heatmap?: boolean
  show_traffic_quota?: boolean
  show_renewal_timeline?: boolean
  show_health_score?: boolean
  /** 主控「延迟丢包探测点」（v0.6.5 及更早是固定电信 / 联通 / 移动三个的「三网延迟」）：v0.6.6 起 1～6 个、顺序即展示顺序（只带 isp / key / label）。开启时卡片延迟组优先用它，见 applyTriIsp。 */
  tri_isp?: { enabled?: boolean; targets?: Array<{ isp?: string; key?: string; label?: string }> }
  /** Controller history retention in days (1–7); absent on older controllers. */
  history_days?: number
  title?: string
  logo?: string
  icon?: string
  appearance?: ProbeAppearance
  license_badge?: {
    name?: string
    display_name?: string
  } | Array<{
    name?: string
    display_name?: string
  }>
  forward?: ForwardChainData[]
  servers?: ProbeServer[]
}

/** 主控 v0.6.2 起（开了「转发链全服务器延迟矩阵」）：本台到下一组某一台的实测延迟 */
export interface ForwardChainUpstream {
  name: string
  /** 不通或还没有数据时为 null */
  ms: number | null
  loss_pct?: number
  /** true 通、false 不通、null 还没有这条的数据 */
  healthy?: boolean | null
}

export interface ForwardChainServerData {
  name: string
  to_next_ms: number
  healthy: boolean
  /** 主控 v0.5.6-beta.4 起：本台到下一跳的丢包率 */
  loss_pct?: number
  /** 选路段分叉组成员当前走的路名（如「路1」） */
  route?: string
  /** 主控 v0.6.2 起：本台到下一组每一台的逐对延迟；主控没开矩阵开关时没有 */
  ups?: ForwardChainUpstream[]
  /** 主控 v0.6.4-beta.1 起：入口机连不上国内探测点、已从入口域名摘掉（入口 IP 多半被墙）。只有入口组成员会带 */
  walled?: boolean
}

export interface ForwardChainGroupData {
  name: string
  role: 'entry' | 'mid' | 'exit'
  to_next_ms: number
  /** 主控 v0.5.6-beta.4 起 */
  loss_pct?: number
  servers: ForwardChainServerData[]
}

/** 选路段里的一条路（主控 v0.5.6-beta.4 起，#1136）。via 为绕经的中转组名，空数组表示直连下一组。 */
export interface ForwardChainRoute {
  name: string
  via: string[]
  latency_ms: number
  loss_pct: number
  selected: boolean
  /** 当前走这条路的分叉组成员 */
  selected_by?: string[]
}

export interface ForwardChainBucket {
  ts: number
  e2e_ms: number
  loss: number
}

export interface ForwardTrafficServer {
  name: string
  group: string
  role: string
  daily_gb: number[]
  total_gb: number
}

export interface ForwardChainTraffic {
  days: string[]
  servers: ForwardTrafficServer[]
  total_gb: number
}

export interface ForwardChainData {
  name: string
  end_to_end_ms: number
  loss_pct: number
  groups: ForwardChainGroupData[]
  bucket_sec: number
  trend: ForwardChainBucket[]
  traffic?: ForwardChainTraffic | null
  /** 选路段：groups[route_hop] 之后分叉成 routes，汇合到 groups[route_hop + 1] */
  route_hop?: number
  route_policy?: string
  failover_ms?: number
  routes?: ForwardChainRoute[]
  /** 主控 v0.5.6-beta.6 起：入口在这条链上的实时上行 / 下行（byte/s） */
  speed_up?: number
  speed_down?: number
  /** 主控 v0.5.6-beta.6 起：近 24 小时可用率（0–1）；这条链没有历史时为 null */
  availability_24h?: number | null
  /** 主控 v0.5.6-beta.6 起：近 24 小时状态条，72 个字符、20 分钟一格（o 正常、d 降级、b 中断、n 无数据） */
  cells?: string
  /** 主控 v0.5.6-beta.6 起：最近一次采样的端到端抖动（ms）；超过 2 分钟没采到为 null */
  jitter_ms?: number | null
}
