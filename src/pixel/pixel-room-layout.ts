import { ISO_TILE_H, ISO_TILE_W } from './pixel-room-art.ts'
import { layoutRoomColumns } from './pixel-room-labels.ts'
import { packRoomRows } from './pixel-room-state.ts'

export const RACK_PITCH = 22.5
export const WALL_HEIGHT = 74

function wallCapacity(tiles: number) {
  const length = tiles * Math.hypot(ISO_TILE_W, ISO_TILE_H)
  return Math.floor((length - 34) / RACK_PITCH)
}

export function planRoomRacks(count: number) {
  const tilesLeft = count <= 6 ? 4 : count <= 10 ? 6 : 8
  const tilesRight = count <= 13 ? 4 : 6
  const leftCap = wallCapacity(tilesLeft)
  const rightCap = wallCapacity(tilesRight)
  // 先平分，短墙放不下的补到长墙。两面墙都放满后才启用中岛。
  const preferredLeft = count <= 2 ? count : Math.ceil(count / 2)
  const leftCount = Math.min(leftCap, Math.max(preferredLeft, count - rightCap))
  const rightCount = Math.min(rightCap, count - leftCount)
  return {
    count,
    tilesLeft,
    tilesRight,
    width: (tilesLeft + tilesRight) * ISO_TILE_W,
    leftCount,
    rightCount,
    hasIslandAisle: leftCount + rightCount < count,
  }
}

export function overviewArea(width: number, height: number) {
  const tablet = width >= 640 && width < 1100
  const top = tablet ? 74 : 72
  const bottom = 42
  const left = 12
  const right = tablet ? 96 : 12
  return {
    tablet,
    top,
    bottom,
    left,
    right,
    width: Math.max(280, width - left - right),
    height: Math.max(200, height - top - bottom),
  }
}

type RoomSize = { continent: string; count: number; width: number }

// 以各排的外沿居中，按门牌、墙面和前方连廊的实际高度上下衔接。
function arrange<T extends RoomSize>(
  rooms: T[],
  capacity: number,
  tablet: boolean
) {
  let spanW = 0
  let height = 0
  const rows = packRoomRows(rooms, capacity).map((row) => {
    const columns = layoutRoomColumns(row)
    let above = 0
    let below = 0
    const items = row.map((room, i) => {
      const column = columns[i]
      const sidePad = room.count > 4 ? 182 : tablet ? 110 : 135
      spanW = Math.max(spanW, 2 * (Math.abs(column.cx) + sidePad) + room.width)
      const halfDepth = (room.width * ISO_TILE_H) / ISO_TILE_W / 2
      above = Math.max(above, halfDepth + WALL_HEIGHT + 42)
      below = Math.max(below, halfDepth + 42)
      // 2:1 等距连廊的交点低于房间中心，落差为中心距的四分之一。
      if (i > 0)
        below = Math.max(below, (column.cx - columns[i - 1].cx) / 4 + 32)
      return { room, column }
    })
    const cy = height + above
    height = cy + below
    return { items, cy }
  })
  for (const row of rows) row.cy -= height / 2
  return { rows, spanW: spanW + 24, spanH: height + 24 }
}

// 同一批机房在不同宽高的画布上选择能让全景显示最大的排法。
export function layoutRoomRows<T extends RoomSize>(
  rooms: T[],
  width: number,
  height: number
) {
  const area = overviewArea(width, height)
  const fit = (layout: { spanW: number; spanH: number }) =>
    Math.min(area.width / layout.spanW, area.height / layout.spanH)
  let best = arrange(rooms, 2, area.tablet)
  // 手机只显示当前机房，其余机房保留原来的双列巡检路径。
  if (width < 640) return best
  const minWidth = rooms.reduce(
    (min, room) => Math.min(min, room.width),
    Infinity
  )
  for (let cols = 3; cols <= rooms.length; cols++) {
    // 即使全用最小机房且去掉连廊也无法再放大时，后续更宽的排法都可跳过。
    const rowCount = Math.ceil(rooms.length / cols)
    const minSpan = Math.ceil(rooms.length / rowCount) * minWidth
    if (area.width / minSpan <= fit(best)) break
    const candidate = arrange(rooms, cols, area.tablet)
    if (fit(candidate) > fit(best)) best = candidate
  }
  return best
}
