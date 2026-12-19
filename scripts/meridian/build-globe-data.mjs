// 生成子午线主题地球的底图数据 src/meridian/globe-data.bin：陆地点阵的位图 + 海岸线。
// 来源是依赖里的 world-atlas（Natural Earth 1:50m，公有领域）。原始文件 750 kB，页面上解析还要几十毫秒；
// 预先算好后只有几十 kB，页面直接读。格式见 src/meridian/meridian-model.ts 的 decodeGlobeData。
// 用法：node --experimental-strip-types scripts/meridian/build-globe-data.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { feature } from 'topojson-client'
import { COAST_UNIT, dotLattice } from '../../src/meridian/meridian-model.ts'

/** 海岸线上离上一个点不到这么远（度）的点丢掉：再细在地球上也看不出来 */
const COAST_MIN_STEP = 0.15
const root = new URL('../../', import.meta.url)
const topology = JSON.parse(readFileSync(new URL('node_modules/world-atlas/land-50m.json', root), 'utf8'))
const shape = feature(topology, topology.objects.land)
const polygons = (shape.features || [shape]).flatMap((item) => item.geometry.type === 'MultiPolygon' ? item.geometry.coordinates : [item.geometry.coordinates])
const allRings = polygons.flat().filter((ring) => ring.length >= 4)

// ---- 点阵：每圈纬线和所有环的边求交点，奇偶规则判断格子是不是陆地 ----
const crossingsAt = new Map()
const crossings = (lat) => {
  let list = crossingsAt.get(lat)
  if (list) return list
  list = []
  for (const ring of allRings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1]
      if ((y1 > lat) === (y2 > lat)) continue
      list.push(x1 + (lat - y1) / (y2 - y1) * (x2 - x1))
    }
  }
  list.sort((a, b) => a - b)
  crossingsAt.set(lat, list)
  return list
}
const landSlots = []
const slots = dotLattice((lon, lat, slot) => {
  const list = crossings(lat)
  let before = 0
  while (before < list.length && list[before] < lon) before++
  if (before % 2 === 1) landSlots.push(slot)
})
const mask = new Uint8Array(Math.ceil(slots / 8))
for (const slot of landSlots) mask[slot >> 3] |= 1 << (slot & 7)

// ---- 海岸线：抽稀、在 180° 经线的切口处断开、相邻点差值压进 Int8 ----
const quantize = (value) => Math.round(value / COAST_UNIT)
const segments = []
const encodeRing = (ring, minStep) => {
  const found = []
  let current = []
  let lastLon = NaN, lastLat = NaN, previousSeam = false
  const flush = () => { if (current.length >= 2) found.push(current); current = [] }
  ring.forEach(([lon, lat], slot) => {
    // 跨 180° 经线的陆地在数据里被沿经线切开，切口那一段不是海岸：断开，不连线
    const seam = Math.abs(Math.abs(lon) - 180) < 0.01
    if (seam && previousSeam) { flush(); lastLon = NaN }
    previousSeam = seam
    const edge = slot === 0 || slot === ring.length - 1 || Number.isNaN(lastLon)
    if (!edge && Math.abs(lon - lastLon) * Math.cos(lat * Math.PI / 180) < minStep && Math.abs(lat - lastLat) < minStep) return
    lastLon = lon
    lastLat = lat
    const point = [quantize(lon), quantize(lat)]
    // 相邻两点经度差了大半圈，是从 180° 经线的一边跳到另一边（球面上其实挨着）：断开，免得补点绕地球一整圈
    if (current.length && Math.abs(point[0] - current[current.length - 1][0]) * COAST_UNIT > 180) flush()
    const previous = current[current.length - 1]
    if (previous) {
      if (previous[0] === point[0] && previous[1] === point[1]) return
      // 差值超过 Int8 的，中间补点
      const steps = Math.ceil(Math.max(Math.abs(point[0] - previous[0]), Math.abs(point[1] - previous[1])) / 127)
      for (let step = 1; step < steps; step++) current.push([Math.round(previous[0] + (point[0] - previous[0]) * step / steps), Math.round(previous[1] + (point[1] - previous[1]) * step / steps)])
    }
    current.push(point)
  })
  flush()
  return found
}
for (const ring of allRings) {
  const found = encodeRing(ring, COAST_MIN_STEP)
  // 抽稀后剩不下几个点的是小岛：照原样留着，不然整座岛就没了
  segments.push(...(found.reduce((sum, piece) => sum + piece.length, 0) < 4 ? encodeRing(ring, 0) : found))
}
// 一段最多 65535 个点（Uint16）；超过的拆开，接头处重复一个点
const pieces = segments.flatMap((segment) => {
  const out = []
  for (let start = 0; start < segment.length - 1; start += 65534) out.push(segment.slice(start, start + 65535))
  return out
})

const size = 4 + mask.length + 4 + pieces.reduce((sum, piece) => sum + 6 + (piece.length - 1) * 2, 0)
const buffer = new ArrayBuffer(size)
const view = new DataView(buffer)
view.setUint32(0, mask.length, true)
new Uint8Array(buffer, 4, mask.length).set(mask)
let offset = 4 + mask.length
view.setUint32(offset, pieces.length, true)
offset += 4
for (const piece of pieces) {
  view.setUint16(offset, piece.length, true)
  view.setInt16(offset + 2, piece[0][0], true)
  view.setInt16(offset + 4, piece[0][1], true)
  offset += 6
  for (let point = 1; point < piece.length; point++) {
    view.setInt8(offset, piece[point][0] - piece[point - 1][0])
    view.setInt8(offset + 1, piece[point][1] - piece[point - 1][1])
    offset += 2
  }
}
writeFileSync(new URL('src/meridian/globe-data.bin', root), new Uint8Array(buffer))
console.log(`点阵 ${landSlots.length} / ${slots} 格，海岸线 ${pieces.length} 段、${pieces.reduce((sum, piece) => sum + piece.length, 0)} 个点，共 ${size} 字节`)
