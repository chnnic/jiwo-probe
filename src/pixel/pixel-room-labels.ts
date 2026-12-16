import {
  ISO_SLAB_H,
  ISO_TILE_H,
  ISO_TILE_W,
  ISO_WALL_THICKNESS,
  type IsoRoomCorners,
} from './pixel-room-art.ts'

export const LABEL_HEIGHT = 20
const PAD = 4
const LABEL_GAP = LABEL_HEIGHT + 2 * PAD
const BRIDGE_GAP = [96, 148, 288] // 两侧合计 0、1、2 列名称

export interface RoomLabelColumn {
  cx: number
  labelSide?: 'left' | 'right'
  labelMinX: number
  labelMaxX: number
}

// 小机房集中在外侧标注。每段连廊只预留相邻两间实际需要的名称列。
export function layoutRoomColumns(
  rooms: { count: number; width: number }[]
): RoomLabelColumn[] {
  const sides = rooms.map(({ count }, i) => {
    if (rooms.length === 1 || count > 4) return undefined
    return i < rooms.length / 2 ? 'left' : 'right'
  })
  const columns: RoomLabelColumn[] = []
  let edge = 0
  for (const [i, { width }] of rooms.entries()) {
    const labelSide = sides[i]
    let labelMinX = -Infinity
    if (i > 0) {
      const facing =
        Number(sides[i - 1] !== 'left') + Number(labelSide !== 'right')
      const gap = BRIDGE_GAP[facing]
      if (facing === 2) {
        const divider = edge + gap / 2
        columns[i - 1].labelMaxX = divider - 12
        labelMinX = divider + 12
      } else if (facing === 1) {
        if (labelSide !== 'right') labelMinX = edge + 12
        else columns[i - 1].labelMaxX = edge + gap - 12
      }
      edge += gap
    }
    columns.push({
      cx: edge + width / 2,
      labelSide,
      labelMinX,
      labelMaxX: Infinity,
    })
    edge += width
  }
  for (const column of columns) {
    column.cx -= edge / 2
    column.labelMinX -= edge / 2
    column.labelMaxX -= edge / 2
  }
  return columns
}

export interface LabelBox {
  x1: number
  y1: number
  x2: number
  y2: number
  roofX?: number
  baseX?: number
}

export function roomObstacle(c: IsoRoomCorners, wallH: number): LabelBox {
  return {
    x1: c.L.x - ISO_WALL_THICKNESS,
    x2: c.R.x + ISO_WALL_THICKNESS,
    y1: c.B.y - wallH - ISO_WALL_THICKNESS,
    y2: c.F.y + ISO_SLAB_H,
    roofX: c.B.x,
    baseX: c.F.x,
  }
}

// 取标签横跨的那一段机房轮廓。两侧屋顶是斜的，门牌和其他标签是矩形。
function occupiedColumn(left: number, right: number, boxes: LabelBox[]) {
  const slope = ISO_TILE_H / ISO_TILE_W
  const inset = (peak?: number) =>
    peak == null ? 0 : Math.max(0, left - peak, peak - right) * slope
  return boxes
    .filter((b) => left < b.x2 && right > b.x1)
    .map((b) => ({ top: b.y1 + inset(b.roofX), bottom: b.y2 - inset(b.baseX) }))
    .sort((a, b) => a.top - b.top)
}

// 名称特别长时保留首尾和完整告警，避免侵入邻房的标签列。
export function measureRoomLabel(
  name: string,
  status: string,
  available: number,
  measure: (text: string) => number
) {
  const suffix = status ? ` · ${status}` : ''
  const label = (text: string) => ({ text, width: measure(text) + 16 })
  const full = label(name + suffix)
  if (full.width <= available) return full

  const chars = Array.from(name)
  let best = label('…' + suffix)
  let low = 1
  let high = chars.length - 1
  while (low <= high) {
    const keep = Math.floor((low + high) / 2)
    const start = chars.slice(0, Math.ceil(keep / 2)).join('')
    const end = chars.slice(chars.length - Math.floor(keep / 2)).join('')
    const candidate = label(start + '…' + end + suffix)
    if (candidate.width <= available) {
      best = candidate
      low = keep + 1
    } else high = keep - 1
  }
  return best
}

interface LabelRequest {
  side: 'left' | 'right'
  edge: number
  y: number
  width: number
  height: number
}

// 先沿原牵引线找最近的空隙，再往本机房屋顶两侧的空白处靠。
// 枚举空隙而非固定次数试探，标签多时也不能退回到被占用的原位。
function placeRoomLabel(
  request: LabelRequest,
  boxes: LabelBox[],
  view: LabelBox
) {
  const { side, edge, y, width, height } = request
  const initial = side === 'left' ? edge - width : edge
  const idealX = Math.min(view.x2 - width, Math.max(view.x1, initial))
  const direction = side === 'left' ? 1 : -1
  const half = height / 2 + PAD
  const target = Math.min(view.y2 - half, Math.max(view.y1 + half, y))
  let best = { x: idealX, y }
  let bestCost = Infinity
  for (let i = 0; i <= 4; i++) {
    const x = idealX + direction * i * ISO_TILE_W
    if (i && (x < view.x1 || x + width > view.x2)) break
    const dx = Math.abs(x - idealX)
    if (dx * 0.5 >= bestCost) break
    const blocked = occupiedColumn(x - PAD, x + width + PAD, boxes)
    let start = -Infinity
    const tryGap = (end: number) => {
      if (start > end) return
      const cy = Math.max(start, Math.min(end, target))
      const outside =
        Math.max(0, view.x1 - x, x + width - view.x2) +
        Math.max(0, view.y1 + half - cy, cy + half - view.y2)
      const cost = Math.abs(cy - y) + dx * 0.5 + outside * 4
      if (cost < bestCost) {
        best = { x, y: cy }
        bestCost = cost
      }
    }
    for (const blocker of blocked) {
      tryGap(blocker.top - half)
      start = Math.max(start, blocker.bottom + half)
    }
    tryGap(Infinity)
  }
  return best
}

// 同一面墙的标签按机柜顺序竖排，尽量共用一条对齐边。整组放不下时拆小再找空位。
export function placeLabelStack(
  requests: Omit<LabelRequest, 'height'>[],
  boxes: LabelBox[],
  view: LabelBox
): { x: number; y: number }[] {
  if (!requests.length) return []
  const first = requests[0]
  const width = Math.max(...requests.map((r) => r.width))
  const span = (requests.length - 1) * LABEL_GAP
  const height = span + LABEL_HEIGHT
  const y = (first.y + requests[requests.length - 1].y) / 2
  const slot = placeRoomLabel({ ...first, width, height, y }, boxes, view)
  if (
    requests.length > 1 &&
    (slot.y - height / 2 < view.y1 ||
      slot.y + height / 2 > view.y2 ||
      Math.abs(slot.y - y) > 100)
  ) {
    const split = Math.ceil(requests.length / 2)
    return [
      ...placeLabelStack(requests.slice(0, split), boxes, view),
      ...placeLabelStack(requests.slice(split), boxes, view),
    ]
  }
  return requests.map((r, i) => {
    const x = first.side === 'left' ? slot.x + width - r.width : slot.x
    const cy = slot.y - span / 2 + i * LABEL_GAP
    boxes.push({
      x1: x - PAD,
      x2: x + r.width + PAD,
      y1: cy - LABEL_GAP / 2,
      y2: cy + LABEL_GAP / 2,
    })
    return { x, y: cy }
  })
}
