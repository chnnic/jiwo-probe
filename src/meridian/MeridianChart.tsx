// 子午线主题的折线图：细线加一层淡淡的面积，纵轴两条刻度线，悬停看读数。
// 用 SVG 画，宽度随容器拉伸（线宽不跟着拉）；数据变了才重画，没有动画。
import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { niceCeil } from './meridian-model'

export interface ChartSeries { label: string; color: string; data: (number | null)[]; area?: boolean }

const VIEW_WIDTH = 1000

const clock = (ms: number, withDate: boolean) => {
  const date = new Date(ms)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return withDate ? `${date.getMonth() + 1}/${date.getDate()} ${time}` : time
}

export function MeridianChart({ series, times, format, height = 150, ceil = niceCeil, max, step = false, dayAxis = false, empty = '暂无数据' }: {
  series: ChartSeries[]
  /** 各点的毫秒时间戳，和 data 等长 */
  times: number[]
  format: (value: number) => string
  height?: number
  /** 纵轴上限怎么取整；字节类的传 niceByteCeil */
  ceil?: (value: number) => number
  /** 固定的纵轴上限（百分比传 100） */
  max?: number
  /** 阶梯线：实时吞吐这种「这段时间一直是这个值」的数据 */
  step?: boolean
  /** 横轴只写日期（每日流量） */
  dayAxis?: boolean
  empty?: string
}) {
  const uid = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const count = times.length
  const peak = useMemo(() => Math.max(0, ...series.flatMap((item) => item.data.filter((value): value is number => typeof value === 'number' && Number.isFinite(value)))), [series])
  const top = max ?? ceil(peak > 0 ? peak : 1)
  const span = count > 1 ? times[count - 1] - times[0] : 0
  const xOf = (slot: number) => count > 1 ? (span > 0 ? (times[slot] - times[0]) / span : slot / (count - 1)) * VIEW_WIDTH : VIEW_WIDTH / 2
  const yOf = (value: number) => height - 1 - Math.max(0, Math.min(1, value / top)) * (height - 8)
  const paths = useMemo(() => series.map((item) => {
    let line = '', area = '', open = false, startX = 0, lastX = 0, lastY = 0
    const close = () => { if (open && item.area) area += `L${lastX.toFixed(1)} ${height}L${startX.toFixed(1)} ${height}Z`; open = false }
    item.data.forEach((value, slot) => {
      if (typeof value !== 'number' || !Number.isFinite(value) || slot >= count) { close(); return }
      const x = xOf(slot), y = yOf(value)
      if (!open) { line += `M${x.toFixed(1)} ${y.toFixed(1)}`; area += `M${x.toFixed(1)} ${y.toFixed(1)}`; startX = x; open = true }
      else {
        const segment = step ? `L${x.toFixed(1)} ${lastY.toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}` : `L${x.toFixed(1)} ${y.toFixed(1)}`
        line += segment
        area += segment
      }
      lastX = x
      lastY = y
    })
    close()
    return { line, area, lastX, lastY, drawn: line.length > 0 }
  }), [series, times, top, height, step])
  const drawn = paths.some((path) => path.drawn)

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || count === 0) return
    const target = (event.clientX - rect.left) / rect.width * VIEW_WIDTH
    let best = 0, distance = Infinity
    for (let slot = 0; slot < count; slot++) {
      const gap = Math.abs(xOf(slot) - target)
      if (gap < distance) { distance = gap; best = slot }
    }
    setHover(best)
  }
  const ticks = [top, top / 2]
  // 横轴最多四个时间：两端和中间
  const marks = count > 1 ? [0, Math.round((count - 1) / 3), Math.round((count - 1) * 2 / 3), count - 1].filter((slot, position, list) => list.indexOf(slot) === position) : []
  const withDate = span > 36 * 3600 * 1000
  // 时间跨度很短时几个刻度会是同一个时刻：重复的只留第一个
  const labels = marks.map((slot) => ({ slot, text: dayAxis ? `${new Date(times[slot]).getMonth() + 1}/${new Date(times[slot]).getDate()}` : clock(times[slot], withDate) }))
    .filter((label, position, list) => position === 0 || label.text !== list[position - 1].text)
  const hoverX = hover !== null && hover < count ? xOf(hover) / VIEW_WIDTH * 100 : 0

  return <div className="md-chart">
    <div ref={box} className="md-chart-plot" style={{ height }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${VIEW_WIDTH} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {series.map((item, slot) => item.area ? <linearGradient key={slot} id={`md-area-${uid}-${slot}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={item.color} stopOpacity="0.2" /><stop offset="100%" stopColor={item.color} stopOpacity="0" />
          </linearGradient> : null)}
        </defs>
        {ticks.map((tick) => <line key={tick} className="md-chart-grid" x1="0" x2={VIEW_WIDTH} y1={yOf(tick)} y2={yOf(tick)} vectorEffect="non-scaling-stroke" />)}
        <line className="md-chart-base" x1="0" x2={VIEW_WIDTH} y1={height - 0.5} y2={height - 0.5} vectorEffect="non-scaling-stroke" />
        {paths.map((path, slot) => series[slot].area && path.area ? <path key={`a${slot}`} d={path.area} fill={`url(#md-area-${uid}-${slot})`} /> : null)}
        {paths.map((path, slot) => path.line ? <path key={`l${slot}`} d={path.line} fill="none" stroke={series[slot].color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null)}
        {hover !== null && drawn && <line className="md-chart-cursor" x1={xOf(hover)} x2={xOf(hover)} y1="0" y2={height} vectorEffect="non-scaling-stroke" />}
      </svg>
      {ticks.map((tick) => <span key={tick} className="md-chart-tick" style={{ top: `${yOf(tick) / height * 100}%` }}>{format(tick)}</span>)}
      {/* 最新一点的圆点：只标第一条线 */}
      {paths[0]?.drawn && hover === null && <i className="md-chart-end" style={{ left: `${paths[0].lastX / VIEW_WIDTH * 100}%`, top: `${paths[0].lastY / height * 100}%`, background: series[0].color }} aria-hidden="true" />}
      {!drawn && <span className="md-chart-empty">{empty}</span>}
      {hover !== null && drawn && hover < count && <div className={`md-chart-tip ${hoverX > 60 ? 'is-left' : ''}`} style={{ left: `${hoverX}%` }} role="status">
        <span className="md-chart-tip-time">{dayAxis ? `${new Date(times[hover]).getMonth() + 1}/${new Date(times[hover]).getDate()}` : clock(times[hover], withDate)}</span>
        {series.map((item, slot) => {
          const value = item.data[hover]
          return <span key={slot} className="md-chart-tip-row"><i style={{ background: item.color }} aria-hidden="true" />{series.length > 1 && <em>{item.label}</em>}<b>{typeof value === 'number' && Number.isFinite(value) ? format(value) : '—'}</b></span>
        })}
      </div>}
    </div>
    {labels.length > 0 && <div className="md-chart-axis" aria-hidden="true">
      {labels.map(({ slot, text }) => <span key={slot} style={{ left: `${xOf(slot) / VIEW_WIDTH * 100}%` }}>{text}</span>)}
    </div>}
  </div>
}
