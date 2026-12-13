import { useSyncExternalStore } from 'react'

/**
 * 访客的背景图开关：当前主题有背景图（Cloudflare 的 PROBE_BACKGROUND_URL 对这个主题生效，或 Glassmorphism 自带的背景图）时，
 * 页首多一个按钮，关掉后回到主题原生的纯色 / 渐变背景。选择存在浏览器里，各主题共用。
 */
export const BACKGROUND_OFF_KEY = 'jiwo-background-off'

export interface BackgroundSource {
  /** Cloudflare 自定义背景对当前主题生效 */
  custom: boolean
  /** 主题自带背景图（Glassmorphism） */
  builtin: boolean
}

/** 根元素要挂哪些类、按钮显不显示 */
export function backgroundState(source: BackgroundSource, hidden: boolean): { available: boolean; customClass: boolean; offClass: boolean } {
  const available = source.custom || source.builtin
  return { available, customClass: source.custom && !hidden, offClass: available && hidden }
}

function readHidden(): boolean {
  try {
    return localStorage.getItem(BACKGROUND_OFF_KEY) === '1'
  } catch {
    return false
  }
}

let source: BackgroundSource = { custom: false, builtin: false }
let hidden = typeof localStorage === 'undefined' ? false : readHidden()
let snapshot = { available: false, hidden }
const listeners = new Set<() => void>()

function sync(): void {
  const state = backgroundState(source, hidden)
  const root = document.documentElement
  root.classList.toggle('probe-custom-background', state.customClass)
  root.classList.toggle('probe-background-off', state.offClass)
  if (snapshot.available !== state.available || snapshot.hidden !== hidden) {
    snapshot = { available: state.available, hidden }
    listeners.forEach((listener) => listener())
  }
}

/** 主题或背景配置变化时由 use-probe 调用 */
export function setBackgroundSource(next: BackgroundSource): void {
  source = next
  sync()
}

export function toggleBackground(): void {
  hidden = !hidden
  try {
    if (hidden) localStorage.setItem(BACKGROUND_OFF_KEY, '1')
    else localStorage.removeItem(BACKGROUND_OFF_KEY)
  } catch {
    /* 隐私模式下只在本次会话生效 */
  }
  sync()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBackgroundToggle(): { available: boolean; hidden: boolean; toggle: () => void } {
  const state = useSyncExternalStore(subscribe, () => snapshot)
  return { ...state, toggle: toggleBackground }
}
