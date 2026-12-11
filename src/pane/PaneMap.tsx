// 点阵世界地图：陆地是一格格小方点，有服务器的国家是一块按状态配色的大方点，夜半球的点更暗。
// 整张图是一块静态画布：数据、尺寸、明暗变了才重画，晨昏线每 5 分钟挪一次。
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { isNight, subsolarPoint, type PaneMapMarker, type PaneStatus } from './pane-model'
import { buildMapBase } from './pane-geo'
import { PaneSchemeContext } from './PaneSlats'
import { regionGroupLabel } from '../globe-regions'
import { Twemoji } from '../Twemoji'

const TERMINATOR_REFRESH_MS = 5 * 60_000
const STATUS_ORDER: PaneStatus[] = ['online', 'high', 'offline']
const STATUS_LABEL: Record<PaneStatus, string> = { online: '在线', high: '高载', offline: '离线' }

interface Layout { pitch: number; dot: number; left: number; top: number; ratio: number }

/** 按画布的显示尺寸定点距：取整数个设备像素，整张图居中；太小画不下时返回 null */
function fit(element: HTMLCanvasElement, columns: number, rows: number): Layout | null {
  const rect = element.getBoundingClientRect()
  const ratio = window.devicePixelRatio || 1
  const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio)
  if (width < columns || height < rows) return null
  if (element.width !== width) element.width = width
  if (element.height !== height) element.height = height
  const pitch = Math.max(2, Math.floor(Math.min(width / columns, height / rows)))
  const dot = Math.max(1, pitch - Math.max(1, Math.round(pitch * 0.3)))
  return { pitch, dot, left: Math.floor((width - columns * pitch) / 2), top: Math.floor((height - rows * pitch) / 2), ratio }
}

