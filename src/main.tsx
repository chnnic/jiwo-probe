import { StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { lazyTheme } from './lazy-theme'
import { App, prefetchThemeChunks, preloadActiveThemeChunk } from './App'
import { THEME_PICKER_INTENT_EVENT } from './theme-picker-model'
import { parseThemeName } from './theme-name'
import { applyAppearance, getActiveTheme, getThemeOverride, ProbeProvider, useProbe } from './use-probe'
import { installFlagFont } from './flag-font'
import { skipAnimationIterationEvents } from './skip-iteration-events'
import { pauseOffscreenAnimations } from './offscreen-animations'
import './styles.css'
import './server-capabilities.css'
import './connection-colors.css'
import './lumina-paper.css'

installFlagFont()
// 必须在 createRoot 之前：React 挂载时才注册事件监听
skipAnimationIterationEvents()
// 同样在挂载之前：动画开始时只通知一次，错过了就盯不上
pauseOffscreenAnimations()

// Ran 主题界面（复刻 Komari-Ran-Theme · 精密金工质感），懒加载保持首屏体积。
// 主控下发 theme 为 ran 系列（ran/ran-night/ran-mist/...）时渲染金工界面，
// 其余（pixel/flat/anime/glass/lumina/自定义）渲染经典界面。
const RanApp = lazyTheme(async () => ({ default: (await import('./ran/RanApp')).RanApp }))

const RAN_PREFIX = /^ran(-|$)/i

function isRanTheme(theme: string): boolean {
  return RAN_PREFIX.test(theme)
}

function Root() {
  const [theme, setTheme] = useState<string>(() => getActiveTheme())
  // 主控下发变化（WS/poll 新帧）→ 同步切换界面
  useProbe()
  useEffect(() => {
    const refresh = () => setTheme(getActiveTheme())
    refresh()
    // applyAppearance 会改 documentElement 类，监听类变化即可捕获主控下发
    const observer = new MutationObserver(refresh)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const ran = isRanTheme(theme)
  return (
    <Suspense fallback={<main className="center">{ran ? 'Loading Ran…' : 'Loading…'}</main>}>
      {ran ? <RanApp initialTheme={theme.toLowerCase()} /> : <App />}
    </Suspense>
  )
}

applyAppearance()
const initialTheme = getActiveTheme()
preloadActiveThemeChunk(initialTheme)
// 复用 HTML 发出的首帧请求，只读响应头，不占用正文，也不等待预载完成。
window.__probeFirstFetch?.then(response => {
  const hint = response?.ok && response.headers.get('X-Probe-Theme')
  if (!hint || getThemeOverride()) return
  const theme = parseThemeName(hint).theme
  if (theme === initialTheme) return
  if (isRanTheme(theme)) void RanApp.preload().catch(() => {})
  else preloadActiveThemeChunk(theme)
})
window.addEventListener(THEME_PICKER_INTENT_EVENT, prefetchThemeChunks, { once: true })
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ProbeProvider>
      <Root />
    </ProbeProvider>
  </StrictMode>,
)
