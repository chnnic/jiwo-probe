import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { setBackgroundSource } from './background-toggle'
import type { ProbeAppearance, ProbeBackgroundAppearance, ProbePayload, ProbeServer, ThemeName } from './types'
import { applyTriIsp, DEFAULT_PING_GROUP_CONFIG, parsePingGroupConfig, type PingGroupConfig } from './ping-groups'
import { DEFAULT_NETWORK_SPEED_UNIT, parseNetworkSpeedUnit, type NetworkSpeedUnit } from './network-speed'
import { canonicalThemeOverride, cosmosMode, parseThemeName, type StarTidePalette } from './theme-name'
import { isLuminaPlusModeSetting, LUMINAPLUS_COLOR_KEY, LUMINAPLUS_MODE_KEY, LUMINAPLUS_PALETTE_KEY, resolveLuminaPlusAppearance, type LuminaPlusModeSetting, type LuminaPlusPalette } from './luminaplus/luminaplus-color'
import { DEFAULT_SHOW_CONNECTION_CHART, parseShowConnectionChart } from './connection-chart'
import { applyProbeDelta, isProbeDeltaFrame } from './probe-delta'
import { readProbeSnapshot, rememberProbeSnapshot, staleSnapshot } from './probe-snapshot-cache'
import { SETUP_ERROR_HEADER, setupErrorMessage } from './probe-setup'
export { isBuiltinTheme, parseThemeName } from './theme-name'

const APPEARANCE_CACHE = 'mmwx-probe-appearance'
const DARK_OVERRIDE = 'mmwx-probe-dark-override'
const THEME_OVERRIDE = 'mmwx-probe-theme-override'
/** 哪吒主题访客的明暗选择：light / dark；不存在表示跟随系统 */
export const NEZHA_MODE_KEY = 'jiwo-nezha-mode'
/** Pane 主题访客的明暗选择：light / dark；不存在表示跟随系统 */
export const PANE_MODE_KEY = 'jiwo-pane-mode'
/** 深空星海主题访客的明暗选择：light / dark / auto（跟随系统）；不存在表示跟随主控，主控没写后缀时用深色 */
export const COSMOS_MODE_KEY = 'jiwo-cosmos-mode'
/** 子午线主题访客的明暗选择：light / dark / auto（跟随系统）；不存在表示跟随主控，主控没写后缀时是自动 */
export const MERIDIAN_MODE_KEY = 'jiwo-meridian-mode'
const STARTIDE_PALETTE_KEY = 'jiwo-startide-palette'
let runtimeBackground: ProbeBackgroundAppearance | undefined
let runtimePingGroups = DEFAULT_PING_GROUP_CONFIG
let runtimeNetworkSpeedUnit = DEFAULT_NETWORK_SPEED_UNIT
// 配置返回前先不挂载小折线，避免 CF 已关闭时首屏闪现。
let runtimeConnectionChartEnabled: boolean | undefined
let runtimeThemeConfigPromise: Promise<void> | undefined
let lastAppliedAppearance: ProbeAppearance | undefined

function safeBackgroundUrl(value: string): string | null {
  const raw = value.trim()
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

function applyCustomBackground(appearance: ProbeAppearance, theme: string): void {
  const root = document.documentElement
  const background = runtimeBackground || appearance.background
  const url = background?.url ? safeBackgroundUrl(background.url) : null
  const family = /^ran(-|$)/i.test(theme) ? 'ran' : theme.toLowerCase()
  const allowedThemes = background?.themes?.map((item) => canonicalThemeOverride(item.toLowerCase())) || []
  // 喵星工坊整页是画布、深空星海整页是星空、子午线和星澜的底色是外观的一部分，不套自定义背景
  const applies = !!url && theme !== 'pixel-room' && theme !== 'cosmos' && theme !== 'meridian' && theme !== 'startide' && (
    !allowedThemes.length ||
    allowedThemes.includes('all') ||
    allowedThemes.includes(theme.toLowerCase()) ||
    allowedThemes.includes(family)
  )

  // 背景类由 background-toggle 统一挂：访客关掉背景图时不挂；Glassmorphism 自带背景图，没配自定义背景也能关
  setBackgroundSource({ custom: applies, builtin: family === 'glassmorphism' })
  if (!applies || !background || !url) {
    root.style.removeProperty('--probe-background-image')
    root.style.removeProperty('--probe-background-overlay')
    root.style.removeProperty('--probe-background-overlay-percent')
    root.style.removeProperty('--probe-background-position')
    return
  }

  const overlay = Number.isFinite(background.overlay)
    ? Math.min(0.95, Math.max(0, Number(background.overlay)))
    : 0.32
  const position = ['center', 'top', 'bottom', 'left', 'right'].includes(background.position || '')
    ? background.position
    : 'center'
  root.style.setProperty('--probe-background-image', `url(${JSON.stringify(url)})`)
  root.style.setProperty('--probe-background-overlay', String(overlay))
  root.style.setProperty('--probe-background-overlay-percent', `${Math.round(overlay * 100)}%`)
  root.style.setProperty('--probe-background-position', position || 'center')
}

function loadRuntimeThemeConfig(): Promise<void> {
  if (runtimeThemeConfigPromise) return runtimeThemeConfigPromise
  runtimeThemeConfigPromise = fetch('/api/theme-config', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return
      const config = await response.json() as { background?: ProbeBackgroundAppearance; pingGroups?: PingGroupConfig; networkSpeedUnit?: unknown; showConnectionChart?: unknown }
      if (config.background?.url) runtimeBackground = config.background
      runtimePingGroups = parsePingGroupConfig(config.pingGroups)
      runtimeNetworkSpeedUnit = parseNetworkSpeedUnit(config.networkSpeedUnit)
      runtimeConnectionChartEnabled = parseShowConnectionChart(config.showConnectionChart)
      if (lastAppliedAppearance) applyAppearance(lastAppliedAppearance)
    })
    .catch(() => {
      // 旧版 Worker 没有该接口时继续使用主控下发或主题默认背景。
    })
    .finally(() => { runtimeConnectionChartEnabled ??= DEFAULT_SHOW_CONNECTION_CHART })
  return runtimeThemeConfigPromise
}

