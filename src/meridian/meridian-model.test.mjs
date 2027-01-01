import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  COAST_UNIT, DOT_STEP, arcVectors, clockParts, countryZone, regionZone, decodeGlobeData, dotLattice, dragView, glideView, releaseDrag, sampleDrag, initialView, labelWidth, niceByteCeil, niceCeil,
  pctText, pickHub, placeLabels, probeRibbon, projectPoint, pushThroughput, resourceRows, statusHeadline, subsolarPoint,
} from './meridian-model.ts'

const server = (extra = {}) => ({ name: 'node', online: true, cpu_pct: 10, mem_total: 100, mem_used: 20, disk_total: 100, disk_used: 30, ...extra })

test('状态结论：没有服务器、全部正常、少量离线、三成以上离线、全部离线', () => {
  assert.deepEqual(statusHeadline([]), { tone: 'none', text: '主控还没有下发服务器' })
  assert.deepEqual(statusHeadline([{ online: true }, { online: true }]), { tone: 'ok', text: '全部服务器运行正常' })
  assert.deepEqual(statusHeadline([...Array(9).fill({ online: true }), { online: false }]), { tone: 'warn', text: '1 台服务器离线' })
  assert.deepEqual(statusHeadline([{ online: true }, { online: true }, { online: false }]), { tone: 'bad', text: '1 台服务器离线' })
  assert.deepEqual(statusHeadline([{ online: false }]), { tone: 'bad', text: '全部服务器离线' })
})

test('探测走势：没有延迟监控时没有格子也没有占比', () => {
  const ribbon = probeRibbon([server()])
  assert.deepEqual(ribbon.cells, [])
  assert.equal(ribbon.okPct, undefined)
})

test('百分比：满 100 不带小数，其余保留两位', () => {
  assert.equal(pctText(100), '100')
  assert.equal(pctText(99.996), '100')
  assert.equal(pctText(99.98), '99.98')
  assert.equal(pctText(91.6666), '91.67')
})

test('资源表：不超过上限照原顺序全列，超过只列占用最高的几台，离线的排最后且不显示旧读数', () => {
  const few = resourceRows([server({ name: 'a' }), server({ name: 'b', online: false })], 5)
  assert.equal(few.ranked, false)
  assert.deepEqual(few.rows.map((row) => row.name), ['a', 'b'])
  assert.equal(few.rows[1].cpu, undefined)
  assert.equal(few.rows[1].mem, undefined)
  assert.equal(few.rows[1].disk, 30)
  const many = resourceRows([server({ name: 'idle' }), server({ name: 'off', online: false, disk_used: 99 }), server({ name: 'busy', cpu_pct: 95 }), server({ name: 'full', disk_used: 80 })], 2)
  assert.equal(many.ranked, true)
  assert.deepEqual(many.rows.map((row) => row.name), ['busy', 'full'])
  assert.equal(resourceRows([{ online: true }], 3).rows[0].name, '服务器 1')
})

test('实时吞吐：一秒内的新样本替换上一条，超出时间窗的丢掉', () => {
  let samples = pushThroughput([], { t: 1000, up: 1, down: 2 }, 5000)
  samples = pushThroughput(samples, { t: 1500, up: 3, down: 4 }, 5000)
  assert.deepEqual(samples, [{ t: 1500, up: 3, down: 4 }])
  samples = pushThroughput(samples, { t: 4000, up: 5, down: 6 }, 5000)
  samples = pushThroughput(samples, { t: 7000, up: 7, down: 8 }, 5000)
  assert.deepEqual(samples.map((item) => item.t), [4000, 7000])
})

test('纵轴上限：取到 1 / 2 / 5 × 10ⁿ，字节按进制换单位后再取整', () => {
  assert.equal(niceCeil(0), 1)
  assert.equal(niceCeil(1), 1)
  assert.equal(niceCeil(1.2), 2)
  assert.equal(niceCeil(37), 50)
  assert.equal(niceCeil(640), 1000)
  assert.equal(niceByteCeil(0), 1024)
  assert.equal(niceByteCeil(3 * 1024 * 1024), 5 * 1024 * 1024)
  assert.equal(niceByteCeil(1500, 1000), 2000)
})

test('顶栏的钟：两位补零、星期、时区偏移', () => {
  const parts = clockParts(new Date(2026, 11, 9, 7, 5, 3))
  assert.equal(parts.time, '07:05:03')
  assert.equal(parts.date, '2026/12/09 周三')
  assert.match(parts.zone, /^UTC[+−]\d{1,2}(:\d{2})?$/)
})

