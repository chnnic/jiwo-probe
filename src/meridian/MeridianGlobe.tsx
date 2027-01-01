// 子午线主题的地球：半调点阵的陆地（白天的一侧网点大而深，夜里的一侧小而淡）、海岸线、
// 从主力地区抬升出去的弧线、带脉冲的地区标记和标签。样子参考 Meridian（Rosélune）状态页的地球，代码是本站自己写的。
// 地球会慢慢自转：在屏幕里时每个刷新帧重画一次画布、挪一次标记（都不经过 React）；拖动、悬停在标记上时停，
// 不在屏幕里、页面在后台、访客按了暂停或系统开了「减少动态效果」时不转，这时只在朝向、大小、明暗、数据变了才重画。
// 标记的脉冲是叠在画布上的 HTML 元素，交给合成线程。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Maximize2, Minimize2, Minus, Pause, Play, Plus } from 'lucide-react'
import { Twemoji } from '../Twemoji'
import { cosmosMap } from '../cosmos/cosmos-map'
import { loadGlobeBase } from './meridian-geo'
import { DOT_STEP, arcVectors, dragView, glideView, releaseDrag, sampleDrag, type DragVelocity, initialView, labelWidth, pickHub, placeLabels, projectPoint, subsolarPoint, type GlobeBase, type GlobeView } from './meridian-model'
import { readPref, writePref } from './meridian-ui'

/** zone：标签上当地时间用的时区（跨多个时区的国家由调用方按服务器所在的州 / 省定），没有就不标时间 */
export interface GlobeRegion { key: string; label: string; flag: string; total: number; online: number; inSpeed: number; outSpeed: number; zone?: string; alert?: 'warn' | 'bad' }

const RAD = Math.PI / 180
const ZOOM_MIN = 1
const ZOOM_MAX = 2.6
/** 网点按受光程度分成几档，一档一次填充 */
const DOT_LEVELS = 5
/** 夜里一侧网点的不透明度（白天一侧是 1） */
const DOT_ALPHA_NIGHT = 0.42
/** 自转的速度（度 / 秒）：90 秒转一圈，和地球真实的方向一样，地表从左往右走 */
const SPIN_SPEED = 4
/** 松手后隔多久接着转（毫秒） */
const SPIN_RESUME_MS = 1800
const SPIN_KEY = 'jiwo-meridian-spin'
const EMPTY = new Float32Array(0)
const NO_RINGS = new Uint32Array(1)

