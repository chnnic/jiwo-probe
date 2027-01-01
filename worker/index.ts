import { parsePingGroupConfig } from '../src/ping-groups'
import { parseNetworkSpeedUnit } from '../src/network-speed'
import { parseShowConnectionChart } from '../src/connection-chart'
import { encodeProbeDelta, encodeProbeDeltaV2 } from '../src/probe-delta'
import { SETUP_ERROR_HEADER, missingSetupVars } from '../src/probe-setup'
import type { ProbePayload } from '../src/types'

interface Env {
  ASSETS: Fetcher
  MMWX_ORIGIN: string
  PROBE_TOKEN: string
  PROBE_HUB: DurableObjectNamespace
  PROBE_POLL_INTERVAL_SECONDS?: string
  PROBE_NETWORK_SPEED_UNIT?: string
  PROBE_SHOW_CONNECTION_CHART?: string
  PROBE_BACKGROUND_URL?: string
  PROBE_BACKGROUND_OVERLAY?: string
  PROBE_BACKGROUND_POSITION?: string
  PROBE_BACKGROUND_THEMES?: string
  PROBE_PING_GROUP_COUNT?: string
  PROBE_PING_DEFAULT_TARGETS?: string
  PROBE_PING_INTL_TARGETS?: string
}

const PROBE_CACHE_TTL_SECONDS = 3
// 历史接口按时间桶聚合（1 小时、6 小时是 5～10 分钟一格，24 小时起是半小时以上一格），所有访客共用一份副本：
// 星澜的卡片进入屏幕就各取一次 24 小时历史，不缓存的话每位访客、每张卡片都会直接打到主控。
const SERIES_CACHE_TTL_SECONDS = 60
const SERIES_LONG_CACHE_TTL_SECONDS = 300
const HUB_SNAPSHOT_MAX_AGE_MS = 12_000
// 冷启动（一段时间没人看、ProbeHub 没在轮询）时主控要十来秒才返回快照。这期间先把上一份快照交给访客，
// 响应头 X-Probe-Stale-Age 标明它有多旧，页面按「上次的数据」显示，实时帧到了自动替换。
const HUB_STALE_SERVE_MAX_AGE_MS = 30 * 60 * 1_000
const HUB_STALE_STORAGE_KEY = 'probe-last-snapshot-v1'
const HUB_STALE_PERSIST_MS = 60_000
// SQLite 存储单值上限 2 MB，留出余量；超过就不落盘，只影响 Durable Object 被回收后的首次访问。
const HUB_STALE_MAX_BYTES = 1_800_000
const STALE_AGE_HEADER = 'X-Probe-Stale-Age'
const HUB_IDLE_CLOSE_MS = 30_000
const HUB_DEFAULT_POLL_MS = 3_000
const HUB_MIN_POLL_MS = 3_000
const HUB_MAX_POLL_MS = 60_000
const HUB_NAME = 'global'
const HUB_CLIENT_TAG = 'probe-client'
// 声明支持增量帧的连接（/api/stream?delta=1）；未声明的旧页面始终收完整帧。
const HUB_DELTA_TAG = 'probe-delta'
// 第 2 版增量帧（/api/stream?delta=2）：没变的字段不发，见 src/probe-delta.ts
const HUB_DELTA2_TAG = 'probe-delta2'
const ESTIMATED_TRAFFIC_STORAGE_KEY = 'probe-estimated-daily-traffic-v1'
const ESTIMATED_TRAFFIC_REPAIR_KEY = 'probe-estimated-traffic-repair-v1'
const ESTIMATED_TRAFFIC_RETENTION_DAYS = 30
const ESTIMATED_TRAFFIC_FLUSH_MS = 5 * 60 * 1_000
const BACKGROUND_POSITIONS = new Set(['center', 'top', 'bottom', 'left', 'right'])
const DEFAULT_BACKGROUND_THEMES = 'pixel,flat,anime,glass,sweet,meow,mono,lumina,premium,ran,glassmorphism,emerald'

function runtimeThemeConfig(env: Env): Record<string, unknown> {
  return {
    ...runtimeBackgroundConfig(env),
    networkSpeedUnit: parseNetworkSpeedUnit(env.PROBE_NETWORK_SPEED_UNIT),
    showConnectionChart: parseShowConnectionChart(env.PROBE_SHOW_CONNECTION_CHART),
    pingGroups: parsePingGroupConfig({
      count: env.PROBE_PING_GROUP_COUNT,
      defaultTargets: env.PROBE_PING_DEFAULT_TARGETS,
      intlTargets: env.PROBE_PING_INTL_TARGETS,
    }),
  }
}

