// 子午线主题（主题名 meridian）。界面参考 Meridian（Rosélune）面板的状态页：浅色是它的 Romance 外观，深色是 Umbrella 外观。
// 那个项目是 AGPL-3.0，和本仓库的许可证不相容，所以这里没有用它的任何代码和素材，版式、配色照着它的截图重新写的
// （说明见 NOTICE.md）。总览、服务器、转发链、网络质量在这一个外壳里按地址切换，服务器详情是盖在页面上的侧边抽屉。
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'
import type { ProbePayload, ProbeServer, ThemeName } from '../types'
import { ThemeSelect } from '../ThemePicker'
import { PasskeyLogin } from '../PasskeyLogin'
import { Twemoji } from '../Twemoji'
import { ProbeLicenseBar } from '../components/ProbeLicenseBar'
import { applyAppearance, effectiveMeridianMode, getThemeOverride, setMeridianMode, useProbe, type CosmosMode } from '../use-probe'
import { isStale, staleDataLabel, snapshotHintLabel } from '../stale-data'
import { useSnapshotHint } from '../use-snapshot-hint'
import { ProbeHistoryDaysContext } from '../use-probe-range'
import { clockParts } from './meridian-model'
import { PAGE_HREF, readRoute, type MeridianPage, type MeridianRoute } from './meridian-ui'
import MeridianOverview from './MeridianOverview'
import './meridian.css'

const MeridianServers = lazy(() => import('./MeridianServers'))
const MeridianDetail = lazy(() => import('./MeridianDetail'))
const MeridianForward = lazy(() => import('./MeridianForward'))
const MeridianQuality = lazy(() => import('./MeridianQuality'))

const MODE_ORDER: CosmosMode[] = ['auto', 'light', 'dark']
const MODE_LABEL: Record<CosmosMode, string> = { auto: '跟随系统', light: '浅色（Romance）', dark: '深色（Umbrella）' }

/** 顶栏的钟：每秒只重画这一小块 */
function Clock({ title }: { title: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const parts = clockParts(now)
  return <a href="#/" className="md-clock" aria-label={title}>
    <time className="md-clock-time" dateTime={now.toISOString()}>{parts.time}</time>
    <span className="md-clock-meta"><b><Twemoji>{title}</Twemoji></b><span>{parts.date} · {parts.zone}</span></span>
  </a>
}

function Header({ data, page, error, fromSnapshot, forwardEnabled, qualityEnabled, mode, onMode, onThemeChange }: {
  data: ProbePayload; page: MeridianPage; error?: string; fromSnapshot: boolean; forwardEnabled: boolean; qualityEnabled: boolean
  mode: CosmosMode; onMode: (value: CosmosMode) => void; onThemeChange: (name: ThemeName | null) => void
}) {
  const title = data.title?.trim() || 'Jiwo Probe'
  // 主菜单：总览 / 服务器 / 转发链 / 网络质量；主控没开转发链、或没有一台服务器配了延迟监控时，对应的那一项不出现
  const items: { key: MeridianPage; label: string }[] = [
    { key: 'home', label: '总览' }, { key: 'servers', label: '服务器' },
    ...(forwardEnabled ? [{ key: 'forward' as const, label: '转发链' }] : []),
    ...(qualityEnabled ? [{ key: 'network' as const, label: '网络质量' }] : []),
  ]
  const live = error ? { tone: 'bad', text: '连接中断' } : fromSnapshot ? { tone: 'warn', text: '稍早的数据' } : { tone: 'ok', text: '实时' }
  const ModeIcon = mode === 'auto' ? SunMoon : mode === 'light' ? Sun : Moon
  return <header className="md-header">
    <div className="md-header-inner">
      <Clock title={title} />
      <nav className="md-nav" aria-label="主导航">
        {items.map((item) => <a key={item.key} href={PAGE_HREF[item.key]} className={page === item.key ? 'is-active' : ''} aria-current={page === item.key ? 'page' : undefined}>{item.label}</a>)}
      </nav>
      <div className="md-header-right">
        <span className={`md-live is-${live.tone}`} title={error ? `连接中断，显示最近的数据：${error}` : '主控推送新数据时页面自动更新'}><i aria-hidden="true" />{live.text}</span>
        <button type="button" className="md-icon-btn" title={`明暗：${MODE_LABEL[mode]}（点击切换）`} aria-label={`明暗：${MODE_LABEL[mode]}，点击切换`}
          onClick={() => onMode(MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length])}><ModeIcon size={14} /></button>
        <ThemeSelect value={getThemeOverride()} onChange={onThemeChange} buttonClassName="md-icon-btn md-theme-btn" />
        <PasskeyLogin buttonClassName="md-icon-btn" iconSize={14} />
      </div>
    </div>
  </header>
}

