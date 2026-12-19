// 子午线主题的地球：半调点阵的陆地（白天的一侧网点大而深，夜里的一侧小而淡）、海岸线、
// 从主力地区抬升出去的弧线、带脉冲的地区标记和标签。样子参考 Meridian（Rosélune）状态页的地球，代码是本站自己写的。
// 画布只在朝向、大小、明暗、数据变了的时候重画，没有逐帧动画；标记的脉冲是叠在画布上的 HTML 元素，交给合成线程。
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Maximize2, Minimize2, Minus, Plus } from 'lucide-react'
import { Twemoji } from '../Twemoji'
import { countryAnchor, loadGlobeBase } from './meridian-geo'
import { DOT_STEP, arcVectors, countryZone, dragView, initialView, labelWidth, pickHub, placeLabels, projectPoint, subsolarPoint, type GlobeBase, type GlobeView } from './meridian-model'

export interface GlobeRegion { key: string; label: string; flag: string; total: number; online: number; inSpeed: number; outSpeed: number }

const RAD = Math.PI / 180
const ZOOM_MIN = 1
const ZOOM_MAX = 2.6
/** 网点按受光程度分成几档，一档一次填充 */
const DOT_LEVELS = 5
/** 夜里一侧网点的不透明度（白天一侧是 1） */
const DOT_ALPHA_NIGHT = 0.42
const EMPTY = new Float32Array(0)
const NO_RINGS = new Uint32Array(1)

const timeIn = (zone: string | undefined, now: number) => {
  if (!zone) return ''
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now) } catch { return '' }
}

