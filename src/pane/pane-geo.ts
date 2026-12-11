// 点阵世界地图的底图：把国家轮廓画到一张小画布上，再按格取覆盖率。只在浏览器里算一次（约十几毫秒）。
// 随 PaneMap 一起按需加载，地图数据不进主题的首包。
import { geoCentroid, geoNaturalEarth1, geoPath } from 'd3-geo'
import countries from 'i18n-iso-countries'
import { feature } from 'topojson-client'
import world from 'world-atlas/countries-110m.json'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import type { GeometryCollection, Topology } from 'topojson-specification'

export const MAP_COLUMNS = 136
const SUPERSAMPLE = 4
const NORTH = 84
const SOUTH = -58

// 110m 底图里没有的小地区，以及质心被海外领地带偏的国家：直接给机房常在的位置
const FIXED_POINTS: Record<string, [number, number]> = {
  HK: [114.17, 22.32], MO: [113.54, 22.2], SG: [103.82, 1.35], BH: [50.55, 26.07], MT: [14.4, 35.9], MU: [57.55, -20.2],
  US: [-98, 39], CA: [-96, 51], RU: [45, 56], FR: [2.5, 46.6], NO: [9.5, 61], NL: [5.3, 52.2], GB: [-1.6, 52.8],
  CN: [106, 34], JP: [138, 36.2], ID: [110, -7], MY: [102, 4], NZ: [174, -41], CL: [-71, -33.5], AU: [134, -25],
}

export interface PaneMapBase {
  columns: number
  rows: number
  /** 每格的陆地覆盖率 0–1 */
  coverage: Float32Array
  /** 每格中心的经纬度；地球轮廓之外为 NaN */
  longitude: Float32Array
  latitude: Float32Array
  /** 国家代码 → 所在格（列、行，可为小数） */
  locate: (code: string) => [number, number] | undefined
}

let cached: PaneMapBase | undefined

export function buildMapBase(): PaneMapBase {
  if (cached) return cached
  const topology = world as unknown as Topology<{ countries: GeometryCollection }>
  const collection = feature(topology, topology.objects.countries) as FeatureCollection<Geometry>
  const land = collection.features.filter((item) => String(item.id) !== '010') // 不画南极洲
  const width = MAP_COLUMNS * SUPERSAMPLE
  const projection = geoNaturalEarth1().fitWidth(width, { type: 'Sphere' })
  const top = projection([0, NORTH])![1], bottom = projection([0, SOUTH])![1]
  const rows = Math.round((bottom - top) / SUPERSAMPLE)
  const [tx, ty] = projection.translate()
  projection.translate([tx, ty - top])
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = rows * SUPERSAMPLE
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = '#000'
  context.beginPath()
  geoPath(projection, context)({ type: 'FeatureCollection', features: land } as FeatureCollection<Geometry>)
  context.fill()
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
  const coverage = new Float32Array(MAP_COLUMNS * rows), longitude = new Float32Array(MAP_COLUMNS * rows), latitude = new Float32Array(MAP_COLUMNS * rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < MAP_COLUMNS; column++) {
      let sum = 0
      for (let y = 0; y < SUPERSAMPLE; y++) for (let x = 0; x < SUPERSAMPLE; x++) sum += pixels[((row * SUPERSAMPLE + y) * width + column * SUPERSAMPLE + x) * 4 + 3]
      const cell = row * MAP_COLUMNS + column
      coverage[cell] = sum / (255 * SUPERSAMPLE * SUPERSAMPLE)
      const point = projection.invert?.([(column + 0.5) * SUPERSAMPLE, (row + 0.5) * SUPERSAMPLE])
      longitude[cell] = point ? point[0] : NaN
      latitude[cell] = point ? point[1] : NaN
    }
  }
  const centroids = new Map<string, [number, number]>()
  for (const item of land as Feature<Geometry>[]) {
    const code = countries.numericToAlpha2(String(item.id))
    if (code) centroids.set(code, geoCentroid(item))
  }
  for (const [code, point] of Object.entries(FIXED_POINTS)) centroids.set(code, point)
  cached = {
    columns: MAP_COLUMNS, rows, coverage, longitude, latitude,
    locate: (code) => {
      const point = centroids.get(code.toUpperCase())
      const projected = point && projection(point)
      return projected ? [projected[0] / SUPERSAMPLE, projected[1] / SUPERSAMPLE] : undefined
    },
  }
  return cached
}