function runtimeBackgroundConfig(env: Env): Record<string, unknown> {
  const rawUrl = env.PROBE_BACKGROUND_URL?.trim()
  if (!rawUrl) return {}

  let url: string
  try {
    if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
      url = rawUrl
    } else {
      const parsed = new URL(rawUrl)
      if (parsed.protocol !== 'https:') return {}
      url = parsed.toString()
    }
  } catch {
    return {}
  }

  const parsedOverlay = Number(env.PROBE_BACKGROUND_OVERLAY)
  const overlay = Number.isFinite(parsedOverlay)
    ? Math.min(0.95, Math.max(0, parsedOverlay))
    : 0.32
  const requestedPosition = env.PROBE_BACKGROUND_POSITION?.trim().toLowerCase() || 'center'
  const position = BACKGROUND_POSITIONS.has(requestedPosition) ? requestedPosition : 'center'
  const themes = (env.PROBE_BACKGROUND_THEMES || DEFAULT_BACKGROUND_THEMES)
    .split(',')
    .map((theme) => theme.trim().toLowerCase())
    .filter((theme) => theme === 'all' || /^[a-z0-9_-]{1,64}$/.test(theme))

  return {
    background: {
      url,
      overlay,
      position,
      themes: themes.length ? themes : DEFAULT_BACKGROUND_THEMES.split(','),
    },
  }
}

interface EstimatedDailyTrafficRow {
  uplink: number
  downlink: number
  total: number
}

interface EstimatedServerTraffic {
  lastUp: number
  lastDown: number
  lastSeenAt: number
  days: Record<string, EstimatedDailyTrafficRow>
}

type EstimatedTrafficState = Record<string, EstimatedServerTraffic>

type MutableProbeServer = Record<string, unknown> & {
  name?: string
  period_start?: string
  period_end?: string
  daily_traffic?: Array<{
    date?: string
    uplink?: number
    downlink?: number
    total?: number
  }>
}

interface MutableProbePayload {
  servers?: MutableProbeServer[]
}

function finiteCounter(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return value
}

function hasReportedDailyTraffic(server: MutableProbeServer): boolean {
  return (server.daily_traffic || []).some((row) =>
    (finiteCounter(row.uplink) || 0) > 0 ||
    (finiteCounter(row.downlink) || 0) > 0 ||
    (finiteCounter(row.total) || 0) > 0,
  )
}

function needsEstimatedTraffic(server: MutableProbeServer): boolean {
  if (hasReportedDailyTraffic(server)) return false
  const split = [
    finiteCounter(server.traffic_used_up),
    finiteCounter(server.traffic_used_down),
    finiteCounter(server.traffic_used_total),
  ]
  return split.every((value) => value === null || value === 0)
}

/**
 * 估算记录的键。名字唯一时就是名字；多台机器同名时再拼上硬件与到期日指纹，
 * 否则它们的累计计数器会在同一份记录里来回覆盖，每次快照都把两台的差值当成新流量。
 * 指纹仍然相同（分不出谁是谁）的返回 null，不做估算。
 */
export function estimatedTrafficKeys(servers: MutableProbeServer[]): Array<string | null> {
  const names = servers.map((server) => server.name?.trim() || '')
  const nameCount = new Map<string, number>()
  for (const name of names) if (name) nameCount.set(name, (nameCount.get(name) || 0) + 1)
  const keys = servers.map((server, index) => {
    const name = names[index]
    if (!name) return null
    if (nameCount.get(name) === 1) return name
    const expires = typeof server.expires_at === 'string' ? server.expires_at.slice(5, 10) : ''
    return `${name}\u0000${[server.mem_total, server.disk_total, server.cpu_cores, server.region_country, expires].join('|')}`
  })
  const keyCount = new Map<string, number>()
  for (const key of keys) if (key) keyCount.set(key, (keyCount.get(key) || 0) + 1)
  return keys.map((key) => (key && keyCount.get(key) === 1 ? key : null))
}

/**
 * 名字从唯一变成重复（或反过来）时搬迁旧记录。
 * 变成重复：按名字存的那份已经混入了别的机器的计数，交给仍需估算的那台，
 * 丢掉当天和超过整期额度的日流量（都是来回覆盖累加出来的），计数器基线由调用方重置。
 */
export function migrateEstimatedTraffic(
  state: EstimatedTrafficState,
  servers: MutableProbeServer[],
  keys: Array<string | null>,
  today: string,
): boolean {
  let changed = false
  servers.forEach((server, index) => {
    const name = server.name?.trim()
    const key = keys[index]
    if (!name || !key) return
    if (key === name) {
      if (state[name]) return
      const prefix = `${name}\u0000`
      const old = Object.keys(state).filter((candidate) => candidate.startsWith(prefix))
      if (old.length === 1) {
        state[name] = state[old[0]]
        delete state[old[0]]
        changed = true
      }
      return
    }
    const shared = state[name]
    if (!shared || state[key] || !needsEstimatedTraffic(server)) return
    const limit = finiteCounter(server.traffic_limit) || 0
    for (const [date, row] of Object.entries(shared.days)) {
      if (date === today || (limit > 0 && row.total > limit)) delete shared.days[date]
    }
    shared.lastUp = Number.POSITIVE_INFINITY
    shared.lastDown = Number.POSITIVE_INFINITY
    state[key] = shared
    delete state[name]
    changed = true
  })
  for (const name of new Set(servers.map((server) => server.name?.trim() || ''))) {
    if (!name || !state[name]) continue
    if (!keys.some((key, index) => key === name && servers[index].name?.trim() === name)) {
      delete state[name]
      changed = true
    }
  }
  return changed
}