export default function MeridianGlobe({ regions, dark, formatSpeed, onPick }: {
  regions: GlobeRegion[]; dark: boolean; formatSpeed: (value: number) => string; onPick: (key: string) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [base, setBase] = useState<GlobeBase>()
  useEffect(() => {
    let alive = true
    // 底图取不到时球面、标记、弧线照画，只是没有陆地
    loadGlobeBase().then((value) => { if (alive) setBase(value) }, () => {})
    return () => { alive = false }
  }, [])
  const [size, setSize] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [minute, setMinute] = useState(() => Date.now())
  const markers = useMemo(() => regions.flatMap((region) => {
    const anchor = countryAnchor(region.key)
    return anchor ? [{ ...region, lon: anchor[0], lat: anchor[1], speed: region.inSpeed + region.outSpeed, zone: countryZone(region.key) }] : []
  }).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key)), [regions])
  // 朝向只在第一次有标记时定一次：之后数据再变也不动，访客转过的角度留着
  const [view, setView] = useState<GlobeView | undefined>(undefined)
  const initial = useRef<GlobeView | undefined>(undefined)
  if (!initial.current && markers.length) initial.current = initialView(markers.map((marker) => ({ lon: marker.lon, lat: marker.lat, weight: marker.total })))
  const current: GlobeView = view ?? initial.current ?? [115, 25]
  const hub = useMemo(() => pickHub(markers), [markers])
  const arcs = useMemo(() => hub ? markers.filter((marker) => marker !== hub).map((marker) => arcVectors(hub, marker)) : [], [markers, hub])

  useLayoutEffect(() => {
    const element = wrap.current
    if (!element) return
    const measure = () => setSize(Math.round(Math.min(element.clientWidth, element.clientHeight)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [full])

  // 标签上的当地时间、昼夜明暗：每半分钟对一次表
  useEffect(() => {
    const timer = window.setInterval(() => setMinute(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!full) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setFull(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [full])

  const radius = size * 0.43 * zoom
  const center = size / 2

  useEffect(() => {
    const element = canvas.current
    if (!element || !size) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    if (element.width !== Math.round(size * ratio)) { element.width = Math.round(size * ratio); element.height = Math.round(size * ratio) }
    const context = element.getContext('2d')
    if (!context) return
    const style = getComputedStyle(element)
    const color = (name: string) => style.getPropertyValue(name).trim() || '#888'
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, size, size)

    // 地球落在页面上的影子、球面
    const shadow = context.createRadialGradient(center, center + radius * 0.07, radius * 0.86, center, center + radius * 0.07, radius * 1.12)
    shadow.addColorStop(0, color('--md-globe-shadow'))
    shadow.addColorStop(1, 'transparent')
    context.fillStyle = shadow
    context.beginPath()
    context.arc(center, center + radius * 0.07, radius * 1.12, 0, Math.PI * 2)
    context.fill()
    const sphere = context.createRadialGradient(center - radius * 0.35, center - radius * 0.4, radius * 0.1, center, center, radius)
    sphere.addColorStop(0, color('--md-globe-hi'))
    sphere.addColorStop(1, color('--md-globe-lo'))
    context.fillStyle = sphere
    context.beginPath()
    context.arc(center, center, radius, 0, Math.PI * 2)
    context.fill()

    const sinLon = Math.sin(current[0] * RAD), cosLon = Math.cos(current[0] * RAD), sinLat = Math.sin(current[1] * RAD), cosLat = Math.cos(current[1] * RAD)
    const sun = subsolarPoint(new Date(minute))
    const sunX = Math.cos(sun[1] * RAD) * Math.cos(sun[0] * RAD), sunY = Math.cos(sun[1] * RAD) * Math.sin(sun[0] * RAD), sunZ = Math.sin(sun[1] * RAD)

    // 网点：按受光程度分档攒路径，每档填一次。白天的一侧网点大而深，夜里的一侧小而淡
    const levels = Array.from({ length: DOT_LEVELS }, () => new Path2D())
    const pitch = radius * DOT_STEP * RAD
    const dots = base?.dots ?? EMPTY, coast = base?.coast ?? EMPTY, rings = base?.rings ?? NO_RINGS
    for (let offset = 0; offset < dots.length; offset += 3) {
      const gx = dots[offset], gy = dots[offset + 1], gz = dots[offset + 2]
      const flat = gx * cosLon + gy * sinLon
      const depth = sinLat * gz + cosLat * flat
      if (depth <= 0.03) continue
      const x = center + radius * (gy * cosLon - gx * sinLon), y = center - radius * (cosLat * gz - sinLat * flat)
      const light = Math.max(0, Math.min(0.999, (gx * sunX + gy * sunY + gz * sunZ + 0.12) / 0.5))
      const level = Math.floor(light * DOT_LEVELS)
      // 越靠边缘网点越扁，这里用缩小代替
      const r = pitch * (0.24 + 0.035 * level) * (0.55 + 0.45 * depth)
      levels[level].moveTo(x + r, y)
      levels[level].arc(x, y, r, 0, Math.PI * 2)
    }
    context.fillStyle = color('--md-globe-dot')
    levels.forEach((path, level) => {
      context.globalAlpha = DOT_ALPHA_NIGHT + (1 - DOT_ALPHA_NIGHT) * level / (DOT_LEVELS - 1)
      context.fill(path)
    })
    context.globalAlpha = 1

    // 海岸线：转到背面的点处断开
    context.beginPath()
    for (let ring = 0; ring < rings.length - 1; ring++) {
      let open = false
      for (let point = rings[ring]; point < rings[ring + 1]; point++) {
        const gx = coast[point * 3], gy = coast[point * 3 + 1], gz = coast[point * 3 + 2]
        const flat = gx * cosLon + gy * sinLon
        if (sinLat * gz + cosLat * flat <= 0) { open = false; continue }
        const x = center + radius * (gy * cosLon - gx * sinLon), y = center - radius * (cosLat * gz - sinLat * flat)
        if (open) context.lineTo(x, y)
        else { context.moveTo(x, y); open = true }
      }
    }
    context.strokeStyle = color('--md-globe-coast')
    context.lineWidth = 0.9
    context.lineJoin = 'round'
    context.stroke()

    // 球面的轮廓
    context.beginPath()
    context.arc(center, center, radius, 0, Math.PI * 2)
    context.strokeStyle = color('--md-globe-rim')
    context.lineWidth = 1
    context.stroke()

    // 弧线：从主力地区连到其余各地区，中段抬离地表；绕到背面又没伸出轮廓的那段被地球挡住，不画
    if (arcs.length) {
      context.beginPath()
      for (const arc of arcs) {
        let open = false
        for (let offset = 0; offset < arc.length; offset += 3) {
          const gx = arc[offset], gy = arc[offset + 1], gz = arc[offset + 2]
          const flat = gx * cosLon + gy * sinLon
          const px = gy * cosLon - gx * sinLon, py = cosLat * gz - sinLat * flat
          if (sinLat * gz + cosLat * flat <= 0 && px * px + py * py <= 1) { open = false; continue }
          if (open) context.lineTo(center + radius * px, center - radius * py)
          else { context.moveTo(center + radius * px, center - radius * py); open = true }
        }
      }
      context.strokeStyle = color('--md-globe-arc')
      context.lineWidth = 1.2
      context.lineCap = 'round'
      context.stroke()
    }
  }, [base, size, radius, center, current[0], current[1], dark, minute, arcs])

  // 标记在画面上的位置，以及哪些标记放得下标签
  const pins = useMemo(() => {
    if (!size) return []
    const visible = markers.map((marker) => {
      const point = projectPoint(marker.lon, marker.lat, current)
      const time = timeIn(marker.zone, minute)
      return { marker, time, front: point.z > 0.05, x: center + point.x * radius, y: center - point.y * radius }
    }).filter((pin) => pin.front && pin.x > -20 && pin.x < size + 20 && pin.y > -20 && pin.y < size + 20)
    const boxes = placeLabels(visible.map((pin) => ({ x: pin.x, y: pin.y, width: labelWidth(`${pin.marker.label} ${pin.marker.total}`, pin.time ? 64 : 24) })), { width: size, height: size })
    return visible.map((pin, slot) => ({ ...pin, box: boxes[slot] }))
  }, [markers, current[0], current[1], size, radius, center, minute])

  // 拖动旋转：一帧最多更新一次朝向
  const drag = useRef<{ id: number; x: number; y: number; view: GlobeView; moved: boolean } | null>(null)
  const frame = useRef(0)
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view: current, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dx = event.clientX - state.x, dy = event.clientY - state.y
    if (!state.moved && Math.hypot(dx, dy) < 3) return
    state.moved = true
    const next = dragView(state.view, dx, dy, radius)
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => setView(next))
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => { if (drag.current?.id === event.pointerId) drag.current = null }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  // 按住 Ctrl / ⌘ 滚轮缩放：不加修饰键的滚轮留给页面滚动
  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom((value) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value * (event.deltaY < 0 ? 1.12 : 1 / 1.12))))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const peak = Math.max(1, ...markers.map((marker) => marker.speed))
  return <div className={`md-globe ${full ? 'is-full' : ''}`}>
    <div ref={wrap} className="md-globe-stage" tabIndex={0} role="application" aria-label="服务器所在地区的地球，可拖动旋转，方向键也可以转动"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onKeyDown={(event) => {
        const step = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[event.key]
        if (!step) return
        event.preventDefault()
        setView(dragView(current, step[0], step[1], radius))
      }}>
      <canvas ref={canvas} className="md-globe-canvas" style={{ width: size, height: size }} aria-hidden="true" />
      <div className="md-globe-pins" style={{ width: size, height: size }}>
        {pins.map(({ marker, time, x, y, box }) => {
          const level = marker.online > 0 ? Math.sqrt(marker.speed / peak) : 0
          const title = `${marker.label} · ${marker.online}/${marker.total} 台在线 · ↑ ${formatSpeed(marker.outSpeed)} ↓ ${formatSpeed(marker.inSpeed)}`
          return <div key={marker.key} className={`md-pin ${marker.online ? '' : 'is-off'} ${marker === hub ? 'is-hub' : ''}`} style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }}>
            <button type="button" className="md-pin-dot" title={title} aria-label={title} onClick={() => onPick(marker.key)}
              style={{ '--md-pin-glow': `${(10 + 16 * level).toFixed(1)}px`, '--md-pin-beat': `${(3.4 - 1.9 * level).toFixed(2)}s` } as CSSProperties}>
              {marker.online > 0 && <i className="md-pin-pulse" aria-hidden="true" />}
            </button>
            {box && <button type="button" className={`md-pin-label is-${box.side}`} title={title} onClick={() => onPick(marker.key)}>
              <span className="md-pin-flag"><Twemoji>{marker.flag}</Twemoji></span><b>{marker.label}</b><span className="md-pin-count">{marker.total}</span>{time && <time>{time}</time>}
            </button>}
          </div>
        })}
      </div>
    </div>
    <div className="md-globe-tools">
      <button type="button" title="放大" aria-label="放大" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((value) => Math.min(ZOOM_MAX, value * 1.25))}><Plus size={13} /></button>
      <button type="button" title="缩小" aria-label="缩小" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((value) => Math.max(ZOOM_MIN, value / 1.25))}><Minus size={13} /></button>
      <button type="button" title={full ? '退出全屏' : '全屏查看'} aria-label={full ? '退出全屏' : '全屏查看'} onClick={() => setFull((value) => !value)}>{full ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
    </div>
  </div>
}
