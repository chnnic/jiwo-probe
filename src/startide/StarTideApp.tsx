import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Check, Leaf, Maximize, Minimize } from 'lucide-react'
import type { ProbePayload, ThemeName } from '../types'
import { ConnectionHistory } from '../ConnectionHistory'
import { ThemeSelect } from '../ThemePicker'
import { PasskeyLogin } from '../PasskeyLogin'
import { Twemoji } from '../Twemoji'
import { ProbeLicenseBar } from '../components/ProbeLicenseBar'
import { applyAppearance, effectiveStarTideMode, getThemeOverride, setStarTideMode, useProbe, type CosmosMode } from '../use-probe'
import { ProbeHistoryDaysContext } from '../use-probe-range'
import { isStale, snapshotHintLabel, staleDataLabel } from '../stale-data'
import { useSnapshotHint } from '../use-snapshot-hint'
import { clockParts } from '../meridian/meridian-model'
import { PAGE_HREF, readRoute, serverHref } from '../meridian/meridian-ui'
import StarTideOverview from './StarTideOverview'
import type { Reading } from './startide-model'
import '../meridian/meridian.css'
import './startide.css'

const StarTideServers = lazy(() => import('./StarTideServers'))
const MeridianDetail = lazy(() => import('../meridian/MeridianDetail'))
const modes = { auto: '跟随系统', light: '浅色 · Romance', dark: '深色 · Umbrella' }
const sections = { speed: 'speed', quota: 'quota', loss: 'ping', connections: 'resources', expiry: 'renewal', resources: 'resources' } as const

function Brand({ title }: { title?: string }) {
  return <a className="st-brand" href="#/">
    <svg viewBox="0 0 40 40" width="40" height="40" fill="none" aria-hidden="true">
      <path fill="currentColor" d="M23 1Q24.5 13 36 15Q24.5 16 23 28Q21 16 10 15Q21 13 23 1Z"/>
      <path fill="var(--md-line-2)" d="M8 3Q9 8 14 9Q9 10 8 15Q7 10 2 9Q7 8 8 3Z"/>
      <path stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" d="M2 25Q10 19 19 26T38 24"/>
      <path stroke="var(--md-line-2)" strokeWidth="2.6" strokeLinecap="round" d="M3 32Q10 27 19 33T37 31"/>
    </svg>
    <b>Star<i>Tide</i></b>
    {title && <span title={title}><Twemoji>{title}</Twemoji></span>}
  </a>
}

function LiveClock() {
  const { error, fromSnapshot, updatedAt } = useProbe()
  const hint = useSnapshotHint(fromSnapshot, updatedAt)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const { time, date, zone } = clockParts(new Date(now))
  const stale = updatedAt !== undefined && isStale(error, updatedAt, now)
  const last = updatedAt && clockParts(new Date(updatedAt)).time.slice(0, 5)
  const label = stale ? `断连 · ${last}` : error ? '重连中' : hint && last ? `快照 · ${last}` : fromSnapshot ? '历史快照' : '实时'
  const description = stale ? staleDataLabel(now - updatedAt, updatedAt) : error || (fromSnapshot && updatedAt ? snapshotHintLabel(updatedAt) : label)
  return <div className="st-clock">
    <span data-tone={error ? 'bad' : fromSnapshot ? 'warn' : 'live'} title={description} aria-label={description}><i />{label}</span>
    <time title={date + ' · ' + zone}>{time}</time>
  </div>
}

function Appearance() {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      if (effectiveStarTideMode() === 'auto') applyAppearance()
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const mode = effectiveStarTideMode()
  return <div className="st-appearance" ref={container}>
    <button type="button" ref={button} className="st-icon" title={'子午线配色 · ' + modes[mode]} aria-label="子午线配色" aria-expanded={open}
      onClick={() => setOpen(value => !value)}><Leaf size={17} /></button>
    {open && <div className="st-look" role="group" aria-label="子午线明暗">
      <div><i />子午线 <small>Meridian</small></div>
      {(Object.keys(modes) as CosmosMode[]).map(key => <button type="button" key={key} aria-pressed={key === mode}
        onClick={() => { setStarTideMode(key); setOpen(false); button.current?.focus() }}>
        {modes[key]}{key === mode && <Check size={15} />}
      </button>)}
    </div>}
  </div>
}