test('当地时间只给单一时区的国家和地区，跨多个时区的不给', () => {
  assert.equal(countryZone('jp'), 'Asia/Tokyo')
  assert.equal(countryZone('HK'), 'Asia/Hong_Kong')
  assert.equal(countryZone('US'), undefined)
  assert.equal(countryZone('RU'), undefined)
})

test('跨多个时区的国家按服务器所在的州 / 省定时区，取服务器最多的那个', () => {
  assert.equal(regionZone('jp', []), 'Asia/Tokyo')
  // 加州、华盛顿州 14 台，田纳西、堪萨斯各 1 台：太平洋时间
  assert.equal(regionZone('US', [...Array(10).fill('California'), ...Array(4).fill('Washington'), 'Tennessee', 'Kansas']), 'America/Los_Angeles')
  assert.equal(regionZone('US', ['New York', 'Virginia', 'california']), 'America/New_York')
  // 一样多：取时区名靠前的，结果不随服务器顺序变
  assert.equal(regionZone('US', ['Texas', 'California']), regionZone('US', ['California', 'Texas']))
  // 美国对不上州就不标；俄罗斯、印尼对不上用默认时区
  assert.equal(regionZone('US', [undefined, 'Somewhere']), undefined)
  assert.equal(regionZone('US', []), undefined)
  assert.equal(regionZone('RU', ['Moscow']), 'Europe/Moscow')
  assert.equal(regionZone('RU', ['Novosibirsk Oblast', 'Novosibirsk Oblast', 'Moscow']), 'Asia/Novosibirsk')
  assert.equal(regionZone('ID', ['Jakarta']), 'Asia/Jakarta')
  assert.equal(regionZone('ID', []), 'Asia/Jakarta')
  assert.equal(regionZone('XX', ['Anything']), undefined)
  // 表里的时区名都是运行环境认识的
  for (const state of ['California', 'Arizona', 'Hawaii', 'Alaska', 'Colorado', 'Texas']) new Intl.DateTimeFormat('en', { timeZone: regionZone('US', [state]) })
  for (const state of ['Ontario', 'Newfoundland and Labrador', 'Saskatchewan']) new Intl.DateTimeFormat('en', { timeZone: regionZone('CA', [state]) })
  for (const state of ['Victoria', 'Northern Territory', 'Tasmania']) new Intl.DateTimeFormat('en', { timeZone: regionZone('AU', [state]) })
})