/**
 * 一次性修复：同名机器共用记录期间累加出来的日流量，改名后会留在按名字存的那份里。
 * 只删明显不可能的日子：单日超过整期额度，且是该机其它日子最大值的 10 倍以上。
 */
export function repairEstimatedOutliers(state: EstimatedTrafficState, servers: MutableProbeServer[], keys: Array<string | null>): boolean {
  let changed = false
  servers.forEach((server, index) => {
    const key = keys[index]
    const estimate = key ? state[key] : undefined
    const limit = finiteCounter(server.traffic_limit) || 0
    if (!estimate || limit <= 0) return
    for (const [date, row] of Object.entries(estimate.days)) {
      if (row.total <= limit) continue
      const others = Object.entries(estimate.days).filter(([other]) => other !== date).map(([, other]) => other.total)
      if (!others.length || row.total < Math.max(...others) * 10) continue
      delete estimate.days[date]
      changed = true
    }
  })
  return changed
}

function pruneEstimatedDays(days: Record<string, EstimatedDailyTrafficRow>, now: number): void {
  const cutoff = new Date(now - (ESTIMATED_TRAFFIC_RETENTION_DAYS - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10)
  for (const date of Object.keys(days)) {
    if (date < cutoff) delete days[date]
  }
}

type CloudflareCacheStorage = CacheStorage & { default: Cache }

function edgeCache(): Cache {
  return (caches as CloudflareCacheStorage).default
}

const PROVIDER_LOGO_PATH = /^\/api\/provider-logo\/([0-9]{1,10}\.[0-9a-f]{6,64}\.png)$/

const routes: Record<string, string> = {
  '/api/probe': '/api/public/probe-servers',
  '/api/series': '/api/public/probe-series',
  '/api/stream': '/api/public/probe-ws',
  // Premium 转发页在 WS 未带 forward 时的 HTTP 兜底（与上游 f6fc04b 一致）。
  '/api/forward': '/api/public/probe-forward',
}

// Passkey 是探针唯一允许向主控 POST 的公开鉴权端点；不携带只读 PROBE_TOKEN。
const authRoutes = new Set([
  '/api/login/passkey/begin',
  '/api/login/passkey/finish',
])

function originURL(env: Env, pathname: string, search = ''): URL {
  const origin = new URL(env.MMWX_ORIGIN)
  if (origin.protocol !== 'https:' && origin.hostname !== '127.0.0.1' && origin.hostname !== 'localhost') {
    throw new Error('MMWX_ORIGIN must use HTTPS')
  }
  origin.pathname = pathname
  origin.search = search
  return origin
}

function upstreamURL(request: Request, env: Env): URL | null {
  const incoming = new URL(request.url)
  const path = routes[incoming.pathname]
  return path ? originURL(env, path, incoming.search) : null
}

function upstreamHeaders(request: Request, env: Env): Headers {
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  headers.delete('authorization')
  headers.set('X-Forwarded-Host', new URL(request.url).host)
  headers.set('X-MMwx-Probe-Token', env.PROBE_TOKEN)
  return headers
}

async function proxyAuth(request: Request, incoming: URL, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const target = originURL(env, incoming.pathname, incoming.search)
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  headers.delete('authorization')
  headers.delete('X-MMwx-Probe-Token')
  headers.set('X-Forwarded-Host', incoming.host)
  headers.set('X-Forwarded-Proto', 'https')

  const upstream = await fetch(new Request(target, {
    method: 'POST',
    headers,
    body: request.body,
  }))
  const responseHeaders = new Headers(upstream.headers)
  responseHeaders.set('Cache-Control', 'no-store')
  responseHeaders.set('X-Content-Type-Options', 'nosniff')
  responseHeaders.delete('set-cookie')

  // 仅在 Passkey 校验成功后返回主控地址，供前端把 token 通过 URL fragment 带回主控。
  if (incoming.pathname.endsWith('/finish') && upstream.ok) {
    try {
      const payload = (await upstream.json()) as Record<string, unknown>
      payload.master_origin = env.MMWX_ORIGIN
      return Response.json(payload, { status: upstream.status, headers: responseHeaders })
    } catch {
      return new Response('Bad upstream response', { status: 502 })
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  })
}

function probeCacheKey(request: Request): Request | null {
  const incoming = new URL(request.url)
  if (incoming.pathname !== '/api/probe') return null
  // /api/probe 没有查询参数语义。统一 cache key，避免随机查询串绕过微缓存。
  incoming.search = ''
  return new Request(incoming.toString(), { method: 'GET' })
}

type SharedCache = { key: Request, ttl: number }

const SERIES_PARAMS: Record<string, RegExp> = {
  server: /^\d{1,6}$/,
  range: /^\d{1,2}[hd]$/,
  all: /^1$/,
  metric: /^system$/,
  target: /^[\w.:-]{1,64}$/,
}

/**
 * 历史接口的共享缓存键。只认页面实际会发的参数，排好序再当键；带了别的参数、重复参数或格式不对的
 * 请求照常转发但不进缓存，免得用随机查询串把缓存撑大。
 */
function seriesCache(incoming: URL): SharedCache | null {
  if (incoming.pathname !== '/api/series') return null
  const params = [...incoming.searchParams]
  const names = new Set(params.map(([name]) => name))
  if (names.size !== params.length || !names.has('server') || !names.has('range')) return null
  if (params.some(([name, value]) => !SERIES_PARAMS[name]?.test(value))) return null
  const key = new URL(incoming.origin + incoming.pathname)
  for (const [name, value] of params.sort(([a], [b]) => a < b ? -1 : 1)) key.searchParams.set(name, value)
  const range = incoming.searchParams.get('range') ?? ''
  const short = range.endsWith('h') && Number.parseInt(range, 10) < 24
  return { key: new Request(key.toString(), { method: 'GET' }), ttl: short ? SERIES_CACHE_TTL_SECONDS : SERIES_LONG_CACHE_TTL_SECONDS }
}

function clientResponse(
  response: Response,
  cacheStatus: 'HIT' | 'MISS' | 'BYPASS',
  source?: 'hub' | 'origin-fallback' | 'origin',
): Response {
  const headers = new Headers(response.headers)
  // Cache API 的副本只在边缘共享（快照 3 秒，历史 1～5 分钟）；浏览器端仍不落盘，避免显示陈旧状态。
  headers.set('Cache-Control', 'private, no-store')
  headers.set('X-Probe-Cache', cacheStatus)
  if (source) headers.set('X-Probe-Source', source)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.delete('set-cookie')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function sanitizedResponse(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.delete('set-cookie')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function hubStub(env: Env): DurableObjectStub {
  return env.PROBE_HUB.getByName(HUB_NAME)
}

function hubPollIntervalMs(env: Env): number {
  if (!env.PROBE_POLL_INTERVAL_SECONDS) return HUB_DEFAULT_POLL_MS
  const milliseconds = Number(env.PROBE_POLL_INTERVAL_SECONDS) * 1_000
  if (!Number.isFinite(milliseconds)) return HUB_DEFAULT_POLL_MS
  return Math.min(HUB_MAX_POLL_MS, Math.max(HUB_MIN_POLL_MS, Math.round(milliseconds)))
}

/**
 * 只放行探针自己页面发出的请求（移植上游 4cf4ae7，判据对齐主控 probeSameOriginRequest）。
 * 密钥由本 Worker 代加、主控见密钥即放行，来源只能在这里校验：别的网站在浏览器里 fetch / 嵌入探针接口
 * 一律 404，没有任何来源信息的裸请求（脚本、curl）同样拒绝。
 */
function fromOwnPage(request: Request, self: string): boolean {
  const origin = request.headers.get('Origin')
  if (origin) return origin === self
  const site = request.headers.get('Sec-Fetch-Site')
  if (site) return site === 'same-origin'
  try {
    return new URL(request.headers.get('Referer') ?? '').origin === self
  } catch {
    return false
  }
}

/**
 * 静态资源没命中时才会走到这里（wrangler.jsonc 的 not_found_handling 为 none，命中的资源由 CF 直接返回）。
 * 构建产物和带扩展名的文件找不到时明确返回不缓存的 404：部署切换的几秒里，个别边缘节点还在旧版本，
 * 若像以前一样回落成首页 HTML，它会带着 /assets/* 一年 immutable 的缓存头被浏览器当成 JS 缓存下来，主题一直打不开。
 * 其余路径仍回落到首页，保持单页应用路由。
 */
async function serveStatic(request: Request, env: Env): Promise<Response> {
  const incoming = new URL(request.url)
  const lastSegment = incoming.pathname.slice(incoming.pathname.lastIndexOf('/') + 1)
  if (incoming.pathname.startsWith('/assets/') || lastSegment.includes('.')) {
    const asset = await env.ASSETS.fetch(request)
    if (asset.status !== 404) return asset
    return new Response('Not found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    })
  }
  const asset = await env.ASSETS.fetch(request)
  if (asset.status !== 404 || (request.method !== 'GET' && request.method !== 'HEAD')) return asset
  return env.ASSETS.fetch(new Request(new URL('/', incoming), { method: request.method, headers: request.headers }))
}

async function directUpstream(request: Request, env: Env, target: URL): Promise<Response> {
  return fetch(new Request(target, {
    method: 'GET',
    headers: upstreamHeaders(request, env),
  }))
}

async function shouldBlockOriginLogin(request: Request, env: Env): Promise<boolean> {
  if (missingSetupVars(env).length) return true
  try {
    const response = await directUpstream(
      request,
      env,
      originURL(env, '/api/public/probe-servers'),
    )
    if (!response.ok) return true
    const payload = await response.json() as { block_login?: boolean }
    return payload.block_login === true
  } catch {
    // 无法确认开关状态时不暴露主控登录页。
    return true
  }
}

/**
 * 全局 ProbeHub：无论 Worker 有多少访问域名或边缘节点，固定名称都映射到同一个
 * Durable Object。所有浏览器共享同一个定时快照采集器。
 */
export class ProbeHub implements DurableObject {
  private readonly state: DurableObjectState
  private readonly env: Env
  private readonly pollIntervalMs: number
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private latestPayload: string | null = null
  // 上一次广播的解析结果，作为增量帧的基准；Durable Object 休眠后清空，下一帧自动改发完整帧。
  private latestParsed: ProbePayload | null = null
  private latestAt = 0
  private latestPersistedAt = 0
  private snapshotRequest: Promise<string> | null = null
  private estimatedTraffic: EstimatedTrafficState = {}
  private estimatedTrafficReady: Promise<void>
  private estimatedTrafficDirty = false
  private estimatedTrafficRepaired = false
  private estimatedTrafficLastFlushAt = 0

  constructor(state: DurableObjectState, env: Env) {
    this.state = state
    this.env = env
    this.pollIntervalMs = hubPollIntervalMs(env)
    this.estimatedTrafficReady = this.state.blockConcurrencyWhile(async () => {
      const stored = await this.state.storage.get<EstimatedTrafficState>(ESTIMATED_TRAFFIC_STORAGE_KEY)
      if (stored && typeof stored === 'object') this.estimatedTraffic = stored
      // Durable Object 被回收后内存里的快照没了：从存储取回上一份，冷启动时仍能立即应答
      const last = await this.state.storage.get<{ at?: number; payload?: string }>(HUB_STALE_STORAGE_KEY)
      if (last && typeof last.at === 'number' && typeof last.payload === 'string' && !this.latestPayload) {
        this.latestPayload = last.payload
        this.latestAt = last.at
        this.latestPersistedAt = last.at
      }
      if (await this.state.storage.getAlarm() === null) {
        await this.state.storage.setAlarm(Date.now() + ESTIMATED_TRAFFIC_FLUSH_MS)
      }
    })
  }

  async alarm(): Promise<void> {
    try {
      await this.forceSnapshotRefresh()
    } finally {
      await this.state.storage.setAlarm(Date.now() + ESTIMATED_TRAFFIC_FLUSH_MS)
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/stream') return this.openClient(request)
    if (url.pathname === '/snapshot') return this.snapshot()
    return new Response('Not found', { status: 404 })
  }

  webSocketClose(ws: WebSocket): void {
    try {
      ws.close(1000, 'client disconnected')
    } catch {
      // Socket may already be fully closed.
    }
    this.onClientCountChanged()
  }

  webSocketError(ws: WebSocket): void {
    try {
      ws.close(1011, 'client websocket error')
    } catch {
      // Socket may already be fully closed.
    }
    this.onClientCountChanged()
  }

  private openClient(request: Request): Response {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    const delta = new URL(request.url).searchParams.get('delta')
    this.state.acceptWebSocket(server, delta === '2' ? [HUB_CLIENT_TAG, HUB_DELTA2_TAG] : delta === '1' ? [HUB_CLIENT_TAG, HUB_DELTA_TAG] : [HUB_CLIENT_TAG])
    this.cancelIdleClose()

    if (this.latestPayload && Date.now() - this.latestAt <= HUB_SNAPSHOT_MAX_AGE_MS) {
      server.send(this.latestPayload)
    } else {
      // 还没收到过完整帧：下一次广播必须给它完整帧，不能发增量
      server.serializeAttachment({ needsFull: true })
      this.state.waitUntil(this.seedClientsFromSnapshot())
    }
    this.startPolling()

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'X-Probe-Hub': 'shared' },
    })
  }

  private async snapshot(): Promise<Response> {
    try {
      const age = Date.now() - this.latestAt
      if (this.latestPayload && age > HUB_SNAPSHOT_MAX_AGE_MS && age <= HUB_STALE_SERVE_MAX_AGE_MS) {
        // 有一份不太旧的快照：立即返回，后台去主控取新的（取到后会广播给已连上的 WebSocket）
        this.state.waitUntil(this.forceSnapshotRefresh())
        return new Response(this.latestPayload, {
          headers: {
            'Cache-Control': 'private, no-store',
            'Content-Type': 'application/json; charset=utf-8',
            'X-Probe-Source': 'hub',
            [STALE_AGE_HEADER]: String(Math.round(age / 1000)),
          },
        })
      }
      const payload = await this.ensureSnapshot()
      return new Response(payload, {
        headers: {
          'Cache-Control': 'private, no-store',
          'Content-Type': 'application/json; charset=utf-8',
          'X-Probe-Source': 'hub',
        },
      })
    } catch (error) {
      console.error('ProbeHub snapshot failed', error)
      return new Response('ProbeHub snapshot unavailable', { status: 502 })
    }
  }

  private clients(): WebSocket[] {
    return this.state.getWebSockets(HUB_CLIENT_TAG).filter((socket) => socket.readyState === WebSocket.OPEN)
  }

  private async seedClientsFromSnapshot(): Promise<void> {
    try {
      await this.ensureSnapshot()
    } catch (error) {
      // The scheduled poll will retry after a failed initial snapshot.
      console.warn('ProbeHub initial snapshot failed', error)
    }
  }

  private async ensureSnapshot(): Promise<string> {
    if (this.latestPayload && Date.now() - this.latestAt <= HUB_SNAPSHOT_MAX_AGE_MS) {
      return this.latestPayload
    }
    if (this.snapshotRequest) return this.snapshotRequest

    this.snapshotRequest = this.fetchSnapshot()
    try {
      return await this.snapshotRequest
    } finally {
      this.snapshotRequest = null
    }
  }

  private async fetchSnapshot(): Promise<string> {
    const response = await fetch(originURL(this.env, '/api/public/probe-servers'), {
      headers: { 'X-MMwx-Probe-Token': this.env.PROBE_TOKEN },
    })
    if (!response.ok) throw new Error(`upstream snapshot returned ${response.status}`)
    const upstreamPayload = await response.text()
    if (!upstreamPayload) throw new Error('upstream snapshot was empty')
    const payload = await this.addEstimatedDailyTraffic(upstreamPayload)
    this.rememberAndBroadcast(payload)
    return payload
  }

  /**
   * API Push 节点可能只上报系统累计计数，daily_traffic 与周期上下行保持为 0。
   * ProbeHub 以累计计数差值生成共享日流量；主控一旦返回任意真实日流量即原样透传。
   */
  private async addEstimatedDailyTraffic(rawPayload: string): Promise<string> {
    await this.estimatedTrafficReady

    let payload: MutableProbePayload
    try {
      payload = JSON.parse(rawPayload) as MutableProbePayload
    } catch {
      return rawPayload
    }
    if (!Array.isArray(payload.servers)) return rawPayload

    const now = Date.now()
    const today = new Date(now).toISOString().slice(0, 10)

    const keys = estimatedTrafficKeys(payload.servers)
    if (migrateEstimatedTraffic(this.estimatedTraffic, payload.servers, keys, today)) {
      this.estimatedTrafficDirty = true
    }

    if (!this.estimatedTrafficRepaired) {
      this.estimatedTrafficRepaired = true
      if (!(await this.state.storage.get<boolean>(ESTIMATED_TRAFFIC_REPAIR_KEY))) {
        if (repairEstimatedOutliers(this.estimatedTraffic, payload.servers, keys)) this.estimatedTrafficDirty = true
        await this.state.storage.put(ESTIMATED_TRAFFIC_REPAIR_KEY, true)
      }
    }

    for (const [index, server] of payload.servers.entries()) {
      const name = keys[index]
      const currentUp = finiteCounter(server.cumulative_up)
      const currentDown = finiteCounter(server.cumulative_down)
      if (!name || currentUp === null || currentDown === null) continue

      let estimate = this.estimatedTraffic[name]
      if (!estimate) {
        estimate = {
          lastUp: currentUp,
          lastDown: currentDown,
          lastSeenAt: now,
          days: { [today]: { uplink: 0, downlink: 0, total: 0 } },
        }
        this.estimatedTraffic[name] = estimate
        this.estimatedTrafficDirty = true
      } else {
        const uplinkDelta = currentUp >= estimate.lastUp ? currentUp - estimate.lastUp : 0
        const downlinkDelta = currentDown >= estimate.lastDown ? currentDown - estimate.lastDown : 0
        const row = estimate.days[today] || { uplink: 0, downlink: 0, total: 0 }
        if (uplinkDelta > 0 || downlinkDelta > 0 || !estimate.days[today]) {
          row.uplink += uplinkDelta
          row.downlink += downlinkDelta
          row.total = row.uplink + row.downlink
          estimate.days[today] = row
          this.estimatedTrafficDirty = true
        }
        estimate.lastUp = currentUp
        estimate.lastDown = currentDown
        estimate.lastSeenAt = now
      }

      pruneEstimatedDays(estimate.days, now)
      if (!needsEstimatedTraffic(server)) continue

      const estimatedRows = Object.entries(estimate.days)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([date, row]) => ({ date, ...row }))
      if (!estimatedRows.length) continue

      let cycleRows = estimatedRows.filter((row) =>
        (!server.period_start || row.date >= server.period_start) &&
        (!server.period_end || row.date < server.period_end),
      )
      // 个别 Push 节点会把 period_start 下发成次日；范围不含当天时，
      // 至少展示补偿启用以来的累计值，避免“日流量有值、周期流量仍为 0”。
      if (!cycleRows.length) cycleRows = estimatedRows
      const cycle = cycleRows.reduce(
        (sum, row) => ({
          uplink: sum.uplink + row.uplink,
          downlink: sum.downlink + row.downlink,
          total: sum.total + row.total,
        }),
        { uplink: 0, downlink: 0, total: 0 },
      )

      server.daily_traffic = estimatedRows
      server.daily_traffic_start = estimatedRows[0].date
      server.daily_traffic_end = estimatedRows[estimatedRows.length - 1].date
      server.daily_traffic_scope = 'probe_estimated_from_cumulative'
      server.daily_traffic_estimated = true
      server.traffic_used_up = cycle.uplink
      server.traffic_used_down = cycle.downlink
      server.traffic_used_total = cycle.total
      server.traffic_used_scope = 'probe_estimated_from_cumulative'
      server.traffic_used_estimated = true
    }

    if (
      this.estimatedTrafficDirty &&
      now - this.estimatedTrafficLastFlushAt >= ESTIMATED_TRAFFIC_FLUSH_MS
    ) {
      await this.state.storage.put(ESTIMATED_TRAFFIC_STORAGE_KEY, this.estimatedTraffic)
      this.estimatedTrafficDirty = false
      this.estimatedTrafficLastFlushAt = now
    }

    return JSON.stringify(payload)
  }

  private async forceSnapshotRefresh(): Promise<void> {
    if (this.snapshotRequest) {
      await this.snapshotRequest
      return
    }
    this.snapshotRequest = this.fetchSnapshot()
    try {
      await this.snapshotRequest
    } catch (error) {
      console.error('ProbeHub scheduled snapshot failed', error)
    } finally {
      this.snapshotRequest = null
    }
  }

  private startPolling(): void {
    if (this.pollTimer) return
    this.state.waitUntil(this.forceSnapshotRefresh())
    this.pollTimer = setInterval(() => {
      this.state.waitUntil(this.forceSnapshotRefresh())
    }, this.pollIntervalMs)
  }

  private stopPolling(): void {
    if (!this.pollTimer) return
    clearInterval(this.pollTimer)
    this.pollTimer = null
  }

  private rememberAndBroadcast(payload: string): void {
    const previous = this.latestParsed
    let parsed: ProbePayload | null = null
    try {
      parsed = JSON.parse(payload) as ProbePayload
    } catch {
      // 非 JSON 时只发完整帧
    }
    this.latestPayload = payload
    this.latestParsed = parsed
    this.latestAt = Date.now()
    if (this.latestAt - this.latestPersistedAt >= HUB_STALE_PERSIST_MS && payload.length <= HUB_STALE_MAX_BYTES) {
      this.latestPersistedAt = this.latestAt
      this.state.waitUntil(this.state.storage.put(HUB_STALE_STORAGE_KEY, { at: this.latestAt, payload }).catch((error) => {
        console.warn('ProbeHub snapshot persist failed', error)
      }))
    }
    let deltaPayload: string | null = null
    if (parsed && previous && this.state.getWebSockets(HUB_DELTA_TAG).length) {
      const frame = encodeProbeDelta(parsed, previous)
      if (frame) deltaPayload = JSON.stringify(frame)
    }
    let delta2Payload: string | null = null
    if (parsed && previous && this.state.getWebSockets(HUB_DELTA2_TAG).length) {
      const frame = encodeProbeDeltaV2(parsed, previous)
      if (frame) delta2Payload = JSON.stringify(frame)
    }
    for (const client of this.clients()) {
      try {
        const needsFull = (client.deserializeAttachment() as { needsFull?: boolean } | null)?.needsFull === true
        if (needsFull) client.serializeAttachment(null)
        const tags = needsFull ? [] : this.state.getTags(client)
        const frame = delta2Payload !== null && tags.includes(HUB_DELTA2_TAG) ? delta2Payload
          : deltaPayload !== null && tags.includes(HUB_DELTA_TAG) ? deltaPayload : payload
        client.send(frame)
      } catch {
        try {
          client.close(1011, 'broadcast failed')
        } catch {
          // Client is already gone.
        }
      }
    }
  }

  private onClientCountChanged(): void {
    if (this.clients().length) {
      this.cancelIdleClose()
      this.startPolling()
    } else {
      this.scheduleIdleClose()
    }
  }

  private scheduleIdleClose(): void {
    if (this.idleTimer) return
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.clients().length) return
      this.stopPolling()
    }, HUB_IDLE_CLOSE_MS)
  }

  private cancelIdleClose(): void {
    if (!this.idleTimer) return
    clearTimeout(this.idleTimer)
    this.idleTimer = null
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const incoming = new URL(request.url)
    if (incoming.pathname === '/login') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 })
      }
      if (await shouldBlockOriginLogin(request, env)) {
        return Response.redirect(new URL('/', incoming).toString(), 302)
      }
      return Response.redirect(new URL('/login', env.MMWX_ORIGIN).toString(), 302)
    }

    // 还没填好主控地址或密钥时直接说明缺哪项，不去连主控；响应只含设置项名称，不含它们的值。
    if (authRoutes.has(incoming.pathname) || routes[incoming.pathname]) {
      const missing = missingSetupVars(env).join(',')
      if (missing) {
        return new Response(`Probe setup incomplete: ${missing}`, {
          status: 503,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', [SETUP_ERROR_HEADER]: missing },
        })
      }
    }

    if (authRoutes.has(incoming.pathname)) {
      return proxyAuth(request, incoming, env)
    }

    // 服务商 logo（上游 47ae510）：转发主控缓存的图片。公开且不敏感，不带 PROBE_TOKEN；
    // 文件名带内容哈希（换图即换名），可以长期缓存。只认这种文件名，别的路径不转发。
    const logo = incoming.pathname.match(PROVIDER_LOGO_PATH)
    if (logo) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
      if (missingSetupVars(env).length) return new Response('Not found', { status: 404 })
      // 只把成功的图片放进边缘缓存；失败（主控刚重启、限流）不缓存，隔一会儿再取一次，
      // 仍失败就让浏览器下次打开页面时重试，不把一次偶发失败记住。
      const target = originURL(env, `/api/public/provider-logo/${logo[1]}`).toString()
      const load = () => fetch(new Request(target), {
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 31_536_000, '300-599': 0 } },
      } as RequestInit)
      let upstream = await load()
      if (!upstream.ok) {
        await new Promise((resolve) => setTimeout(resolve, 300))
        upstream = await load()
      }
      if (!upstream.ok) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
      return new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    // 运行时主题配置只包含公开的显示参数，不返回任何 Worker Secret。
    if (incoming.pathname === '/api/theme-config') {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
      return Response.json(runtimeThemeConfig(env), {
        headers: {
          'Cache-Control': 'public, max-age=60',
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    // 访客信息（Ran 主题访客浮卡用）——直接读 CF 请求头，不调用第三方
    if (incoming.pathname === '/api/visitor') {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
      const cf = request.cf
      const optionalNumber = (value: unknown): number | undefined => {
        if (typeof value !== 'string' && typeof value !== 'number') return undefined
        const parsed = Number(value)
        return Number.isFinite(parsed) ? parsed : undefined
      }
      return Response.json(
        {
          ip: request.headers.get('CF-Connecting-IP') || 'UNKNOWN',
          city: cf?.city,
          region: cf?.region,
          country: cf?.country,
          isp: cf?.asOrganization,
          lat: optionalNumber(cf?.latitude),
          lon: optionalNumber(cf?.longitude),
          risk: null,
          proxy: 'unknown',
          type: '',
        },
        {
          headers: {
            'Cache-Control': 'private, no-store',
            'Content-Type': 'application/json; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      )
    }

    const target = upstreamURL(request, env)
    if (!target) {
      // 未知的 /api/* 明确返回 404，不回落到 SPA 首页，免得前端把 HTML 当 JSON 解析。
      if (incoming.pathname.startsWith('/api/')) {
        return new Response('Not found', {
          status: 404,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        })
      }
      return serveStatic(request, env)
    }
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
    // 在读边缘缓存之前校验，免得别的站点借缓存拿到快照
    if (!fromOwnPage(request, incoming.origin)) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
    }

    const cacheKey = probeCacheKey(request)
    const shared: SharedCache | null = cacheKey ? { key: cacheKey, ttl: PROBE_CACHE_TTL_SECONDS } : seriesCache(incoming)
    if (shared) {
      const cached = await edgeCache().match(shared.key)
      if (cached) return clientResponse(cached, 'HIT')
    }

    if (incoming.pathname === '/api/stream') {
      try {
        const hubResponse = await hubStub(env).fetch(new Request(`https://probe-hub.internal/stream${incoming.search}`, {
          method: 'GET',
          headers: request.headers,
        }))
        if (hubResponse.status === 101 && hubResponse.webSocket) return hubResponse
        console.warn(`ProbeHub stream returned ${hubResponse.status}; using direct upstream`)
      } catch (error) {
        console.error('ProbeHub stream unavailable; using direct upstream', error)
      }
      return directUpstream(request, env, target)
    }

    let upstream: Response
    let source: 'hub' | 'origin-fallback' | 'origin' = 'origin'
    if (cacheKey) {
      try {
        upstream = await hubStub(env).fetch('https://probe-hub.internal/snapshot')
        if (!upstream.ok) throw new Error(`ProbeHub snapshot returned ${upstream.status}`)
        source = 'hub'
      } catch (error) {
        console.error('ProbeHub snapshot unavailable; using direct upstream', error)
        upstream = await directUpstream(request, env, target)
        source = 'origin-fallback'
      }
    } else {
      upstream = await directUpstream(request, env, target)
    }

    // WebSocket 的 101 Response 必须原样返回，不能重新构造 body/headers。
    if (upstream.status === 101 || upstream.webSocket) return upstream
    const response = sanitizedResponse(upstream)

    // 旧快照只给这一位访客应急，不进 3 秒微缓存，免得后面的人在新数据已到时还拿到它
    if (cacheKey && upstream.ok && response.headers.has(STALE_AGE_HEADER)) {
      return clientResponse(response, 'BYPASS', source)
    }

    // 历史接口只缓存完整的 200：出错的响应不留副本，下一次请求重新问主控
    if (shared && (cacheKey ? upstream.ok : upstream.status === 200)) {
      const cacheCopy = response.clone()
      const cacheHeaders = new Headers(cacheCopy.headers)
      cacheHeaders.set('Cache-Control', `public, max-age=${shared.ttl}`)
      cacheHeaders.set('X-Probe-Source', source)
      cacheHeaders.delete('Vary')
      cacheHeaders.delete('Expires')
      ctx.waitUntil(edgeCache().put(shared.key, new Response(cacheCopy.body, {
        status: cacheCopy.status,
        statusText: cacheCopy.statusText,
        headers: cacheHeaders,
      })).catch(error => console.warn('edge cache put failed', error)))
      return clientResponse(response, 'MISS', source)
    }

    return clientResponse(response, 'BYPASS', source)
  },
} satisfies ExportedHandler<Env>