/** 连接中断超过 20 秒，或正在显示稍早的数据时，顶栏下出一条提示 */
function ConnectionBanner({ error, updatedAt, fromSnapshot }: { error?: string; updatedAt?: number; fromSnapshot: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  const watching = !!error || fromSnapshot
  useEffect(() => {
    if (!watching) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [watching])
  // 快照提示按「这份快照显示了多久」计时，不按数据年龄：数据本来就是旧的，按年龄算会一打开就提示
  const snapshotHint = useSnapshotHint(fromSnapshot, updatedAt)
  if (updatedAt === undefined) return null
  const stale = isStale(error, updatedAt, now)
  if (!stale && !snapshotHint) return null
  return <div className={`md-banner ${stale ? 'is-bad' : 'is-warn'}`} role="status" aria-live="polite">{stale ? staleDataLabel(now - updatedAt, updatedAt) : snapshotHintLabel(updatedAt)}</div>
}

export default function MeridianApp({ data, error, onThemeChange }: { data: ProbePayload; error?: string; onThemeChange: (name: ThemeName | null) => void }) {
  const servers: ProbeServer[] = data.servers || []
  const { updatedAt, fromSnapshot } = useProbe()
  const [route, setRoute] = useState<MeridianRoute>(() => readRoute(location.hash, 'home'))
  const lastPage = useRef<MeridianPage>(route.page)
  useEffect(() => {
    const onHashChange = () => {
      const next = readRoute(location.hash, lastPage.current)
      // 换页回到顶部；打开、关闭详情抽屉时后面的页面不动
      if (next.page !== lastPage.current) window.scrollTo(0, 0)
      lastPage.current = next.page
      setRoute(next)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // 明暗：实际生效的是 <html> 上的 dark 类（applyAppearance 按访客选择、主控主题名后缀、系统设置算出来）
  const [, setSchemeTick] = useState(0)
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return
    const listener = () => { if (effectiveMeridianMode() === 'auto') { applyAppearance(); setSchemeTick((value) => value + 1) } }
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  const dark = document.documentElement.classList.contains('dark')
  const mode = effectiveMeridianMode()

  const forwardEnabled = data.show_forward !== false && (!!data.show_forward || !!data.forward?.length)
  const qualityEnabled = useMemo(() => servers.some((server) => !!server.ping?.length), [servers])
  const page: MeridianPage = (route.page === 'forward' && !forwardEnabled) || (route.page === 'network' && !qualityEnabled) ? 'home' : route.page
  const detail = route.server !== undefined ? servers[route.server] : undefined
  const closeDetail = () => { location.hash = PAGE_HREF[page] }

  // 抽屉开着时后面的页面不跟着滚
  const drawerOpen = route.server !== undefined
  useEffect(() => {
    if (!drawerOpen) return
    document.documentElement.classList.add('md-drawer-open')
    return () => document.documentElement.classList.remove('md-drawer-open')
  }, [drawerOpen])

  const title = data.title?.trim() || 'Jiwo Probe'
  return <ProbeHistoryDaysContext.Provider value={data.history_days}>
    <div className="md-app">
      <Header data={data} page={page} error={error} fromSnapshot={fromSnapshot} forwardEnabled={forwardEnabled} qualityEnabled={qualityEnabled}
        mode={mode} onMode={(value) => { setMeridianMode(value); setSchemeTick((tick) => tick + 1) }} onThemeChange={onThemeChange} />
      <ConnectionBanner error={error} updatedAt={updatedAt} fromSnapshot={fromSnapshot} />
      {page === 'home' && <MeridianOverview data={data} error={error} dark={dark} live={!fromSnapshot} />}
      <Suspense fallback={<main className="md-main" />}>
        {page === 'servers' && <MeridianServers data={data} />}
        {page === 'forward' && <MeridianForward data={data} />}
        {page === 'network' && <MeridianQuality data={data} />}
      </Suspense>
      <footer className="md-footer">
        <span><Twemoji>{title}</Twemoji></span>
        <span className="md-footer-links">
          <a href="https://github.com/chnnic/jiwo-probe" target="_blank" rel="noreferrer">Powered by Jiwo Probe</a>
          <a href="https://github.com/Dokoyamo-Lisa/Meridian" target="_blank" rel="noreferrer">界面参考 Meridian</a>
        </span>
      </footer>
      <ProbeLicenseBar badges={data.license_badge} storageKey="jiwo-meridian-license-anim" className="probe-license-bar md-license" toggleClassName="probe-license-toggle" />
      {drawerOpen && <Suspense fallback={null}>
        <MeridianDetail data={data} server={detail} index={route.server!} onClose={closeDetail} />
      </Suspense>}
    </div>
  </ProbeHistoryDaysContext.Provider>
}
