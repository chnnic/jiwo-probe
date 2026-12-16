import assert from 'node:assert/strict'
import test from 'node:test'
import { getIsoRoomCorners } from './pixel-room-art.ts'
import {
  layoutRoomColumns,
  measureRoomLabel,
  placeLabelStack,
  roomObstacle,
} from './pixel-room-labels.ts'



const check = (value, message) => assert.ok(value, message)

function standardColumns(counts) {
  return layoutRoomColumns(counts.map((count) => ({ count, width: 224 })))
}

const view = { x1: -600, y1: -260, x2: 600, y2: 220 }

test('名称列：相邻机房的标签分列在各自外侧，独立机房保留双侧标注', () => {
  // 一、三、三台分别对应中国、香港和台湾。香港的右墙机柜也应归入香港的名称列。
  const compact = standardColumns([1, 3, 3])
  check(
    compact[1].labelSide === 'left' && compact[2].labelSide === 'right',
    '香港和台湾的标签应分列在各自机房外侧'
  )
  check(standardColumns([3])[0].labelSide === undefined, '独立机房保留双侧标注')
})

test('名称列：各种台数组合下，相邻机房的名称之间留白，长告警标签留在所属区域', () => {
  // 分别检验奇偶列和混合密度，防止后一间机房挤入前一间的名称列。
  for (const counts of [
    [2, 3],
    [3, 3, 3, 3],
    [6, 6, 6],
    [1, 5, 3, 8],
    [7, 2, 2, 7],
    [18, 18, 18],
  ]) {
    const columns = standardColumns(counts)
    for (let i = 1; i < columns.length; i++) {
      const prev = columns[i - 1]
      const next = columns[i]
      if (prev.labelSide === 'left' || next.labelSide === 'right') continue
      check(
        prev.labelMaxX < next.labelMinX,
        '相邻机房使用相向的两面墙时，名称之间必须留白'
      )
      // 全景范围包含两端机房和它们的外侧标签。
      const rowView = {
        ...view,
        x1: columns[0].cx - 300,
        x2: columns[columns.length - 1].cx + 300,
      }
      const boxes = []
      const [a] = placeLabelStack(
        [{ side: 'right', edge: prev.cx + 128, y: -120, width: 168 }],
        boxes,
        { ...rowView, x2: prev.labelMaxX }
      )
      const [b] = placeLabelStack(
        [{ side: 'left', edge: next.cx - 128, y: -120, width: 168 }],
        boxes,
        { ...rowView, x1: next.labelMinX }
      )
      check(
        a.x + 168 <= prev.labelMaxX && b.x >= next.labelMinX,
        '长告警标签也要留在所属区域'
      )
    }
  }
})

test('标签：放不下时只缩短名称，保留编号和告警；能放下的不截断', () => {
  // 如果只剩 128px，原本 168px 的标签不能退回上一个机房。
  const name = 'Server-12345'
  const measure = (text) => Array.from(text).length * 8
  const long = measureRoomLabel(name, '硬盘 100%', 128, measure)
  const [limited] = placeLabelStack(
    [{ side: 'left', edge: 553, y: -120, width: long.width }],
    [],
    { ...view, x1: 472 }
  )
  check(limited.x >= 472 && limited.x + long.width <= 600, '超宽标签留在空隙内')
  check(
    long.text.includes('…') && long.text.endsWith('5 · 硬盘 100%'),
    '只缩短名称，保留编号和告警'
  )
  check(
    measureRoomLabel(name, '', 128, measure).text === name,
    '能放下的名称不截断'
  )
})

test('标签：同侧保持机柜顺序，不压相邻机房的屋顶、墙面、底座，也不遮门牌和别的标签', () => {
  const centers = [-340, 0, 340]
  const rooms = centers.map((cx) =>
    roomObstacle(getIsoRoomCorners(cx, 0, 4, 4), 74)
  )
  const signs = centers.map((cx) => ({
    x1: cx - 65,
    x2: cx + 65,
    y1: -163,
    y2: -136,
  }))
  const occupied = [...rooms, ...signs]
  const labels = []
  for (const center of centers) {
    for (const side of ['left', 'right']) {
      const widths = side === 'left' ? [93, 168] : [111]
      const requests = widths.map((width, i) => ({
        side,
        edge: center + (side === 'left' ? -128 : 128),
        width,
        y: -123 + i * 22,
      }))
      const points = placeLabelStack(requests, occupied, view)
      points.forEach(({ x, y }, i) => {
        if (i > 0) check(y > points[i - 1].y, '同侧保持机柜顺序')
        const end = x + widths[i]
        for (const cx of centers) {
          // 标准 4×4 机房从中轴到两侧各 112，斜墙外沿再伸出 7。
          if (end <= cx - 119 || x >= cx + 119) continue
          const nearest = Math.max(0, x - cx, cx - end)
          check(
            y + 10 <= -137 + nearest / 2 || y - 10 >= 82 - nearest / 2,
            '不能压到相邻机房的屋顶、墙面或底座'
          )
        }
        for (const other of [...signs, ...labels]) {
          check(
            end <= other.x1 ||
              x >= other.x2 ||
              y + 10 <= other.y1 ||
              y - 10 >= other.y2,
            '不能遮住门牌或已放置的标签'
          )
        }
        labels.push({ x1: x, x2: end, y1: y - 10, y2: y + 10 })
      })
    }
  }
})

test('标签：近处找不到空位时继续避让，不退回重叠位置', () => {
  // 原位被一张高卡片占用，过去上下试探 120px 仍失败时会直接画在卡片上。
  const large = { x1: -400, x2: 400, y1: -155, y2: 155 }
  const [moved] = placeLabelStack(
    [{ side: 'left', edge: 0, width: 100, y: 0 }],
    [large],
    view
  )
  check(Math.abs(moved.y) >= 165, '找不到近处空位时继续避让，不退回重叠位置')
})
