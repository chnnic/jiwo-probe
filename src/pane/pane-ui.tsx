// Pane 主题几个文件共用的小部件和小工具
import { useEffect, useRef, useState } from 'react'
import type { ProbeServer } from '../types'
import { hasLeadingFlag, probeRegion, regionFlag } from '../server-format'
import { Twemoji } from '../Twemoji'

export function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 隐私模式下只在本页生效 */ }
}

export const openDetail = (index: number) => { location.hash = `#/server/${index}` }
export const pad = (value: number) => String(value).padStart(2, '0')
export const clock = (time: number) => { const date = new Date(time); return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` }

/** 「36.9 Mbps」拆成数值和单位，单位用小一号的字 */
export function Speed({ text }: { text: string }) {
  const [value, unit] = text.split(' ')
  return <>{value}<small>{unit}</small></>
}

/** 名称里没带旗帜时，按地区补一面 */
export function serverFlag(server: ProbeServer): string {
  return hasLeadingFlag(server.name || '') ? '' : regionFlag(probeRegion(server))
}

export function NodeName({ server, index }: { server: ProbeServer; index: number }) {
  const flag = serverFlag(server)
  return <span className="pn-node-name">{flag && <Twemoji className="pn-flag">{flag}</Twemoji>}<Twemoji>{server.name || `服务器 ${index + 1}`}</Twemoji></span>
}

/** 延迟数值的提示色：超时或丢包 ≥ 20% 为红，≥ 200ms 或有丢包为橙 */
export function latencyTone(ms: number | undefined, loss: number | undefined): 'bad' | 'warn' | undefined {
  if (ms === undefined || ms < 0) return 'bad'
  if ((loss ?? 0) >= 20) return 'bad'
  return ms >= 200 || (loss ?? 0) > 0 ? 'warn' : undefined
}

export interface ScrubReadout { /** 读数文字 */ text: string; /** 标线位置：相对元素左边的 CSS 像素 */ at: number }
const SCRUB_HOLD_MS = 3000
/** 触屏上读数气泡离手指的距离：指尖会盖住触点上方三十来像素，气泡要整个露在它上面 */
const SCRUB_FINGER_CLEARANCE = 44
interface ScrubHover extends ScrubReadout { ratio: number; /** 触屏才有：气泡底边、标线顶端离元素底边多高 */ lift?: number }

/**
 * 图表读数的指针处理，画布图表和状态条共用。
 * 鼠标：悬停即显示，移出收起。
 * 触屏：点一下，或按住横向滑动，显示手指所在那一列的数值；滑出图表两端就停在首尾一列；
 * 触屏上气泡抬到手指上方（跟着手指的高度走），用一条细线连回所在的那一格，不会被手指挡住。
 * 手指离开后读数留 3 秒，点别处立即收起。竖向滑动照常滚动页面（元素自己要设 touch-action: pan-y），
 * 所以横向位移明显大于竖向才开始读数，免得滚动起手时闪一下。
 */
export function useScrub(read: (x: number, width: number) => ScrubReadout | null) {
  const [hover, setHover] = useState<ScrubHover | null>(null)
  const reader = useRef(read)
  reader.current = read
  const touch = useRef<{ x: number; y: number; sliding: boolean } | null>(null)
  const host = useRef<HTMLElement | null>(null)
  const timer = useRef(0)
  const shown = hover !== null

  useEffect(() => () => window.clearTimeout(timer.current), [])
  // 读数留在屏幕上的那几秒里，点图表以外的地方就收起
  useEffect(() => {
    if (!shown) return
    const dismiss = (event: PointerEvent) => {
      if (host.current && event.target instanceof Node && host.current.contains(event.target)) return
      window.clearTimeout(timer.current)
      setHover(null)
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [shown])

  const show = (element: HTMLElement, event: React.PointerEvent<HTMLElement>) => {
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0) return setHover(null)
    const result = reader.current(Math.max(0, Math.min(rect.width - 0.01, event.clientX - rect.left)), rect.width)
    if (!result) return setHover(null)
    // 手指按住后可能往上下偏出元素：往上偏时气泡跟着再抬高，往下偏就按元素底边算
    const fingerAbove = rect.bottom - Math.max(rect.top - 80, Math.min(rect.bottom, event.clientY))
    const lift = event.pointerType === 'mouse' ? undefined : Math.round(Math.max(rect.height + 4, fingerAbove + SCRUB_FINGER_CLEARANCE))
    setHover({ ...result, ratio: Math.max(0, Math.min(1, result.at / rect.width)), lift })
  }
  const hide = () => { window.clearTimeout(timer.current); setHover(null) }

  const handlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      host.current = event.currentTarget
      if (event.pointerType === 'mouse') return
      window.clearTimeout(timer.current)
      touch.current = { x: event.clientX, y: event.clientY, sliding: false }
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      host.current = event.currentTarget
      if (event.pointerType === 'mouse') return show(event.currentTarget, event)
      const start = touch.current
      if (!start) return
      if (!start.sliding) {
        const dx = Math.abs(event.clientX - start.x), dy = Math.abs(event.clientY - start.y)
        if (dx < 4 || dx <= dy) return
        start.sliding = true
      }
      show(event.currentTarget, event)
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' || !touch.current) return
      touch.current = null
      show(event.currentTarget, event)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setHover(null), SCRUB_HOLD_MS)
    },
    // 浏览器把这次触摸接管成滚动了
    onPointerCancel: () => { touch.current = null; hide() },
    onPointerLeave: (event: React.PointerEvent<HTMLElement>) => { if (event.pointerType === 'mouse') hide() },
  }
  return { hover, handlers }
}

/** 读数气泡和标线：气泡按所在位置的比例平移，靠左时向右展开、靠右时向左展开，不伸出图表两端；触屏上气泡抬高，标线一直连到气泡底下 */
export function ScrubMark({ hover }: { hover: ScrubHover | null }) {
  if (!hover) return null
  const lifted = hover.lift !== undefined
  return <>
    <i className="pn-scrub-line" style={{ left: hover.at, ...(lifted && { top: 'auto', height: hover.lift }) }} />
    <span className="pn-slats-readout" style={{ left: hover.at, transform: `translateX(${-hover.ratio * 100}%)`, ...(lifted && { bottom: hover.lift }) }}>{hover.text}</span>
  </>
}