export default function PaneMap({ markers, onOpen }: { markers: PaneMapMarker[]; onOpen: (index: number) => void }) {
  const base = useMemo(buildMapBase, [])
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const layout = useRef<Layout | null>(null)
  const dark = useContext(PaneSchemeContext)
  const [size, setSize] = useState(0)
  const [tick, setTick] = useState(0)
  const [active, setActive] = useState<{ code: string; pinned: boolean } | null>(null)
  const placed = useMemo(() => markers.flatMap((marker) => {
    const cell = base.locate(marker.code)
    return cell ? [{ marker, column: cell[0], row: cell[1] }] : []
  }), [markers, base])

  useEffect(() => {
    const element = canvas.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setSize((value) => value + 1))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), TERMINATOR_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [])

  // 陆地和标记分两张画布：数据每 3 秒来一次只重画标记那一张，8000 多个陆地点只在尺寸、明暗、晨昏线变了才重画
  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    const grid = element && fit(element, base.columns, base.rows)
    if (!element || !context || !grid) return
    layout.current = grid
    const { pitch, dot, left, top } = grid
    const style = getComputedStyle(element)
    const sun = subsolarPoint(Date.now())
    context.clearRect(0, 0, element.width, element.height)
    context.fillStyle = style.getPropertyValue('--pn-map-dot').trim() || '#888'
    for (let row = 0; row < base.rows; row++) {
      for (let column = 0; column < base.columns; column++) {
        const cell = row * base.columns + column
        const coverage = base.coverage[cell]
        if (coverage < 0.3) continue
        const night = isNight(base.longitude[cell], base.latitude[cell], sun)
        context.globalAlpha = (0.45 + 0.55 * coverage) * (night ? 0.5 : 1)
        context.fillRect(left + column * pitch, top + row * pitch, dot, dot)
      }
    }
    context.globalAlpha = 1
  }, [base, dark, size, tick])

  useEffect(() => {
    const element = overlay.current
    const context = element?.getContext('2d')
    const grid = element && fit(element, base.columns, base.rows)
    if (!element || !context || !grid) return
    const { pitch, dot, left, top } = grid
    const style = getComputedStyle(element)
    const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
    context.clearRect(0, 0, element.width, element.height)
    const tones: Record<PaneStatus, string> = { online: color('--pn-success', '#3fb37f'), high: color('--pn-warn', '#e0a04a'), offline: color('--pn-danger', '#e5484d') }
    const ground = color('--pn-map-ground', '#111')
    for (const item of placed) {
      // 标记占 2×2 格，对齐到点阵；外面留一圈底色把它和陆地点分开
      const x = left + Math.round(item.column - 1) * pitch, y = top + Math.round(item.row - 1) * pitch
      const block = pitch + dot
      context.fillStyle = ground
      context.fillRect(x - (pitch - dot), y - (pitch - dot), block + 2 * (pitch - dot), block + 2 * (pitch - dot))
      // 按台数比例横向分色：在线 / 高载 / 离线
      let offset = 0
      for (const status of STATUS_ORDER) {
        const count = item.marker.counts[status]
        if (!count) continue
        const end = Math.round((offset + count) / item.marker.total * block), start = Math.round(offset / item.marker.total * block)
        context.fillStyle = tones[status]
        context.fillRect(x + start, y, Math.max(1, end - start), block)
        offset += count
      }
    }
  }, [base, placed, dark, size])

  const hit = (event: { clientX: number; clientY: number }) => {
    const element = overlay.current, grid = layout.current
    if (!element || !grid) return undefined
    const rect = element.getBoundingClientRect()
    const column = ((event.clientX - rect.left) * grid.ratio - grid.left) / grid.pitch, row = ((event.clientY - rect.top) * grid.ratio - grid.top) / grid.pitch
    let best: { code: string; distance: number } | undefined
    for (const item of placed) {
      const distance = Math.hypot(item.column - column, item.row - row)
      if (distance <= 2.6 && (!best || distance < best.distance)) best = { code: item.marker.code, distance }
    }
    return best?.code
  }
  const current = active && placed.find((item) => item.marker.code === active.code)
  const grid = layout.current
  // 浮层贴着标记摆：左半边的标记往右展开，右半边的往左
  const anchor = current && grid ? {
    left: (grid.left + current.column * grid.pitch) / grid.ratio, top: (grid.top + current.row * grid.pitch) / grid.ratio, flip: current.column > base.columns * 0.6,
  } : null

  return <div className="pn-map" style={{ aspectRatio: `${base.columns} / ${base.rows}` }} onPointerLeave={() => setActive((value) => value?.pinned ? value : null)}>
    <canvas ref={canvas} aria-hidden="true" />
    <canvas ref={overlay} role="img" aria-label="全球节点分布点阵图"
      onPointerMove={(event) => {
        if (event.pointerType !== 'mouse' || active?.pinned) return
        const code = hit(event)
        setActive((value) => code ? (value?.code === code ? value : { code, pinned: false }) : null)
      }}
      onClick={(event) => {
        const code = hit(event)
        setActive(code ? { code, pinned: true } : null)
      }} />
    {/* 键盘和读屏用户走这一排按钮；画布本身只接指针 */}
    <ul className="pn-sr-only">{placed.map((item) => <li key={item.marker.code}><button type="button" onClick={() => setActive({ code: item.marker.code, pinned: true })}>{regionGroupLabel(item.marker.code)}，{item.marker.total} 台</button></li>)}</ul>
    {current && anchor && <div className="pn-pop pn-map-tip" role="dialog" aria-label={`${regionGroupLabel(current.marker.code)} 的服务器`}
      style={{ left: anchor.flip ? undefined : anchor.left + 14, right: anchor.flip ? `calc(100% - ${anchor.left - 14}px)` : undefined, top: anchor.top }}
      data-flip={anchor.flip || undefined}>
      <p className="pn-map-tip-title"><Twemoji>{regionGroupLabel(current.marker.code)}</Twemoji><span>{current.marker.total} 台</span></p>
      <p className="pn-map-tip-counts">{STATUS_ORDER.filter((status) => current.marker.counts[status] > 0).map((status) => <span key={status}><i className="pn-dot" data-tone={status} />{STATUS_LABEL[status]} {current.marker.counts[status]}</span>)}</p>
      <ul>{current.marker.servers.map((server) => <li key={server.index}><button type="button" onClick={() => onOpen(server.index)}><i className="pn-dot" data-tone={server.status} /><span>{server.name}</span></button></li>)}</ul>
    </div>}
  </div>
}