// ===== 日流量跨周期历史(浏览器本地缓存, 保留 90 天) =====
// 主控 daily_traffic 只含当前重置周期, 重置即清零 → 前端把每次 payload 合并进
// localStorage, 过重置日后流量趋势图仍保留历史(换设备/清缓存会丢, 零服务端依赖)。
const LOCAL_HIST_KEY = 'probe-daily-traffic-v1'
const LOCAL_HIST_DAYS = 90

type DailyHistory = Record<string, Record<string, [number, number, number]>>
type DailyRow = NonNullable<ProbeServer['daily_traffic']>[number]
export type EnrichedServer = ProbeServer & { cycle_daily_traffic?: DailyRow[] }

function loadLocalHistory(): DailyHistory | null {
  try {
    const raw = localStorage.getItem(LOCAL_HIST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DailyHistory
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function persistLocalHistory(history: DailyHistory): void {
  const cutoff = new Date(Date.now() - LOCAL_HIST_DAYS * 86400 * 1000).toISOString().slice(0, 10)
  for (const name of Object.keys(history)) {
    for (const date of Object.keys(history[name])) {
      if (date < cutoff) delete history[name][date]
    }
    if (!Object.keys(history[name]).length) delete history[name]
  }
  try {
    localStorage.setItem(LOCAL_HIST_KEY, JSON.stringify(history))
  } catch {
    // 存储满/隐私模式忽略
  }
}

// 合并: 历史(按服务器名) 为底, payload 当天数据覆盖(最新值), 按日期排序。
// 附加 cycle_daily_traffic = payload 原始周期内数据(周期拆分比例用, 避免被 90 天历史污染)
function mergeDailyTraffic(servers: ProbeServer[], history: DailyHistory | null): EnrichedServer[] {
  if (!history || !Object.keys(history).length) return servers
  return servers.map((server) => {
    const name = server.name?.trim()
    if (!name) return server
    const byDate = new Map<string, { uplink: number; downlink: number; total: number }>()
    for (const [date, recs] of Object.entries(history)) {
      const rec = recs?.[name]
      if (rec) byDate.set(date, { uplink: rec[0], downlink: rec[1], total: rec[2] })
    }
    for (const row of server.daily_traffic || []) {
      if (row?.date) byDate.set(row.date, { uplink: row.uplink ?? 0, downlink: row.downlink ?? 0, total: row.total ?? 0 })
    }
    if (!byDate.size) return server
    const merged = [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, rec]) => ({ date, uplink: rec.uplink, downlink: rec.downlink, total: rec.total }))
    return { ...server, daily_traffic: merged, cycle_daily_traffic: server.daily_traffic || [] }
  })
}

// payload 到达时: 合并本地跨周期历史并写回
function enrichPayload(payload: ProbePayload): ProbePayload {
  if (!payload?.servers?.length) return payload
  const prev = loadLocalHistory()
  const next: DailyHistory = prev && typeof prev === 'object' ? JSON.parse(JSON.stringify(prev)) : {}
  for (const server of payload.servers) {
    const name = server.name?.trim()
    // ProbeHub 的估算历史由 Durable Object 统一保存；不再写入访客 localStorage，
    // 避免主控恢复真实 daily_traffic 后旧估算数据继续混入。
    if (!name || server.daily_traffic_estimated || !Array.isArray(server.daily_traffic)) continue
    next[name] = next[name] ?? {}
    for (const row of server.daily_traffic) {
      if (!row?.date) continue
      next[name][row.date] = [row.uplink ?? 0, row.downlink ?? 0, row.total ?? (row.uplink ?? 0) + (row.downlink ?? 0)]
    }
  }
  persistLocalHistory(next)
  return { ...payload, servers: mergeDailyTraffic(payload.servers, next) }
}

// 主控关闭“显示服务器名称”时，旧版接口仍可能带 name。展示层统一替换为
// 稳定的序号名称；历史合并已在此之前按真实名称完成，不会污染内部缓存。
function applyPayloadVisibility(payload: ProbePayload): ProbePayload {
  if (payload.show_name !== false || !payload.servers?.length) return payload
  return {
    ...payload,
    servers: payload.servers.map((server, index) => ({
      ...server,
      name: `服务器 ${index + 1}`,
    })),
  }
}

function normalizeTheme(value?: string): ThemeName {
  return value === 'anime' || value === 'flat' || value === 'glass' || value === 'lumina' ? value : 'pixel'
}

export function applyAppearance(input?: ProbeAppearance) {
  const cached = (() => {
    try {
      return JSON.parse(localStorage.getItem(APPEARANCE_CACHE) || 'null') as ProbeAppearance | null
    } catch {
      return null
    }
  })()
  const appearance = input || cached || { theme: 'pixel', color_mode: 'light' }
  lastAppliedAppearance = appearance
  const themeOverride = getThemeOverride()
  // 用户手动选择的内置主题优先；否则用主控下发的主题名。
  // 内置主题名大小写不敏感归一化（主控可能下发 Lumina/LUMINA → lumina）；
  // 自定义主题名原样保留挂 theme-{name}（站长 CSS 怎么写就怎么匹配）。
  const raw = themeOverride || appearance.theme || 'pixel'
  // 组合名解析: "lumina-gold" → lumina 主题 + gold 黑金配色（主控下发可直接指定黑金）
  const parsed = parseThemeName(raw)
  const theme = parsed.theme
  const root = document.documentElement
  const themeClass = `theme-${theme}`
  // 数据帧每 3 秒会重新应用外观。只在主题真的变化时改 class，避免先删再加
  // 触发 sticky + backdrop-filter 顶栏重建合成层，造成规律性闪屏。
  for (const cls of [...root.classList]) {
    if (cls.startsWith('theme-') && cls !== themeClass) root.classList.remove(cls)
  }
  if (!root.classList.contains(themeClass)) root.classList.add(themeClass)
  // Ran 主题把 data-theme 挂在 body 上作为自身配色 tokens 的载体,
  // 这里只在切到非 Ran 主题时才清(ran 组件卸载后残留会污染其他主题文字色);
  // Ran 系主题必须保留, 否则轮询每帧清掉 data-theme 会导致 Ran 页面全白。
  if (!/^ran(-|$)/i.test(theme)) {
    document.body.removeAttribute('data-theme')
  }
  const darkOverride = localStorage.getItem(DARK_OVERRIDE)
  let dark = false
  let gold = false
  let platinum = false
  let paper = false
  let mint = false
  // premium 配色三态(auto/白金/黑金, 由 PremiumProbePage 控制 localStorage premium-probe-color-mode):
  // applyAppearance 在 WS/轮询每帧(5s)都会跑, 必须尊重三态, 否则 remove('platinum') 会冲掉
  // auto/手动白金类造成白金黑金横跳(2026-08-17 用户实测)
  if (theme === 'luminaplus') {
    const look = resolveLuminaPlusAppearance({
      savedPalette: localStorage.getItem(LUMINAPLUS_PALETTE_KEY), savedMode: localStorage.getItem(LUMINAPLUS_MODE_KEY),
      legacyColor: localStorage.getItem(LUMINAPLUS_COLOR_KEY), paper: parsed.paper, mint: parsed.mint, light: parsed.light,
      legacy: darkOverride, hour: (new Date().getUTCHours() + 8) % 24,
    })
    dark = look.mode === 'dark'
    paper = look.palette === 'paper'
    mint = look.palette === 'mint'
  } else if (theme === 'nezha') {
    // 哪吒主题：访客手动选的明暗（jiwo-nezha-mode）优先；主控写 nezha-light / nezha-dark 固定明暗；都没有时跟随系统
    const saved = (() => { try { return localStorage.getItem(NEZHA_MODE_KEY) } catch { return null } })()
    if (saved === 'light' || saved === 'dark') dark = saved === 'dark'
    else if (parsed.light !== undefined) dark = !parsed.light
    else dark = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
  } else if (theme === 'pixel-room') {
    // 喵星工坊只有一套深色的像素机房，不看访客和主控的明暗设置；挂 dark 让公共弹层（主题面板等）也用深色
    dark = true
  } else if (theme === 'cosmos') {
    // 深空星海：访客选的明暗（jiwo-cosmos-mode）优先；主控写 cosmos-light / cosmos-dark 固定明暗；
    // 都没有时（主控只写 cosmos）是自动，跟随系统。dark 类同时决定公共弹层（主题面板等）的明暗
    const mode = cosmosMode(getCosmosMode(), parsed.light)
    dark = mode === 'auto' ? typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches : mode === 'dark'
  } else if (theme === 'meridian') {
    const mode = cosmosMode(getMeridianMode(), parsed.light)
    dark = mode === 'auto' ? typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches : mode === 'dark'
  } else if (theme === 'startide') {
    // 星澜只记配色。子午线固定浅色，新春固定绛夜，忽略旧版明暗偏好。
    dark = (savedStarTidePalette() ?? parsed.startidePalette) === 'spring2027'
  } else if (theme === 'pane') {
    // Pane 主题：访客手动选的明暗（jiwo-pane-mode）优先；主控写 pane-light / pane-dark 固定明暗；都没有时跟随系统
    const saved = (() => { try { return localStorage.getItem(PANE_MODE_KEY) } catch { return null } })()
    if (saved === 'light' || saved === 'dark') dark = saved === 'dark'
    else if (parsed.light !== undefined) dark = !parsed.light
    else dark = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
  } else if (theme === 'premium') {
    const premiumMode = localStorage.getItem('premium-probe-color-mode')
    if (premiumMode === 'platinum') {
      platinum = true
    } else if (premiumMode === 'auto') {
      const now = new Date()
      const hour = (now.getUTCHours() + 8) % 24 // 北京时间(UTC+8)
      platinum = hour >= 6 && hour < 18
    } else if (premiumMode === 'dark') {
      dark = false // premium 基础样式即黑金, 不挂 dark 类
    } else if (darkOverride === 'platinum' || (parsed.platinum && !themeOverride && !darkOverride)) {
      // 未设置三态时沿用旧逻辑: 手动 darkOverride 或主控下发 premiumplatinum → 白金
      platinum = true
    } else if (darkOverride === 'gold') {
      gold = true
    } else if (darkOverride === 'dark') {
      dark = true
    } else if (darkOverride === 'light') {
      dark = false
    } else {
      // 主控只写 premium 无后缀 → auto 模式: 北京时间 6:00-18:00 白金, 夜间黑金
      // (不跟随主控 color_mode 字段; 用户手动三态 premium-probe-color-mode 已在前置分支处理)
      const hour = (new Date().getUTCHours() + 8) % 24
      platinum = hour >= 6 && hour < 18
    }
  } else if (darkOverride === 'gold' || (parsed.gold && !themeOverride && !darkOverride)) {
    // 黑金配色（lumina 第三配色）: 不挂 dark, 挂 gold。
    // 手动 override 为 gold，或主控下发组合名且用户从未手动干预（主题/配色都没选过）才进入。
    // 用户一旦手动切过配色（darkOverride 任意值），主控的 gold 不再强制，尊重用户选择。
    gold = true
  } else if (darkOverride === 'platinum' || (parsed.platinum && !themeOverride && !darkOverride)) {
    // 白金配色（lumina 第四配色 / premium 第二配色, license.miaomiaowu.net premium light 移植）:
    // 浅底暗金。机制与 gold 一致。
    platinum = true
  } else if (darkOverride === 'dark') {
    dark = true
  } else if (darkOverride === 'light') {
    dark = false
  } else {
    // 其余主题(经典内置 + glassmorphism): 带明暗后缀(glassmorphism-light/dark)固定对应模式;
    // 无后缀(不写 light/dark) → auto 模式: 北京时间 6:00-18:00 浅色, 其余深色。
    // 不跟随主控 color_mode 字段(主控总是携带该字段, 若采信则 auto 永远失效)。
    if (parsed.light !== undefined) {
      dark = !parsed.light
    } else {
      const hour = (new Date().getUTCHours() + 8) % 24
      dark = !(hour >= 6 && hour < 18)
    }
  }
  root.classList.toggle('dark', dark)
  root.classList.toggle('gold', gold)
  root.classList.toggle('platinum', platinum)
  root.classList.toggle('lp-paper', paper)
  root.classList.toggle('lp-mint', mint)
  root.classList.toggle('st-spring', theme === 'startide' && dark)
  // Glassmorphism 明暗下发: 写 master 缓存, GmApp 初始化/轮询时读取(用户手动切换优先)
  // 无后缀 glassmorphism = auto 模式(北京时间白天浅色/夜间深色); light/dark 后缀固定对应模式
  if (theme === 'glassmorphism') {
    localStorage.setItem('gm-color-mode-master', parsed.light === undefined ? 'auto' : parsed.light ? 'light' : 'dark')
  }
  applyCustomBackground(appearance, theme)
  root.dataset.themeReady = 'true'
  if (input) localStorage.setItem(APPEARANCE_CACHE, JSON.stringify(input))
}

export function getDarkOverride(): string | null {
  return localStorage.getItem(DARK_OVERRIDE)
}

/** 访客当前的明暗选择（浅 / 深 / 自动）；没选过返回 null，表示跟随主控。 */
export function getLuminaPlusModeSetting(): LuminaPlusModeSetting | null {
  try {
    const saved = localStorage.getItem(LUMINAPLUS_MODE_KEY)
    return isLuminaPlusModeSetting(saved) ? saved : null
  } catch {
    return null
  }
}

/** 访客手动选择 LuminaPlus 的配色与明暗：两项一起记下，旧版合并值不再使用。 */
export function setLuminaPlusAppearance(next: { palette: LuminaPlusPalette; mode: LuminaPlusModeSetting }) {
  localStorage.setItem(LUMINAPLUS_PALETTE_KEY, next.palette)
  localStorage.setItem(LUMINAPLUS_MODE_KEY, next.mode)
  localStorage.removeItem(LUMINAPLUS_COLOR_KEY)
  applyAppearance()
}

/** 配色与明暗都恢复跟随主控（同时不再参考其他主题留下的旧深色设置）。 */
export function followControllerLuminaPlusAppearance() {
  localStorage.removeItem(LUMINAPLUS_PALETTE_KEY)
  localStorage.removeItem(LUMINAPLUS_MODE_KEY)
  localStorage.setItem(LUMINAPLUS_COLOR_KEY, 'auto')
  applyAppearance()
}

/** 哪吒主题：访客选浅色 / 深色，传 null 表示跟随系统 */
export function setNezhaMode(mode: 'light' | 'dark' | null) {
  try {
    if (mode) localStorage.setItem(NEZHA_MODE_KEY, mode)
    else localStorage.removeItem(NEZHA_MODE_KEY)
  } catch { /* 隐私模式下只在本页生效 */ }
  applyAppearance()
}

export function getNezhaMode(): 'light' | 'dark' | null {
  try {
    const saved = localStorage.getItem(NEZHA_MODE_KEY)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

/** Pane 主题：访客选浅色 / 深色，传 null 表示跟随系统 */
export function setPaneMode(mode: 'light' | 'dark' | null) {
  try {
    if (mode) localStorage.setItem(PANE_MODE_KEY, mode)
    else localStorage.removeItem(PANE_MODE_KEY)
  } catch { /* 隐私模式下只在本页生效 */ }
  applyAppearance()
}

export function getPaneMode(): 'light' | 'dark' | null {
  try {
    const saved = localStorage.getItem(PANE_MODE_KEY)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

export type CosmosMode = 'light' | 'dark' | 'auto'

/** 深空星海主题：访客选浅色 / 深色 / 跟随系统 */
export function setCosmosMode(mode: CosmosMode) {
  try { localStorage.setItem(COSMOS_MODE_KEY, mode) } catch { /* 隐私模式下只在本页生效 */ }
  applyAppearance()
}

/** 深空星海当前生效的明暗设置（访客的选择，或主控主题名的后缀，都没有就是自动），「外观」面板按它高亮 */
export function effectiveCosmosMode(): CosmosMode {
  return cosmosMode(getCosmosMode(), parseThemeName(getThemeOverride() || lastAppliedAppearance?.theme || 'cosmos').light)
}

export function getCosmosMode(): CosmosMode | null {
  try {
    const saved = localStorage.getItem(COSMOS_MODE_KEY)
    return saved === 'light' || saved === 'dark' || saved === 'auto' ? saved : null
  } catch {
    return null
  }
}

/** 子午线主题：访客选浅色（Romance）/ 深色（Umbrella）/ 跟随系统 */
export function setMeridianMode(mode: CosmosMode) {
  try { localStorage.setItem(MERIDIAN_MODE_KEY, mode) } catch { /* 隐私模式下只在本页生效 */ }
  applyAppearance()
}

/** 子午线当前生效的明暗设置（访客的选择，或主控主题名的后缀，都没有就是自动） */
export function effectiveMeridianMode(): CosmosMode {
  return cosmosMode(getMeridianMode(), parseThemeName(getThemeOverride() || lastAppliedAppearance?.theme || 'meridian').light)
}

export function getMeridianMode(): CosmosMode | null {
  try {
    const saved = localStorage.getItem(MERIDIAN_MODE_KEY)
    return saved === 'light' || saved === 'dark' || saved === 'auto' ? saved : null
  } catch {
    return null
  }
}

function savedStarTidePalette(): StarTidePalette | null {
  try {
    const value = localStorage.getItem(STARTIDE_PALETTE_KEY)
    return value === 'meridian' || value === 'spring2027' ? value : null
  } catch { return null }
}

export function setStarTidePalette(palette: StarTidePalette) {
  try { localStorage.setItem(STARTIDE_PALETTE_KEY, palette) } catch { /* 隐私模式 */ }
  applyAppearance()
}

export function setDarkOverride(mode: 'dark' | 'light' | 'gold' | 'platinum' | null) {
  if (mode) {
    localStorage.setItem(DARK_OVERRIDE, mode)
  } else {
    localStorage.removeItem(DARK_OVERRIDE)
  }
  applyAppearance()
}

const THEME_CYCLE: ThemeName[] = ['pixel', 'flat', 'anime', 'glass', 'lumina']

export function getThemeOverride(): ThemeName | null {
  return canonicalThemeOverride(localStorage.getItem(THEME_OVERRIDE)) as ThemeName | null
}

// 当前生效主题: 用户手动 override 优先，否则主控下发的 theme（内置名归一化小写，自定义名原样）。
// 视图分支（如 theme==='lumina' 渲染 ServerCardLumina）应读这个，而不是只看 override。
export function getActiveTheme(): string {
  const override = getThemeOverride()
  if (override) return parseThemeName(override).theme
  try {
    const cached = JSON.parse(localStorage.getItem(APPEARANCE_CACHE) || 'null') as ProbeAppearance | null
    return parseThemeName(cached?.theme || 'pixel').theme
  } catch {
    return 'pixel'
  }
}

export function cycleTheme(): ThemeName | null {
  const current = getThemeOverride()
  if (!current) {
    localStorage.setItem(THEME_OVERRIDE, 'pixel')
    applyAppearance()
    return 'pixel'
  }
  const idx = THEME_CYCLE.indexOf(current)
  if (idx < 0 || idx >= THEME_CYCLE.length - 1) {
    localStorage.removeItem(THEME_OVERRIDE)
    applyAppearance()
    return null
  }
  const next = THEME_CYCLE[idx + 1]
  localStorage.setItem(THEME_OVERRIDE, next)
  applyAppearance()
  return next
}

export function setTheme(name: ThemeName | null): ThemeName | null {
  if (name) {
    localStorage.setItem(THEME_OVERRIDE, name)
  } else {
    localStorage.removeItem(THEME_OVERRIDE)
  }
  applyAppearance()
  return name
}

// 浏览器标签页图标(favicon): 主控下发的 icon 为 base64 data URI 或 URL,
// 这里每帧幂等设置, 只有变化才动 DOM; 无图标时不干预(保留 index.html 默认)。
let faviconHref = ''
function applyFavicon(icon?: string) {
  const href = (icon || '').trim()
  if (!href || href === faviconHref) return
  faviconHref = href
  let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']")
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  link.href = href
}

export interface ProbeState {
  data?: ProbePayload
  error?: string
  /** 最近一次收到数据的时间（毫秒时间戳），用于提示主控断联时页面数据有多旧 */
  updatedAt?: number
  /** 正在显示稍早的数据（本机缓存的上次快照，或 Worker 冷启动时给的上一份快照），实时数据还没到 */
  fromSnapshot: boolean
  pingGroups: PingGroupConfig
  networkSpeedUnit: NetworkSpeedUnit
  connectionChartEnabled: boolean | undefined
}

declare global {
  interface Window {
    /** index.html 里提前发出的首帧请求，只用一次。 */
    __probeFirstFetch?: Promise<Response | null>
  }
}

const HIDDEN_PAUSE_MS = 60_000
// 首帧 HTTP 迟迟没回来时，最多等这么久就连 WS，由 WS 兜底拿数据。
const WS_CONNECT_FALLBACK_MS = 3_000
const RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 30_000]

const ProbeContext = createContext<ProbeState | null>(null)

function useProbeConnection(): ProbeState {
  const [data, setData] = useState<ProbePayload>()
  const [error, setError] = useState<string>()
  const [updatedAt, setUpdatedAt] = useState<number>()
  const [fromSnapshot, setFromSnapshot] = useState(false)
  const [pingGroups, setPingGroups] = useState(runtimePingGroups)
  const [networkSpeedUnit, setNetworkSpeedUnit] = useState(runtimeNetworkSpeedUnit)
  const [connectionChartEnabled, setConnectionChartEnabled] = useState(runtimeConnectionChartEnabled)
  const timer = useRef<number | undefined>(undefined)
  const watchdogTimer = useRef<number | undefined>(undefined)
  const lastFrameAt = useRef(0)
  const wsRef = useRef<WebSocket | undefined>(undefined)

  useEffect(() => {
    let stopped = false
    // 页面在后台超过 HIDDEN_PAUSE_MS 就断开实时连接：否则一个忘了关的标签页会让
    // ProbeHub 一直每 3 秒拉主控，浏览器也每 3 秒解析一次完整快照。回到前台立即补帧并重连。
    let paused = false
    let hiddenTimer: number | undefined
    // 断线后按退避间隔自动重连（此前一断就只剩 HTTP 轮询，直到页面切回前台才重连）
    let reconnectTimer: number | undefined
    let reconnectAttempt = 0

    let liveFrameSeen = false
    // 已显示的快照（IndexedDB 或 Worker 给的旧快照）的时间，只让更新的那份顶替
    let shownSnapshotAt = 0

    const display = (payload: ProbePayload, receivedAt: number) => {
      applyAppearance(payload.appearance)
      applyFavicon(payload.icon)
      const visiblePayload = applyPayloadVisibility(enrichPayload(payload))
      setData(visiblePayload)
      setUpdatedAt(receivedAt)
      if (payload.title) document.title = payload.title
    }
    const accept = (payload: ProbePayload) => {
      if (stopped) return
      liveFrameSeen = true
      display(payload, Date.now())
      setError(undefined)
      setFromSnapshot(false)
      rememberProbeSnapshot(payload)
    }
    const poll = async () => {
      try {
        const firstFetch = window.__probeFirstFetch
        window.__probeFirstFetch = undefined
        const response = await firstFetch ?? await fetch('/api/probe', { cache: 'no-store' })
        const missingSetup = response.headers.get(SETUP_ERROR_HEADER)
        if (missingSetup) throw new Error(setupErrorMessage(missingSetup))
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        // 冷启动时 Worker 先给上一份快照（X-Probe-Stale-Age 为它的秒数），按「上次的数据」显示，不算实时帧
        const staleAge = Number(response.headers.get('X-Probe-Stale-Age'))
        if (response.headers.has('X-Probe-Stale-Age') && Number.isFinite(staleAge) && staleAge > 0) {
          // 这一份是旧的，实时数据要等 WS：响应头一到就去连，握手和这份快照的下载、解析同时进行。
          // 正在按退避间隔等重连时不插队。
          if (reconnectTimer === undefined) connect()
          const snapshot = staleSnapshot(await response.json() as ProbePayload, Date.now() - staleAge * 1000)
          if (stopped || liveFrameSeen || !snapshot || snapshot.savedAt <= shownSnapshotAt) return
          shownSnapshotAt = snapshot.savedAt
          display(snapshot.payload, snapshot.savedAt)
          setError(undefined)
          setFromSnapshot(true)
          return
        }
        accept(await response.json() as ProbePayload)
      } catch (cause) {
        if (!stopped) setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    const stopPolling = () => {
      if (timer.current) {
        window.clearInterval(timer.current)
        timer.current = undefined
      }
    }
    const startPolling = () => {
      if (stopped || paused || timer.current) return undefined
      timer.current = window.setInterval(poll, 5000)
      return poll()
    }

    applyAppearance()
    void loadRuntimeThemeConfig().then(() => {
      if (!stopped) {
        setPingGroups(runtimePingGroups)
        setNetworkSpeedUnit(runtimeNetworkSpeedUnit)
        setConnectionChartEnabled(runtimeConnectionChartEnabled)
      }
    })
    // 先轮询一次拿首帧数据, 同时连 WS; 之后由 watchdog 统一裁决:
    // WS 有帧 → 暂停轮询(帧即数据, 免每 5s 打主控一次);
    // WS 无帧 15s / 关闭 / 出错 → 恢复轮询兜底。
    const scheduleReconnect = () => {
      if (stopped || paused || reconnectTimer !== undefined) return
      const delay = RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)]
      reconnectAttempt++
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined
        connect()
      }, delay)
    }
    const connect = () => {
      if (stopped || paused || wsRef.current) return
      try {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        // delta=2：声明支持第 2 版增量帧（见 probe-delta.ts），基准是这条连接上一帧还原出的完整数据
        const ws = new WebSocket(`${protocol}//${location.host}/api/stream?delta=2`)
        let base: ProbePayload | undefined
        wsRef.current = ws
        ws.onmessage = (event) => {
          let frame: unknown
          try {
            frame = JSON.parse(event.data)
          } catch {
            return // wait for next frame
          }
          const payload = isProbeDeltaFrame(frame) ? applyProbeDelta(frame, base) : frame as ProbePayload
          if (!payload) {
            // 基准对不上：断开重连，ProbeHub 会先发完整帧
            base = undefined
            ws.close()
            return
          }
          base = payload
          reconnectAttempt = 0
          accept(payload)
          lastFrameAt.current = Date.now()
        }
        ws.onerror = () => startPolling()
        ws.onclose = () => {
          if (wsRef.current !== ws) return // 主动断开（后台暂停 / 卸载）不重连
          wsRef.current = undefined
          startPolling()
          scheduleReconnect()
        }
      } catch {
        startPolling()
        scheduleReconnect()
      }
    }
    const disconnect = () => {
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
      reconnectTimer = undefined
      const ws = wsRef.current
      wsRef.current = undefined
      ws?.close()
    }
    const pause = () => {
      hiddenTimer = undefined
      if (paused || stopped) return
      paused = true
      stopPolling()
      disconnect()
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (!paused && hiddenTimer === undefined) hiddenTimer = window.setTimeout(pause, HIDDEN_PAUSE_MS)
        return
      }
      if (hiddenTimer !== undefined) window.clearTimeout(hiddenTimer)
      hiddenTimer = undefined
      if (!paused) return
      paused = false
      lastFrameAt.current = 0
      reconnectAttempt = 0
      startPolling()
      connect()
    }
    // 上次的快照和首帧请求同时开始，谁先到先显示；实时数据一旦到了，快照就不再用。
    void readProbeSnapshot().then((snapshot) => {
      if (!snapshot || stopped || liveFrameSeen || snapshot.savedAt <= shownSnapshotAt) return
      shownSnapshotAt = snapshot.savedAt
      display(snapshot.payload, snapshot.savedAt)
      setFromSnapshot(true)
    })
    // WS 连上后主控也会先推一整份快照，和首帧 HTTP 同时下载只会互相抢带宽，所以等首帧到了再连。
    const wsFallbackTimer = window.setTimeout(connect, WS_CONNECT_FALLBACK_MS)
    void startPolling()?.finally(() => {
      window.clearTimeout(wsFallbackTimer)
      connect()
    })
    document.addEventListener('visibilitychange', onVisibilityChange)
    if (document.visibilityState === 'hidden') onVisibilityChange()

    // 看门狗(2s 一跳): WS 打开且 15s 内有帧 → 停轮询; 否则恢复轮询。
    // 覆盖两类场景: WS 假死(代理保持连接但不推帧, 原代码因此无条件轮询,
    // 导致主控每 5s 一次 key exchange + information_schema 无缓存查询 → CPU 高)
    // 与 WS 未连上(回调兜底之外的双保险)。
    watchdogTimer.current = window.setInterval(() => {
      if (stopped || paused) return
      const current = wsRef.current
      const alive = !!current && current.readyState === WebSocket.OPEN && Date.now() - lastFrameAt.current < 15000
      if (alive) stopPolling()
      else startPolling()
    }, 2000)

    return () => {
      stopped = true
      window.clearTimeout(wsFallbackTimer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (hiddenTimer !== undefined) window.clearTimeout(hiddenTimer)
      disconnect()
      if (timer.current) window.clearInterval(timer.current)
      timer.current = undefined
      if (watchdogTimer.current) window.clearInterval(watchdogTimer.current)
      watchdogTimer.current = undefined
    }
  }, [])

  // 主控开了「三网延迟」就以主控选的三个代表点为准，没开才用 Cloudflare 运行时变量里的延迟组设置。
  // 依赖用序列化后的字符串：tri_isp 每帧都是新对象，内容不变时不能让卡片重算。
  const triIspKey = JSON.stringify(data?.tri_isp ?? null)
  const effectivePingGroups = useMemo(() => applyTriIsp(pingGroups, JSON.parse(triIspKey)), [pingGroups, triIspKey])

  return { data, error, updatedAt, fromSnapshot, pingGroups: effectivePingGroups, networkSpeedUnit, connectionChartEnabled }
}

// 全站只在 Provider 内建立一套 HTTP/WS 连接。各主题调用 useProbe() 时只读取
// 同一个 Context，避免 Root + App/Ran 为每个标签页重复连接主控。
export function ProbeProvider({ children }: { children: ReactNode }) {
  const value = useProbeConnection()
  return createElement(ProbeContext.Provider, { value }, children)
}

export function useProbe(): ProbeState {
  const value = useContext(ProbeContext)
  if (!value) throw new Error('useProbe must be used within ProbeProvider')
  return value
}
