// 深空星海主题的外观与动效设置。上游（Obsidian Cosmos）由站长在 DStatus 后台配置，本站没有主题后台，
// 改成访客本机的选择（localStorage），默认值照上游；移植来的组件仍通过 useThemeSettings / reduceMotion 读取。
import { createContext, useContext } from 'react'

export type CosmosAccent = 'gold' | 'ice' | 'violet'
/** full：星空漂移、地球自转；quiet：停掉背景和地球的自动运动，保留操作反馈；static：再关掉切页和数字缓动 */
export type CosmosMotion = 'full' | 'quiet' | 'static'

export const COSMOS_ACCENT_KEY = 'jiwo-cosmos-accent'
export const COSMOS_MOTION_KEY = 'jiwo-cosmos-motion'
export const COSMOS_ACCENTS: { key: CosmosAccent; label: string; color: string }[] = [
  { key: 'gold', label: '星金', color: '#f0b35a' },
  { key: 'ice', label: '冰蓝', color: '#7daef2' },
  { key: 'violet', label: '星紫', color: '#b89cf8' },
]
export const COSMOS_MOTIONS: { key: CosmosMotion; label: string; hint: string }[] = [
  { key: 'full', label: '完整', hint: '星空漂移、地球自转' },
  { key: 'quiet', label: '精简', hint: '停掉星空和地球的自动运动' },
  { key: 'static', label: '静止', hint: '再关掉切页和数值缓动' },
]

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

export function readAccent(): CosmosAccent {
  const saved = read(COSMOS_ACCENT_KEY)
  return saved === 'ice' || saved === 'violet' ? saved : 'gold'
}

export function readMotion(): CosmosMotion {
  const saved = read(COSMOS_MOTION_KEY)
  return saved === 'quiet' || saved === 'static' ? saved : 'full'
}

export function saveSetting(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 隐私模式下只在本页生效 */ }
}

/**
 * 与上游 readSettings 同形。星空用上游的默认档（不开低功耗）：完整的星数、按 1.5 倍像素比画，
 * 镜头静止时每秒 30 帧（requestPaced）、镜头在动时逐帧；地球按屏幕的像素比画（最多 2 倍），在屏幕里就逐帧画。
 * 2026-12-18 之前用的是低功耗档（星数减半、1 倍像素比、两块画布都是每秒 20 帧），用户反馈星空不够流畅清晰、地球自转一跳一跳。
 */
export function buildSettings(accent: CosmosAccent, motion: CosmosMotion, options: { showRoutes?: boolean; showGlobe?: boolean; light?: boolean } = {}) {
  return {
    /** 浅色模式：星空和地球两块画布按这个换调色板（页面其余部分走 CSS 变量） */
    light: options.light === true,
    showRoutes: options.showRoutes !== false,
    accent,
    staticMotion: motion === 'static',
    quiet: motion !== 'full',
    stars: true,
    sparse: false,
    brightness: 1,
    drift: 1,
    eco: false,
    showGlobe: options.showGlobe !== false,
    rotation: 5.2,
    hoverRegion: true,
    showMetrics: true,
    showThroughput: true,
    cardGlow: true,
    compactCards: false,
  }
}

export type CosmosSettings = ReturnType<typeof buildSettings>

export const ThemeSettings = createContext<CosmosSettings>(buildSettings('gold', 'full'))
export const useThemeSettings = () => useContext(ThemeSettings)

/** 设置落到 <html> 上（样式按 :root.theme-cosmos[data-…] 读），返回撤销函数：换到别的主题时不留痕迹 */
export function applySettings(settings: CosmosSettings): () => void {
  const root = document.documentElement
  root.dataset.accent = settings.accent
  root.toggleAttribute('data-static-motion', settings.staticMotion)
  root.toggleAttribute('data-compact-cards', settings.compactCards)
  root.style.setProperty('--star-brightness', String(settings.brightness))
  return () => {
    delete root.dataset.accent
    root.removeAttribute('data-static-motion')
    root.removeAttribute('data-compact-cards')
    root.style.removeProperty('--star-brightness')
  }
}

export function reduceMotion(): boolean {
  return document.documentElement.hasAttribute('data-static-motion') ||
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * 两个限速帧至少隔这么久：60 / 90 / 120 / 144Hz 的屏幕上都落在 33ms 左右的那次刷新，也就是每秒 30 帧。
 * 到点的刷新比这早（定时器醒早了，或上一帧出晚了）就再等一次刷新。
 */
export const PACE_MIN_GAP_MS = 29
/** 定时器比最小间隔提前这么多醒：定时器会迟到，贴着最小间隔去等就会隔三差五错过那次刷新、拖到 50ms */
const PACE_TIMER_LEAD_MS = 9

/** 离该去要下一个限速帧还有多久 */
export const pacedWait = (lastAt: number, now: number) => Math.max(0, lastAt + PACE_MIN_GAP_MS - PACE_TIMER_LEAD_MS - now)
/** 这次刷新离上一个限速帧够不够远 */
export const pacedDue = (lastAt: number, now: number) => now - lastAt >= PACE_MIN_GAP_MS

const pacedQueue = new Set<FrameRequestCallback>()
let pacedTimer = 0
let pacedFrame = 0
let lastPacedAt = 0

/**
 * 镜头静止时星空用的限速帧（每秒 30 帧）。每一帧都对齐屏幕刷新、间隔均匀——按固定毫秒数的定时器去排，
 * 间隔会在 33～83ms 之间摆动，看着发顿。地球滚出屏幕后，页面每秒只剩这 30 个主线程帧，不是 60 个。
 * 返回取消函数。
 */
export function requestPaced(callback: FrameRequestCallback): () => void {
  pacedQueue.add(callback)
  if (!pacedTimer && !pacedFrame) {
    const frame = (now: number) => {
      if (!pacedDue(lastPacedAt, now)) {
        pacedFrame = requestAnimationFrame(frame)
        return
      }
      pacedFrame = 0
      lastPacedAt = now
      const run = [...pacedQueue]
      pacedQueue.clear()
      for (const item of run) item(now)
    }
    pacedTimer = window.setTimeout(() => {
      pacedTimer = 0
      pacedFrame = requestAnimationFrame(frame)
    }, pacedWait(lastPacedAt, performance.now()))
  }
  return () => { pacedQueue.delete(callback) }
}