test('正射投影：正对着的点在画面正中，背面的点 z 为负，东边的点在右、北边的点在上', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`)
  const center = projectPoint(120, 30, [120, 30])
  near(center.x, 0); near(center.y, 0); near(center.z, 1)
  assert.ok(projectPoint(-60, -30, [120, 30]).z < 0)
  assert.ok(projectPoint(150, 30, [120, 30]).x > 0)
  assert.ok(projectPoint(120, 60, [120, 30]).y > 0)
})

test('初始朝向：对着各地区按台数加权的重心，纬度压到 ±35°，没有标记时对着东亚', () => {
  assert.deepEqual(initialView([]), [115, 25])
  const single = initialView([{ lon: 139, lat: 60, weight: 1 }])
  assert.ok(Math.abs(single[0] - 139) < 1e-6)
  assert.equal(single[1], 35)
  const weighted = initialView([{ lon: 0, lat: 0, weight: 3 }, { lon: 90, lat: 0, weight: 1 }])
  assert.ok(weighted[0] > 0 && weighted[0] < 45)
  // 两地正好相对时重心在球心，没有方向可取
  assert.deepEqual(initialView([{ lon: 0, lat: 0, weight: 1 }, { lon: 180, lat: 0, weight: 1 }]), [115, 25])
})

test('拖动：向右拖地球跟着转（朝向的经度变小），经度绕回 ±180°，纬度限在 ±75°', () => {
  assert.ok(dragView([0, 0], 50, 0, 200)[0] < 0)
  assert.ok(dragView([0, 0], 0, 50, 200)[1] > 0)
  const wrapped = dragView([-175, 0], 100, 0, 200)
  assert.ok(wrapped[0] > 0 && wrapped[0] <= 180)
  assert.equal(dragView([0, 70], 0, 400, 200)[1], 75)
  assert.equal(dragView([0, -70], 0, -400, 200)[1], -75)
})

test('太阳直射点：世界时正午在本初子午线附近，夏至在北回归线、冬至在南回归线', () => {
  const june = subsolarPoint(new Date(Date.UTC(2026, 5, 21, 12, 0, 0)))
  assert.ok(Math.abs(june[0]) < 0.01)
  assert.ok(Math.abs(june[1] - 23.44) < 0.5)
  const december = subsolarPoint(new Date(Date.UTC(2026, 11, 21, 6, 0, 0)))
  assert.ok(Math.abs(december[0] - 90) < 0.01)
  assert.ok(Math.abs(december[1] + 23.44) < 0.5)
  assert.ok(subsolarPoint(new Date(Date.UTC(2026, 0, 1, 23, 0, 0)))[0] >= -180)
})

test('标签：优先放在靠外的一侧，压到别的标签换另一侧，两侧都放不下就不放', () => {
  const bounds = { width: 400, height: 400 }
  const [right, left] = placeLabels([{ x: 300, y: 100, width: 80 }, { x: 100, y: 200, width: 80 }], bounds)
  assert.equal(right.side, 'right')
  assert.equal(left.side, 'left')
  // 第二个标记紧挨着第一个标签的位置：右侧被占，换到左侧
  const pair = placeLabels([{ x: 220, y: 100, width: 80 }, { x: 240, y: 104, width: 80 }], bounds)
  assert.equal(pair[0].side, 'right')
  assert.equal(pair[1].side, 'left')
  // 上一次在左侧的，转到右半边后只要左侧还放得下就不换边
  assert.equal(placeLabels([{ x: 300, y: 100, width: 80, prefer: 'left' }], bounds)[0].side, 'left')
  assert.equal(placeLabels([{ x: 60, y: 100, width: 80, prefer: 'left' }], bounds)[0].side, 'right')
  // 画面太窄，两侧都伸出去
  assert.deepEqual(placeLabels([{ x: 50, y: 50, width: 90 }], { width: 100, height: 100 }), [undefined])
  assert.ok(labelWidth('香港 1') > labelWidth('HK 1'))
  assert.equal(labelWidth('ab', 10), Math.ceil(2 * 7.2 + 22 + 10))
})

test('星澜地球的国旗标签避让邻近圆点，放不下时保留圆点', () => {
  const points = [{ x: 140, y: 50, width: 64 }, { x: 150, y: 45, width: 64 }]
  const bounds = { width: 260, height: 110, pinRadius: 7 }
  assert.deepEqual(placeLabels(points, bounds, 20).map(box => box?.side), ['left', 'right'])
  const narrow = { ...bounds, width: 190 }
  assert.equal(placeLabels(points, narrow, 20)[1], undefined)
})

test('点阵格子：每圈点数随纬度减少，隔行错开半格，经度都在 ±180° 以内', () => {
  const rows = new Map()
  const total = dotLattice((lon, lat, slot) => {
    assert.ok(lon > -180.0001 && lon <= 180.0001)
    const row = rows.get(lat) || []
    row.push(lon)
    rows.set(lat, row)
    assert.equal(slot, [...rows.values()].reduce((sum, list) => sum + list.length, 0) - 1)
  })
  const counts = [...rows.entries()].sort((a, b) => a[0] - b[0])
  assert.equal(total, counts.reduce((sum, [, list]) => sum + list.length, 0))
  const equator = counts[Math.floor(counts.length / 2)][1]
  assert.equal(equator.length, Math.round(360 / DOT_STEP))
  assert.ok(counts[0][1].length < equator.length / 10)
  assert.ok(Math.abs(counts[0][1][0] - counts[1][1][0]) > 0)
})

test('底图数据：位图里标了陆地的格子变成球面上的点，海岸线按差值还原', () => {
  // 手工拼一份：只有第 0 格和第 9 格是陆地；一段海岸线三个点
  const maskBytes = 2
  const buffer = new ArrayBuffer(4 + maskBytes + 4 + 6 + 4)
  const view = new DataView(buffer)
  view.setUint32(0, maskBytes, true)
  view.setUint8(4, 0b00000001)
  view.setUint8(5, 0b00000010)
  view.setUint32(6, 1, true)
  view.setUint16(10, 3, true)
  view.setInt16(12, Math.round(90 / COAST_UNIT), true)
  view.setInt16(14, 0, true)
  view.setInt8(16, 50); view.setInt8(17, 0)
  view.setInt8(18, 0); view.setInt8(19, -50)
  const base = decodeGlobeData(buffer)
  assert.equal(base.dots.length, 2 * 3)
  assert.deepEqual([...base.rings], [0, 3])
  assert.equal(base.coast.length, 3 * 3)
  // 第一个点在东经 90° 的赤道上：单位向量 (0, 1, 0)
  assert.ok(Math.abs(base.coast[0]) < 1e-6 && Math.abs(base.coast[1] - 1) < 1e-6 && Math.abs(base.coast[2]) < 1e-6)
  // 第三个点往南挪了 1°
  assert.ok(Math.abs(base.coast[8] - Math.sin(-1 * Math.PI / 180)) < 1e-6)
  for (let offset = 0; offset < base.dots.length; offset += 3) assert.ok(Math.abs(Math.hypot(base.dots[offset], base.dots[offset + 1], base.dots[offset + 2]) - 1) < 1e-6)
})

test('底图数据：仓库里的 globe-data.bin 解得开，陆地约占三成，没有绕地球一圈的假线', () => {
  const file = readFileSync(new URL('./globe-data.bin', import.meta.url))
  const base = decodeGlobeData(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  const slots = dotLattice(() => {})
  const share = base.dots.length / 3 / slots
  assert.ok(share > 0.24 && share < 0.34, `陆地占比 ${share}`)
  assert.ok(base.rings.length > 500)
  assert.ok(file.byteLength < 80 * 1024, `文件 ${file.byteLength} 字节`)
  // 相邻两点在球面上的距离都不到 3°（补点最多隔 2.54°）
  for (let ring = 0; ring < base.rings.length - 1; ring++) {
    for (let point = base.rings[ring] + 1; point < base.rings[ring + 1]; point++) {
      const a = point * 3, b = a - 3
      const gap = Math.hypot(base.coast[a] - base.coast[b], base.coast[a + 1] - base.coast[b + 1], base.coast[a + 2] - base.coast[b + 2])
      assert.ok(gap < 0.07, `第 ${ring} 段相邻点相距 ${gap}`)
    }
  }
})

test('弧线的出发地：服务器最多的地区；一样多时取离其余各地区最近的，结果和输入顺序无关', () => {
  assert.equal(pickHub([]), undefined)
  const markers = [
    { key: 'AU', lon: 134, lat: -25, total: 1 }, { key: 'GB', lon: -2, lat: 54, total: 1 },
    { key: 'HK', lon: 114, lat: 22, total: 1 }, { key: 'JP', lon: 138, lat: 36, total: 1 }, { key: 'SG', lon: 104, lat: 1, total: 1 },
  ]
  assert.equal(pickHub(markers).key, 'HK')
  assert.equal(pickHub([...markers].reverse()).key, 'HK')
  assert.equal(pickHub([...markers, { key: 'US', lon: -98, lat: 39, total: 3 }]).key, 'US')
})

test('弧线：两端贴着地表，中段抬离，越远抬得越高', () => {
  const height = (arc, step) => Math.hypot(arc[step * 3], arc[step * 3 + 1], arc[step * 3 + 2])
  const near = arcVectors({ lon: 0, lat: 0 }, { lon: 20, lat: 0 }, 32)
  const far = arcVectors({ lon: 0, lat: 0 }, { lon: 150, lat: 0 }, 32)
  assert.equal(near.length, 33 * 3)
  assert.ok(Math.abs(height(near, 0) - 1) < 1e-6)
  assert.ok(Math.abs(height(near, 32) - 1) < 1e-6)
  assert.ok(height(near, 16) > 1.04 && height(near, 16) < 1.08)
  assert.ok(height(far, 16) > height(near, 16))
  assert.ok(height(far, 16) < 1.27)
  // 同一个点：不出现 NaN
  assert.ok([...arcVectors({ lon: 10, lat: 10 }, { lon: 10, lat: 10 }, 4)].every(Number.isFinite))
})

test('甩动：快拖比慢拖滑得远，停稳再松手不滑行，极快拖动有上限', () => {
  const rest = { vx: 0, vy: 0 }
  const fast = sampleDrag(rest, 60, -30, 32)
  const slow = sampleDrag(rest, 60, -30, 160)
  assert.ok(releaseDrag(fast, 0, 200).vx > releaseDrag(slow, 0, 200).vx)
  assert.equal(releaseDrag(fast, 120, 200), null)
  assert.equal(releaseDrag(rest, 0, 200), null)
  assert.ok(Math.abs(releaseDrag({ vx: 100, vy: 0 }, 0, 200).vx - 1.2) < 1e-9)
})

test('惯性：方向延续、跨日界线、纬度限位，60 和 120 Hz 的滑行距离一致', () => {
  const simulate = (hz) => {
    let state = { view: [-179, 74], velocity: { vx: 1, vy: 0.5 } }
    for (let i = 0; i < hz; i++) {
      const next = glideView(state.view, state.velocity, 1000 / hz, 200)
      assert.ok(next.velocity.vx < state.velocity.vx)
      state = next
    }
    assert.equal(state.view[1], 75)
    assert.equal(state.velocity.vy, 0)
    assert.ok(state.view[0] > 110 && state.view[0] < 125)
    for (let i = 0; i < hz && state.velocity; i++) state = glideView(state.view, state.velocity, 1000 / hz, 200)
    assert.equal(state.velocity, null)
    return state.view[0]
  }
  assert.ok(Math.abs(simulate(60) - simulate(120)) < 0.01)
})
