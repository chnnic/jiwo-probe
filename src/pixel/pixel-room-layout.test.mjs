import assert from 'node:assert/strict'
import test from 'node:test'
import { getIsoRoomCorners } from './pixel-room-art.ts'
import { layoutRoomColumns } from './pixel-room-labels.ts'
import { layoutRoomRows, planRoomRacks, WALL_HEIGHT } from './pixel-room-layout.ts'



const check = (value, message) => assert.ok(value, message)

test('机柜摆放：不挤出墙面，两面墙放满之前不摆中岛，一两台靠左', () => {
  for (let count = 1; count <= 18; count++) {
    const { leftCount, rightCount, hasIslandAisle, tilesLeft, tilesRight } =
      planRoomRacks(count)
    const leftCap = tilesLeft === 4 ? 4 : tilesLeft === 6 ? 6 : 9
    const rightCap = tilesRight === 4 ? 4 : 6
    check(leftCount <= leftCap && rightCount <= rightCap, '机柜不能挤出墙面')
    check(
      leftCount + rightCount === Math.min(count, leftCap + rightCap),
      '两面墙放满之前不能摆中岛'
    )
    check(hasIslandAisle === count > 15, '有实际中岛机柜时才更换地板图案')
    if (count <= 2) check(leftCount === count, '一两台机柜继续靠左摆放')
  }
  const hongKong = planRoomRacks(11)
  check(
    hongKong.leftCount === 7 && hongKong.rightCount === 4,
    '香港 11 台应左 7 右 4'
  )
})

test('列间距：宽度不同的机房按两端外沿居中，名称列按墙面之间的空隙对分', () => {
  const mixed = [1, 4, 11, 7].map(planRoomRacks)
  const columns = layoutRoomColumns(mixed)
  const first = columns[0].cx - mixed[0].width / 2
  const last = columns[3].cx + mixed[3].width / 2
  check(first === -last, '宽度不同的机房按两端外沿居中')
  const gap = (i) =>
    columns[i + 1].cx - columns[i].cx - (mixed[i + 1].width + mixed[i].width) / 2
  check(gap(0) < gap(2), '只摆一列名称的相邻机房无需预留双列间距')
  const divider = columns[2].cx + mixed[2].width / 2 + gap(2) / 2
  check(
    columns[2].labelMaxX < divider && columns[3].labelMinX > divider,
    '长短墙相邻时按墙面之间的空隙对分名称列'
  )
})

test('整图排布：画布宽高变化时重新选列数，不改地区和节点顺序，机房、门牌、连廊都不越界', () => {
  // 模拟 84 台服务器，香港和东京各拆分为两间，保留地理顺序。
  const sample = [4, 11, 11, 1, 4, 12, 11, 11, 1, 4, 1, 13].map((count, i) => ({
    continent: i < 8 ? 'asia' : i < 11 ? 'europe' : 'north_america',
    ...planRoomRacks(count),
  }))
  for (const [width, height, count] of [
    [1920, 1080, 4],
    [2560, 1440, 4],
    [2560, 722, 6],
    [1440, 930, 4],
    [1100, 1100, 3],
    [820, 1180, 2],
  ]) {
    const { rows, spanW, spanH } = layoutRoomRows(sample, width, height)
    check(
      rows.every((r) => r.items.length === count),
      '画布宽高变化时应重新选择列数'
    )
    const actual = rows.flatMap((r) => r.items.map((i) => i.room))
    check(
      actual.length === sample.length && actual.every((r, i) => r === sample[i]),
      '重排不能改变地区和节点顺序'
    )
    let bottom = -spanH / 2
    for (const { items, cy } of rows) {
      let nextBottom = bottom
      for (const [i, { room, column }] of items.entries()) {
        const { B, L, R, F } = getIsoRoomCorners(
          column.cx,
          cy,
          room.tilesLeft,
          room.tilesRight
        )
        check(L.x > -spanW / 2 && R.x < spanW / 2, '机房左右不越界')
        check(B.y - WALL_HEIGHT - 42 >= bottom, '门牌不能碰到上一排的地板或连廊')
        nextBottom = Math.max(nextBottom, F.y + 42)
        if (i)
          nextBottom = Math.max(
            nextBottom,
            cy + (column.cx - items[i - 1].column.cx) / 4 + 32
          )
      }
      bottom = nextBottom
    }
    check(bottom <= spanH / 2, '最后一排连廊应在全景范围内')
  }
  check(layoutRoomRows([], 1440, 900).rows.length === 0, '没有机房时保持空地图')
})
