// 点阵柱图：每列一摞小方格，数值越大点亮越多。画在画布上，数据变了才重画一次，没有逐帧动画。
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { columnSource, resampleColumns, resampleFlags, slatLevels } from './pane-model'

/** 明暗切换后画布要按新配色重画；数值就是当前是否深色 */
export const PaneSchemeContext = createContext(false)

export type SlatTone = 'ink' | 'cpu' | 'ram' | 'up' | 'down' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f'

const CELL = 4
const GAP = 2

interface Grid { columns: number; rows: number; pitch: number; cell: number; left: number; top: number; ratio: number }

function measure(canvas: HTMLCanvasElement): Grid | null {
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 8 || rect.height < 8) return null
  const ratio = window.devicePixelRatio || 1
  const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  // 格子和间距都取整数个设备像素，否则方格边缘会被插值成灰边
  const cell = Math.max(1, Math.round(CELL * ratio)), pitch = cell + Math.max(1, Math.round(GAP * ratio))
  const columns = Math.floor((width + pitch - cell) / pitch), rows = Math.floor((height + pitch - cell) / pitch)
  if (columns < 1 || rows < 1) return null
  return { columns, rows, pitch, cell, left: width - (columns * pitch - (pitch - cell)), top: height - (rows * pitch - (pitch - cell)), ratio }
}

export function PaneSlats({ values, max, tone = 'ink', flags, height = 92, label, format, times, className, live = false }: {
  /** 旧到新；null 是缺样（那一列不点亮） */
  values: readonly (number | null)[]
  max: number
  tone?: SlatTone
  /** 与 values 等长：为真的列顶上加一格警示色（丢包、超时） */
  flags?: readonly boolean[]
  height?: number
  label: string
  /** 给了就在指针经过时显示该列的数值 */
  format?: (value: number) => string
  /** 与 values 等长的时间戳（秒），悬停时一并显示 */
  times?: readonly number[]
  className?: string
  /** 实时图（从打开页面起慢慢攒）：数据不够宽时靠右、左边留空；默认是历史图，拉伸铺满 */
  live?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const dark = useContext(PaneSchemeContext)
  const [size, setSize] = useState(0)
  const [hover, setHover] = useState<{ left: number; text: string } | null>(null)

  useEffect(() => {
    const element = canvas.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setSize((value) => value + 1))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    const grid = measure(element)
    context.clearRect(0, 0, element.width, element.height)
    if (!grid) return
    const style = getComputedStyle(element)
    const ground = style.getPropertyValue('--pn-slat-ground').trim() || 'rgba(128,128,128,.12)'
    const lit = style.getPropertyValue(`--pn-slat-${tone}`).trim() || style.getPropertyValue('--pn-slat-ink').trim() || '#888'
    const alert = style.getPropertyValue('--pn-danger').trim() || '#e5484d'
    const columns = resampleColumns(values, grid.columns, !live)
    const levels = slatLevels(columns, grid.rows, max)
    const marks = flags ? resampleFlags(flags, grid.columns, !live) : undefined
    // 先铺一遍底格，再画点亮的格：两种颜色各只设一次 fillStyle
    context.fillStyle = ground
    for (let column = 0; column < grid.columns; column++) {
      const level = Math.max(0, levels[column])
      const x = grid.left + column * grid.pitch
      for (let row = level; row < grid.rows; row++) context.fillRect(x, element.height - grid.cell - row * grid.pitch, grid.cell, grid.cell)
    }
    context.fillStyle = lit
    for (let column = 0; column < grid.columns; column++) {
      const x = grid.left + column * grid.pitch
      for (let row = 0; row < levels[column]; row++) context.fillRect(x, element.height - grid.cell - row * grid.pitch, grid.cell, grid.cell)
    }
    if (marks) {
      context.fillStyle = alert
      for (let column = 0; column < grid.columns; column++) {
        if (!marks[column]) continue
        const row = Math.min(grid.rows - 1, Math.max(0, levels[column]))
        context.fillRect(grid.left + column * grid.pitch, element.height - grid.cell - row * grid.pitch, grid.cell, grid.cell)
      }
    }
  }, [values, max, tone, flags, dark, size, live])

  const readout = format ? (event: React.PointerEvent<HTMLDivElement>) => {
    const element = canvas.current
    const grid = element && measure(element)
    if (!element || !grid || !values.length) return setHover(null)
    const rect = element.getBoundingClientRect()
    const column = Math.floor(((event.clientX - rect.left) * grid.ratio - grid.left) / grid.pitch)
    if (column < 0 || column >= grid.columns) return setHover(null)
    const index = columnSource(column, values.length, grid.columns, !live)
    const value = index >= 0 ? values[index] : undefined
    if (value === undefined) return setHover(null)
    const time = times?.[index]
    const clock = time ? new Date(time * 1000).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : ''
    const text = `${clock ? `${clock} · ` : ''}${value === null ? '无数据' : format(value)}${flags?.[index] ? ' · 有丢包' : ''}`
    setHover({ left: Math.max(0, Math.min(rect.width, event.clientX - rect.left)), text })
  } : undefined

  return <div className={`pn-slats${className ? ` ${className}` : ''}`} style={{ height }} onPointerMove={readout} onPointerLeave={readout && (() => setHover(null))}>
    <canvas ref={canvas} role="img" aria-label={label} />
    {hover && <span className="pn-slats-readout" style={{ left: hover.left }}>{hover.text}</span>}
  </div>
}
