// 星图地球用的世界轮廓。上游从 DStatus 的地图模块取，这里换成本站已有的 world-atlas 110m 底图，
// 整理成同样的形状（国家代码 + 多面经纬度）。随地球组件按需加载，不进主题的首包。
import { geoCentroid } from 'd3-geo'
import countries from 'i18n-iso-countries'
import { feature } from 'topojson-client'
import world from 'world-atlas/countries-110m.json'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import type { GeometryCollection, Topology } from 'topojson-specification'

export type MapCoordinate = [number, number]
/** 一国多面几何：面 → 环（首环外轮廓，其余孔洞）→ 点 */
export interface MapGeometry { code: string; polygons: MapCoordinate[][][] }
export interface MapOutline { countries: MapGeometry[] }
export interface CosmosMapModule {
  outline(): Promise<MapOutline>
  /** 国家代码 → 标记位置的经纬度 */
  anchor(code: string): MapCoordinate | null
  /** 全纬度线性投影（上游的 2D 星图用；本站只开 3D 地球，留着让移植来的代码保持原样） */
  project(lon: number, lat: number, width: number, height: number): [number, number]
}

// 110m 底图里没有的小地区，以及质心被海外领地带偏的国家：直接给机房常在的位置
const FIXED_POINTS: Record<string, MapCoordinate> = {
  HK: [114.17, 22.32], MO: [113.54, 22.2], SG: [103.82, 1.35], BH: [50.55, 26.07], MT: [14.4, 35.9], MU: [57.55, -20.2],
  US: [-98, 39], CA: [-96, 51], RU: [45, 56], FR: [2.5, 46.6], NO: [9.5, 61], NL: [5.3, 52.2], GB: [-1.6, 52.8],
  CN: [106, 34], JP: [138, 36.2], ID: [110, -7], MY: [102, 4], NZ: [174, -41], CL: [-71, -33.5], AU: [134, -25],
}

let cached: { outline: MapOutline; anchors: Map<string, MapCoordinate> } | undefined

function build() {
  if (cached) return cached
  const topology = world as unknown as Topology<{ countries: GeometryCollection }>
  const collection = feature(topology, topology.objects.countries) as FeatureCollection<Geometry>
  const anchors = new Map<string, MapCoordinate>()
  const list: MapGeometry[] = []
  for (const item of collection.features as Feature<Geometry>[]) {
    const code = countries.numericToAlpha2(String(item.id))
    if (!code) continue
    const geometry = item.geometry
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []
    if (!polygons.length) continue
    list.push({ code, polygons: polygons as MapCoordinate[][][] })
    anchors.set(code, geoCentroid(item) as MapCoordinate)
  }
  for (const [code, point] of Object.entries(FIXED_POINTS)) anchors.set(code, point)
  cached = { outline: { countries: list }, anchors }
  return cached
}

export const cosmosMap: CosmosMapModule = {
  outline: async () => build().outline,
  anchor: (code) => build().anchors.get(code.toUpperCase()) ?? null,
  project: (lon, lat, width, height) => [(lon + 180) / 360 * width, (90 - lat) / 180 * height],
}