function useBigScreen() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement)
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement && !document.querySelector('dialog[open], .md-drawer, .md-globe.is-full')) setFull(false)
    }
    document.addEventListener('fullscreenchange', changed)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      document.removeEventListener('keydown', key)
    }
  }, [])
  const toggle = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (full) setFull(false)
    else {
      // 不支持浏览器全屏（如部分手机或内嵌页）时仍可收起导航。
      try { await document.documentElement.requestFullscreen() } catch { setFull(true) }
    }
  }
  return { full, toggle }
}

export default function StarTideApp({ data, error, onThemeChange }: {
  data: ProbePayload; error?: string; onThemeChange: (name: ThemeName | null) => void
}) {
  const [route, setRoute] = useState(() => readRoute(location.hash, 'home'))
  const [region, setRegion] = useState('')
  const [offline, setOffline] = useState(false)
  const [reading, setReading] = useState<Reading>()
  const previous = useRef(route.page)
  const trigger = useRef<HTMLElement | null>(null)
  const home = route.page === 'home'
  const { full, toggle } = useBigScreen()
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    // 地球在画布上绘制，系统、主控或访客切换配色时都需要刷新。
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const navigate = () => {
      const next = readRoute(location.hash, previous.current)
      if (next.page !== previous.current) window.scrollTo(0, 0)
      if (next.page === 'home') { setRegion(''); setOffline(false) }
      if (next.server !== undefined && !trigger.current && document.activeElement instanceof HTMLElement) {
        trigger.current = document.activeElement
      }
      setReading(current => current?.index === next.server ? current : undefined)
      previous.current = next.page
      setRoute(next)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const open = route.server !== undefined
  useEffect(() => {
    if (!open) {
      trigger.current?.focus({ preventScroll: true })
      trigger.current = null
      return
    }
    document.documentElement.classList.add('st-drawer-open')
    return () => document.documentElement.classList.remove('st-drawer-open')
  }, [open])
  const inspect = (row: Reading) => {
    setReading(row)
    location.hash = serverHref(row.index)
  }
  const active = reading?.index === route.server ? reading : undefined
  const focus = active?.kind === 'loss' ? active : undefined
  const server = route.server !== undefined ? data.servers?.[route.server] : undefined
  const fullscreenLabel = full ? '退出大屏' : '全屏监控'
  return <ProbeHistoryDaysContext.Provider value={data.history_days}>
    <div className={`st-app ${full ? 'st-full' : ''}`}>
      <div inert={open}>
        <header className="st-top">
          <Brand title={data.title?.trim()} />
          <nav aria-label="主导航">
            <a href="#/" aria-current={home ? 'page' : undefined}>总览</a>
            <a href="#/servers" aria-current={!home ? 'page' : undefined}>服务器</a>
          </nav>
          <div className="st-controls">
            <LiveClock />
            <button type="button" className="st-icon st-screen" title={fullscreenLabel} aria-label={fullscreenLabel} onClick={toggle}>
              {full ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
            <PasskeyLogin buttonClassName="st-icon" iconSize={16} />
            <ThemeSelect value={getThemeOverride()} onChange={onThemeChange} buttonClassName="st-icon" />
            <Appearance />
          </div>
        </header>
        {home ? <StarTideOverview data={data} error={error} dark={dark} inspect={inspect}
          onOffline={() => { setOffline(true); location.hash = PAGE_HREF.servers }}
          onRegion={key => { setRegion(key); location.hash = PAGE_HREF.servers }} />
          : <Suspense fallback={<main className="st-wait">正在加载服务器…</main>}>
            <StarTideServers data={data} initialRegion={region} offline={offline} key={route.page} matrix={route.page === 'network'} />
          </Suspense>}
        <div className="st-foot">
          <div className="st-base">
            <span>StarTide · 星澜</span>
            <a href="https://github.com/chnnic/jiwo-probe" target="_blank" rel="noreferrer">Jiwo Probe</a>
            <a href="https://github.com/Dokoyamo-Lisa/Meridian" target="_blank" rel="noreferrer">界面参考 Meridian</a>
          </div>
          <ProbeLicenseBar badges={data.license_badge} storageKey="jiwo-startide-license-anim" className="probe-license-bar st-license" toggleClassName="probe-license-toggle" />
        </div>
      </div>
      {route.server !== undefined && <Suspense fallback={null}>
        <MeridianDetail data={data} server={server} index={route.server}
          initialTarget={focus?.target.key || focus?.target.label} showLoss={!!focus}
          connectionChart={server && <ConnectionHistory server={server} serverIndex={route.server} />}
          initialSection={active && sections[active.kind]} onClose={() => { location.hash = PAGE_HREF[route.page] }} />
      </Suspense>}
    </div>
  </ProbeHistoryDaysContext.Provider>
}
