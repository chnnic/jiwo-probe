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
 * 与上游 readSettings 同形。星空固定用上游的「低功耗」档：粒子减半、按设备像素比 1 绘制、每秒约 20 帧；
 * 地球同样每秒约 20 帧，但按屏幕的像素比画（最多 2 倍）
 * （整屏的背景动画每多画一帧，整页就多合成一次，见 AGENTS.md「动画开销」）。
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
    eco: true,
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

const PACE_MS = 50

/** 离下一个 50ms 整格还有多久；太近就排到再下一格。星空和地球共用，两边的重画落在同一帧。 */
export function paceDelay(now = performance.now()) {
  const left = PACE_MS - (now % PACE_MS)
  return left < 8 ? left + PACE_MS : left
}