const timeIn = (zone: string | undefined, now: number) => {
  if (!zone) return ''
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now) } catch { return '' }
}
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function MeridianGlobe({ regions, dark, formatSpeed, onPick, spinKey = SPIN_KEY, highlight, compact }: {
  spinKey?: string; highlight?: string; compact?: boolean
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
  const [labelMargin, setLabelMargin] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [minute, setMinute] = useState(() => Date.now())
  // 访客没选过时：系统开了「减少动态效果」就不转
  const [spin, setSpin] = useState(() => readPref(spinKey, reducedMotion() ? 'off' : 'on') !== 'off')
  const [onScreen, setOnScreen] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  const markers = useMemo(() => regions.flatMap((region) => {
    const anchor = cosmosMap.anchor(region.key)
    return anchor ? [{ ...region, lon: anchor[0], lat: anchor[1], speed: region.inSpeed + region.outSpeed }] : []
  }).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key)), [regions])
  const hub = useMemo(() => pickHub(markers), [markers])
  const arcs = useMemo(() => hub ? markers.filter((marker) => marker !== hub).map((marker) => arcVectors(hub, marker)) : [], [markers, hub])
  // 朝向不放进 React 的状态：自转时每帧都在变。第一次有标记时对着各地区的重心，之后数据再变也不动
  const view = useRef<GlobeView>([115, 25])
  const aimed = useRef(false)
  if (!aimed.current && markers.length) {
    aimed.current = true
    view.current = initialView(markers.map((marker) => ({ lon: marker.lon, lat: marker.lat, weight: marker.total })))
  }

  useLayoutEffect(() => {
    const element = wrap.current
    if (!element) return
    const container = compact && !full ? element.parentElement : null
    const measure = () => {
      const width = Math.min(element.clientWidth, element.clientHeight)
      setSize(width)
      // 窄屏标签可利用画布两侧的空白，不占用上下行读数的位置。
      const reserve = container ? parseFloat(getComputedStyle(container).getPropertyValue('--md-pin-reserve')) || 108 : 0
      setLabelMargin(container ? Math.max(0, Math.min(100, (container.clientWidth - width) / 2 - reserve)) : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (container) observer.observe(container)
    return () => observer.disconnect()
  }, [compact, full])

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

  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const observer = new IntersectionObserver((entries) => setOnScreen(entries[entries.length - 1].isIntersecting))
    observer.observe(element)
    const onVisibility = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', onVisibility) }
  }, [])

  const radius = size * 0.43 * zoom
  const center = size / 2
  const smallLabels = compact && !full && size < 380
  const pins = useMemo(() => markers.map((marker) => {
    const time = timeIn(marker.zone, minute)
    const width = smallLabels ? labelWidth(marker.label, 9 + String(marker.total).length * 7)
      : labelWidth(`${marker.label} ${marker.total}`, time ? 64 : 24)
    return { marker, time, width }
  }), [markers, minute, smallLabels])
  const pinElements = useRef(new Map<string, HTMLDivElement>())
  /** 各标记的标签上一帧放在哪一侧：能留在原来那一侧就不换，自转时标签不来回跳 */
  const sides = useRef(new Map<string, 'left' | 'right'>())
  const colors = useRef<Record<string, string> | undefined>(undefined)

  // 网点受光只随时间变化，旋转时复用分档结果。
  const lighting = useMemo(() => {
    const dots = base?.dots ?? EMPTY
    const result = new Uint8Array(dots.length / 3)
    const sun = subsolarPoint(new Date(minute))
    const sunX = Math.cos(sun[1] * RAD) * Math.cos(sun[0] * RAD), sunY = Math.cos(sun[1] * RAD) * Math.sin(sun[0] * RAD), sunZ = Math.sin(sun[1] * RAD)

    for (let offset = 0; offset < dots.length; offset += 3) {
      const gx = dots[offset], gy = dots[offset + 1], gz = dots[offset + 2]
      const light = Math.max(0, Math.min(0.999, (gx * sunX + gy * sunY + gz * sunZ + 0.12) / 0.5))
      result[offset / 3] = Math.floor(light * DOT_LEVELS)
    }
    return result
  }, [base, minute])

  // 画一帧：画布和标记的位置都照当前朝向来。每次渲染换成读最新数据的版本，自转的循环经 paint.current 调用
  const paint = useRef(() => {})
  paint.current = () => {
    const element = canvas.current
    if (!element || !size) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    // 画布初始为 300 × 150。恰好需要 300 像素时，高度也得同步。
    const pixels = Math.round(size * ratio)
    if (element.width !== pixels || element.height !== pixels) { element.width = pixels; element.height = pixels }
    const context = element.getContext('2d')
    if (!context) return
    if (!colors.current) {
      // 读计算样式会强制整页算一遍样式，只在明暗变了时读一次
      const style = getComputedStyle(element)
      colors.current = Object.fromEntries(['shadow', 'hi', 'lo', 'dot', 'coast', 'rim', 'arc'].map((name) => [name, style.getPropertyValue(`--md-globe-${name}`).trim() || '#888']))
    }
    const color = colors.current
    const [viewLon, viewLat] = view.current
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, size, size)

    // 地球落在页面上的影子、球面
    const shadow = context.createRadialGradient(center, center + radius * 0.07, radius * 0.86, center, center + radius * 0.07, radius * 1.12)
    shadow.addColorStop(0, color.shadow)
    shadow.addColorStop(1, 'transparent')
    context.fillStyle = shadow
    context.beginPath()
    context.arc(center, center + radius * 0.07, radius * 1.12, 0, Math.PI * 2)
    context.fill()
    const sphere = context.createRadialGradient(center - radius * 0.35, center - radius * 0.4, radius * 0.1, center, center, radius)
    sphere.addColorStop(0, color.hi)
    sphere.addColorStop(1, color.lo)
    context.fillStyle = sphere
    context.beginPath()
    context.arc(center, center, radius, 0, Math.PI * 2)
    context.fill()

    const sinLon = Math.sin(viewLon * RAD), cosLon = Math.cos(viewLon * RAD), sinLat = Math.sin(viewLat * RAD), cosLat = Math.cos(viewLat * RAD)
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
      const level = lighting[offset / 3]
      // 越靠边缘网点越扁，这里用缩小代替
      const r = pitch * (0.24 + 0.035 * level) * (0.55 + 0.45 * depth)
      levels[level].moveTo(x + r, y)
      levels[level].arc(x, y, r, 0, Math.PI * 2)
    }
    context.fillStyle = color.dot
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
    context.strokeStyle = color.coast
    context.lineWidth = 0.9
    context.lineJoin = 'round'
    context.stroke()

    // 球面的轮廓
    context.beginPath()
    context.arc(center, center, radius, 0, Math.PI * 2)
    context.strokeStyle = color.rim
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
      context.strokeStyle = color.arc
      context.lineWidth = 1.2
      context.lineCap = 'round'
      context.stroke()
    }

    // 标记：转到背面或画面外的藏起来，其余的挪到位、排标签。位置对齐到设备像素，标签上的字不发虚
    const shown: { key: string; element: HTMLDivElement; x: number; y: number; width: number }[] = []
    // 小地球的标签能排到画布两侧，但放大时圆点仍要贴在地图内。
    const edge = compact && !full ? 6 : -20
    for (const pin of pins) {
      const pinElement = pinElements.current.get(pin.marker.key)
      if (!pinElement) continue
      const point = projectPoint(pin.marker.lon, pin.marker.lat, view.current)
      const x = center + point.x * radius, y = center - point.y * radius
      if (point.z > 0.05 && x > edge && x < size - edge && y > edge && y < size - edge) {
        const item = { key: pin.marker.key, element: pinElement, x, y, width: pin.width }
        // 榜单悬停的地区优先拿到标签，密集处也能找到对应的国旗。
        if (item.key === highlight) shown.unshift(item)
        else shown.push(item)
      } else {
        if (pinElement.style.display !== 'none') pinElement.style.display = 'none'
        sides.current.delete(pin.marker.key)
      }
    }
    const boxes = placeLabels(shown.map((item) => ({
      x: item.x + labelMargin, y: item.y, width: item.width, prefer: sides.current.get(item.key),
    })), { width: size + labelMargin * 2, height: size, pinRadius: compact ? (full ? 9 : 7) : 0 }, smallLabels ? 20 : 24)
    shown.forEach((item, slot) => {
      const side = boxes[slot]?.side
      if (side) sides.current.set(item.key, side)
      else sides.current.delete(item.key)
      const label = side ?? 'none'
      if (item.element.dataset.label !== label) item.element.dataset.label = label
      if (item.element.style.display) item.element.style.display = ''
      item.element.style.transform = `translate(${Math.round(item.x * ratio) / ratio}px, ${Math.round(item.y * ratio) / ratio}px)`
    })
  }

  const drag = useRef<{
    id: number; x: number; y: number; view: GlobeView; moved: boolean
    dx: number; dy: number; time: number; velocity: DragVelocity
  } | null>(null)
  const glide = useRef<DragVelocity | null>(null)
  const holdUntil = useRef(0)
  const overPin = useRef(false)
  const visible = onScreen && pageVisible && size > 0
  const spinning = spin && visible
  // 拖动、惯性、自转和数据刷新共用一个绘制队列。
  const dirty = useRef(false)
  const requestFrame = useRef(() => {})
  const invalidate = useCallback(() => {
    dirty.current = true
    requestFrame.current()
  }, [])

  useEffect(() => {
    if (!visible) {
      glide.current = null
      return
    }
    let frame = 0, last = performance.now()
    const schedule = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    const tick = (now: number) => {
      frame = 0
      const elapsed = Math.max(0, Math.min(64, now - last))
      last = now
      if (glide.current) {
        const next = glideView(view.current, glide.current, elapsed, radius)
        view.current = next.view
        glide.current = next.velocity
        dirty.current = true
      } else if (spin && !drag.current && !overPin.current && now >= holdUntil.current) {
        let lon = view.current[0] - SPIN_SPEED * elapsed / 1000
        if (lon < -180) lon += 360
        view.current = [lon, view.current[1]]
        dirty.current = true
      }
      if (dirty.current) {
        dirty.current = false
        paint.current()
      }
      if (glide.current || spin) frame = requestAnimationFrame(tick)
    }
    requestFrame.current = schedule
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      requestFrame.current = () => {}
    }
  }, [visible, spin, radius])

  // 配色随明暗变；每分钟也重读一次，万一第一次读在样式生效之前，不会一直用错的颜色
  useEffect(() => { colors.current = undefined }, [dark, minute])
  useEffect(invalidate, [base, size, labelMargin, zoom, dark, minute, pins, arcs, highlight, invalidate])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current || event.button !== 0) return
    // 按下就停住惯性，按在地区标记上也一样（方便点它）
    glide.current = null
    if ((event.target as HTMLElement).closest('button')) return
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, view: view.current, moved: false,
      dx: 0, dy: 0, time: event.timeStamp, velocity: { vx: 0, vy: 0 },
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dx = event.clientX - state.x, dy = event.clientY - state.y
    if (!state.moved && Math.hypot(dx, dy) < 3) return
    state.moved = true
    state.velocity = sampleDrag(state.velocity, dx - state.dx, dy - state.dy, event.timeStamp - state.time)
    state.dx = dx
    state.dy = dy
    state.time = event.timeStamp
    view.current = dragView(state.view, dx, dy, radius)
    invalidate()
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    drag.current = null
    if (!state.moved) return
    holdUntil.current = performance.now() + SPIN_RESUME_MS
    if (event.type === 'pointerup' && visible && !reducedMotion()) {
      glide.current = releaseDrag(state.velocity, event.timeStamp - state.time, radius)
      if (glide.current) requestFrame.current()
    }
  }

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

  const toggleSpin = () => setSpin((value) => {
    writePref(spinKey, value ? 'off' : 'on')
    return !value
  })
  const peak = Math.max(1, ...markers.map((marker) => marker.speed))
  return <div className={`md-globe ${full ? 'is-full' : ''} ${spinning ? 'is-spinning' : ''}`}>
    <div ref={wrap} data-compact={smallLabels || undefined} className="md-globe-stage" tabIndex={0} role="application" aria-label="服务器所在地区的地球，可拖动旋转，方向键也可以转动"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onLostPointerCapture={onPointerUp}
      onPointerOver={(event) => { overPin.current = event.pointerType === 'mouse' && !!(event.target as HTMLElement).closest('.md-pin') }}
      onPointerLeave={() => { overPin.current = false }}
      onKeyDown={(event) => {
        const step = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[event.key]
        if (!step) return
        event.preventDefault()
        holdUntil.current = performance.now() + SPIN_RESUME_MS
        glide.current = null
        view.current = dragView(view.current, step[0], step[1], radius)
        invalidate()
      }}>
      <canvas ref={canvas} className="md-globe-canvas" style={{ width: size, height: size }} aria-hidden="true" />
      <div className="md-globe-pins" style={{ width: size, height: size }}>
        {pins.map(({ marker, time }) => {
          const level = marker.online > 0 ? Math.sqrt(marker.speed / peak) : 0
          const title = `${marker.label} · ${marker.online}/${marker.total} 台在线 · ↑ ${formatSpeed(marker.outSpeed)} ↓ ${formatSpeed(marker.inSpeed)}${time ? ` · 当地 ${time}（${marker.zone!.split('/').pop()!.replace(/_/g, ' ')} 时区）` : ''}`
          // 位置、显示与否、标签在哪一侧由 paint 直接写到元素上（style、data-label），这里不传这些属性，React 重新渲染时不会盖掉
          return <div key={marker.key} data-alert={marker.alert} data-highlight={highlight === marker.key || undefined} className={`md-pin ${marker.online ? '' : 'is-off'} ${marker === hub ? 'is-hub' : ''}`}
            ref={(element) => { if (element) pinElements.current.set(marker.key, element); else pinElements.current.delete(marker.key) }}>
            <button type="button" className="md-pin-dot" title={title} aria-label={title} onClick={() => onPick(marker.key)}
              style={{ '--md-pin-glow': `${(10 + 16 * level).toFixed(1)}px`, '--md-pin-beat': `${(3.4 - 1.9 * level).toFixed(2)}s` } as CSSProperties}>
              {marker.online > 0 && <i className="md-pin-pulse" aria-hidden="true" />}
            </button>
            <button type="button" className="md-pin-label" title={title} onClick={() => onPick(marker.key)}>
              <span className="md-pin-flag"><Twemoji>{marker.flag}</Twemoji></span><b>{marker.label}</b><span className="md-pin-count">{marker.total}</span>{!smallLabels && time && <time>{time}</time>}
            </button>
          </div>
        })}
      </div>
    </div>
    <div className="md-globe-tools">
      <button type="button" title={spin ? '暂停自转' : '继续自转'} aria-label={spin ? '暂停自转' : '继续自转'} aria-pressed={!spin} onClick={toggleSpin}>{spin ? <Pause size={12} /> : <Play size={12} />}</button>
      <button type="button" title="放大" aria-label="放大" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((value) => Math.min(ZOOM_MAX, value * 1.25))}><Plus size={13} /></button>
      <button type="button" title="缩小" aria-label="缩小" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((value) => Math.max(ZOOM_MIN, value / 1.25))}><Minus size={13} /></button>
      <button type="button" title={full ? '退出全屏' : '全屏查看'} aria-label={full ? '退出全屏' : '全屏查看'} onClick={() => setFull((value) => !value)}>{full ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
    </div>
  </div>
}
