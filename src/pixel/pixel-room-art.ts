/**
 * 像素机房物语 · 2:1 等距无门实色机房 + 地板地标镶嵌像素画 + 量子传送中转台 + 负载变色机柜
 * - 全图 0 扇墙门: 两面实色后墙 100% 完整,均可用于紧挨并排摆放服务器机柜
 * - 地区地标建筑像素画镶嵌于机房中央等距地板上(维港中银 / 富士山东京塔 / 金沙酒店 / 金门大桥 / 勃兰登堡门 / 大本钟等)
 * - 支持任意等距砖格尺寸 (tilesLeft × tilesRight) 自动延长扩容
 * - 菱形光纤中转台 + 发光紫青量子传送光环(跨行瞬移,零跨行长连线)
 * - 单机 5 档负载 LED 色阶统一驱动机柜指示灯与外置折线标签配色
 */

export type ContinentId =
  | 'asia'
  | 'europe'
  | 'north_america'
  | 'oceania'
  | 'south_america'
  | 'africa'

export type LandmarkId =
  | 'hk_boc'
  | 'jp_fuji_tower'
  | 'sg_mbs'
  | 'us_golden_gate'
  | 'de_brandenburg'
  | 'gb_big_ben'
  | 'tw_101'
  | 'kr_seoul_tower'
  | 'fr_eiffel'
  | 'au_opera'
  | 'generic_skyline'

export interface RegionCardTheme {
  styleNameZh: string
  styleNameEn: string
  accentHex: string
  cardBg: string
  cardBorder: string
  cardShadow: string
  badgeBg: string
}

export interface RegionTheme {
  id: string
  continent: ContinentId
  wallLeft: string
  wallRight: string
  wallTop: string
  wallInnerStroke: string
  skirting: string
  floorBase: string
  floorAlt: string
  floorGrid: string
  slabLeft: string
  slabRight: string
  lightRgb: string
  bulbColor: string
  texture: 'wood' | 'stone' | 'brick' | 'tile' | 'shoji' | 'garden'
  landmark: LandmarkId
  card: RegionCardTheme
}

export const ISO_TILE_W = 28
export const ISO_TILE_H = 14
export const ISO_WALL_THICKNESS = 7
export const ISO_SLAB_H = 26

export interface IsoRoomCorners {
  B: { x: number; y: number }
  L: { x: number; y: number }
  R: { x: number; y: number }
  F: { x: number; y: number }
  dL: { x: number; y: number }
  dR: { x: number; y: number }
}

export function getIsoRoomCorners(
  cx: number,
  cy: number,
  tilesLeft: number,
  tilesRight: number
): IsoRoomCorners {
  const dL = { x: -tilesLeft * ISO_TILE_W, y: tilesLeft * ISO_TILE_H }
  const dR = { x: tilesRight * ISO_TILE_W, y: tilesRight * ISO_TILE_H }
  const B = {
    x: cx - (dL.x + dR.x) / 2,
    y: cy - (dL.y + dR.y) / 2,
  }
  const L = { x: B.x + dL.x, y: B.y + dL.y }
  const R = { x: B.x + dR.x, y: B.y + dR.y }
  const F = { x: B.x + dL.x + dR.x, y: B.y + dL.y + dR.y }
  return { B, L, R, F, dL, dR }
}

export function isPointInIsoRoom(
  wx: number,
  wy: number,
  cx: number,
  cy: number,
  tilesLeft: number,
  tilesRight: number,
  pad = 0.08
): boolean {
  const { B, dL, dR } = getIsoRoomCorners(cx, cy, tilesLeft, tilesRight)
  const px = wx - B.x
  const py = wy - B.y
  const det = dL.x * dR.y - dL.y * dR.x
  if (Math.abs(det) < 1e-5) return false
  const alpha = (px * dR.y - py * dR.x) / det
  const beta = (dL.x * py - dL.y * px) / det
  return alpha >= -pad && alpha <= 1 + pad && beta >= -pad && beta <= 1 + pad
}

/** 单机 5 档负载配色(供机柜 LED 光点与外置折线标签共用) */
export function getRackLoadPalette(
  loadPct: number,
  status: 'healthy' | 'fast' | 'overload' | 'offline'
) {
  if (status === 'offline') {
    return { on: '#94a3b8', alt: '#64748b', dim: '#334155', pwr: '#64748b', rate: 0 }
  }
  const load = Math.max(0, Math.min(100, loadPct))
  if (status === 'overload' || load >= 90) {
    return { on: '#ef4444', alt: '#fb7185', dim: '#7f1d1d', pwr: '#f87171', rate: 13 }
  }
  if (load >= 75) {
    return { on: '#fb923c', alt: '#f97316', dim: '#7c2d12', pwr: '#fdba74', rate: 10.5 }
  }
  if (load >= 55) {
    return { on: '#facc15', alt: '#fbbf24', dim: '#713f12', pwr: '#fde047', rate: 7.5 }
  }
  if (load >= 35) {
    return { on: '#38bdf8', alt: '#22d3ee', dim: '#0c4a6e', pwr: '#7dd3fc', rate: 5.2 }
  }
  return { on: '#4ade80', alt: '#22c55e', dim: '#14532d', pwr: '#86efac', rate: 3.0 }
}

const ASIA_CODES = new Set([
  'HK', 'TW', 'MO', 'CN', 'JP', 'KR', 'SG', 'VN', 'TH', 'MY', 'PH', 'ID',
  'IN', 'PK', 'BD', 'LK', 'KH', 'LA', 'MM', 'MN', 'KZ', 'UZ', 'AE', 'SA',
  'QA', 'KW', 'BH', 'OM', 'IL', 'JO', 'TR', 'GE', 'AM', 'AZ',
])
const EUROPE_CODES = new Set([
  'DE', 'GB', 'UK', 'FR', 'NL', 'IT', 'ES', 'PT', 'BE', 'LU', 'CH', 'AT',
  'SE', 'NO', 'FI', 'DK', 'IS', 'IE', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG',
  'GR', 'HR', 'SI', 'RS', 'UA', 'BY', 'RU', 'EE', 'LV', 'LT', 'MD', 'CY', 'MT',
])
const NORTH_AMERICA_CODES = new Set(['US', 'CA', 'MX', 'PR', 'CR', 'PA', 'GT'])
const OCEANIA_CODES = new Set(['AU', 'NZ', 'FJ', 'PG', 'GU'])
const SOUTH_AMERICA_CODES = new Set(['BR', 'AR', 'CL', 'CO', 'PE', 'VE', 'EC', 'UY'])
const AFRICA_CODES = new Set(['ZA', 'EG', 'NG', 'KE', 'MA', 'TN', 'DZ', 'GH'])

/** 按大洲 + 洲内地理就近顺序排序权重(相近机房自动排到一起) */
const GEO_PROXIMITY_ORDER = [
  // 亚洲: 东亚 -> 东南亚 -> 南亚 -> 西亚
  'CN', 'HK', 'MO', 'TW', 'JP', 'KR',
  'SG', 'MY', 'VN', 'TH', 'PH', 'ID', 'KH', 'LA', 'MM',
  'IN', 'PK', 'BD', 'LK', 'KZ', 'UZ', 'AE', 'SA', 'QA', 'IL', 'TR',
  // 大洋洲
  'AU', 'NZ', 'FJ', 'GU',
  // 欧洲: 西欧 -> 中欧 -> 南欧 -> 北欧 -> 东欧
  'GB', 'UK', 'IE', 'FR', 'BE', 'NL', 'LU',
  'DE', 'CH', 'AT', 'IT', 'ES', 'PT', 'GR',
  'DK', 'SE', 'NO', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU', 'RO', 'UA', 'RU',
  // 北美洲
  'US', 'CA', 'MX', 'PR',
  // 南美洲
  'BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY',
  // 非洲
  'ZA', 'EG', 'MA', 'KE', 'NG', 'GH',
]

const CONTINENT_BASE_RANK: Record<ContinentId, number> = {
  asia: 100,
  oceania: 200,
  europe: 300,
  north_america: 400,
  south_america: 500,
  africa: 600,
}

export function getRegionGeoRank(regionCode: string): number {
  const c = regionCode.toUpperCase()
  const exactIdx = GEO_PROXIMITY_ORDER.indexOf(c)
  const base = CONTINENT_BASE_RANK[resolveContinent(c)]
  return base + (exactIdx >= 0 ? exactIdx : GEO_PROXIMITY_ORDER.length)
}

export function resolveContinent(regionCode: string): ContinentId {
  const c = regionCode.toUpperCase()
  if (ASIA_CODES.has(c)) return 'asia'
  if (EUROPE_CODES.has(c)) return 'europe'
  if (NORTH_AMERICA_CODES.has(c)) return 'north_america'
  if (OCEANIA_CODES.has(c)) return 'oceania'
  if (SOUTH_AMERICA_CODES.has(c)) return 'south_america'
  if (AFRICA_CODES.has(c)) return 'africa'
  return 'asia'
}

const REGION_THEMES: Record<string, RegionTheme> = {
  HK: {
    id: 'HK',
    continent: 'asia',
    wallLeft: '#a87b51',
    wallRight: '#87603e',
    wallTop: '#cfa174',
    wallInnerStroke: '#4d3520',
    skirting: '#614329',
    floorBase: '#dbbe96',
    floorAlt: '#cfaf86',
    floorGrid: 'rgba(107, 74, 42, 0.34)',
    slabLeft: '#593e27',
    slabRight: '#3f2b1b',
    lightRgb: '253, 214, 110',
    bulbColor: '#fef08a',
    texture: 'wood',
    landmark: 'hk_boc',
    card: {
      styleNameZh: '港风霓虹暖阁',
      styleNameEn: 'HK Neon Lounge',
      accentHex: '#fbbf24',
      cardBg: 'linear-gradient(155deg, rgba(44, 30, 18, 0.95), rgba(22, 16, 14, 0.96))',
      cardBorder: 'rgba(251, 191, 36, 0.48)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(251, 191, 36, 0.18)',
      badgeBg: 'rgba(251, 191, 36, 0.16)',
    },
  },
  JP: {
    id: 'JP',
    continent: 'asia',
    wallLeft: '#5c948c',
    wallRight: '#477871',
    wallTop: '#83bab2',
    wallInnerStroke: '#254742',
    skirting: '#335e58',
    floorBase: '#9dc4b2',
    floorAlt: '#90b8a6',
    floorGrid: 'rgba(38, 77, 68, 0.30)',
    slabLeft: '#2f544e',
    slabRight: '#213d38',
    lightRgb: '249, 198, 220',
    bulbColor: '#fbcfe8',
    texture: 'shoji',
    landmark: 'jp_fuji_tower',
    card: {
      styleNameZh: '和风樱花竹室',
      styleNameEn: 'Tokyo Sakura Studio',
      accentHex: '#f472b6',
      cardBg: 'linear-gradient(155deg, rgba(20, 42, 40, 0.95), rgba(17, 25, 31, 0.96))',
      cardBorder: 'rgba(244, 114, 182, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(244, 114, 182, 0.18)',
      badgeBg: 'rgba(244, 114, 182, 0.16)',
    },
  },
  SG: {
    id: 'SG',
    continent: 'asia',
    wallLeft: '#3f7d65',
    wallRight: '#306350',
    wallTop: '#64a88e',
    wallInnerStroke: '#1a3d30',
    skirting: '#244f3f',
    floorBase: '#72a891',
    floorAlt: '#669c85',
    floorGrid: 'rgba(26, 66, 50, 0.32)',
    slabLeft: '#244a3b',
    slabRight: '#183329',
    lightRgb: '110, 231, 183',
    bulbColor: '#a7f3d0',
    texture: 'garden',
    landmark: 'sg_mbs',
    card: {
      styleNameZh: '狮城翡翠花园',
      styleNameEn: 'SG Emerald Garden',
      accentHex: '#34d399',
      cardBg: 'linear-gradient(155deg, rgba(14, 40, 31, 0.95), rgba(11, 23, 21, 0.96))',
      cardBorder: 'rgba(52, 211, 153, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(16, 185, 129, 0.2)',
      badgeBg: 'rgba(52, 211, 153, 0.16)',
    },
  },
  US: {
    id: 'US',
    continent: 'north_america',
    wallLeft: '#8f5258',
    wallRight: '#703e44',
    wallTop: '#b5747a',
    wallInnerStroke: '#3d1e22',
    skirting: '#4f292d',
    floorBase: '#997a7e',
    floorAlt: '#8c6e72',
    floorGrid: 'rgba(61, 32, 36, 0.36)',
    slabLeft: '#472a2e',
    slabRight: '#301c1f',
    lightRgb: '253, 178, 108',
    bulbColor: '#fed7aa',
    texture: 'brick',
    landmark: 'us_golden_gate',
    card: {
      styleNameZh: '美式工业红砖',
      styleNameEn: 'US Industrial Loft',
      accentHex: '#fb923c',
      cardBg: 'linear-gradient(155deg, rgba(46, 22, 26, 0.95), rgba(22, 14, 18, 0.96))',
      cardBorder: 'rgba(251, 146, 60, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(249, 115, 22, 0.2)',
      badgeBg: 'rgba(251, 146, 60, 0.16)',
    },
  },
  DE: {
    id: 'DE',
    continent: 'europe',
    wallLeft: '#476287',
    wallRight: '#354b69',
    wallTop: '#6d8cb5',
    wallInnerStroke: '#1b2b42',
    skirting: '#243854',
    floorBase: '#637ea3',
    floorAlt: '#587296',
    floorGrid: 'rgba(24, 42, 68, 0.36)',
    slabLeft: '#253752',
    slabRight: '#182538',
    lightRgb: '125, 211, 252',
    bulbColor: '#bae6fd',
    texture: 'stone',
    landmark: 'de_brandenburg',
    card: {
      styleNameZh: '德式精密钢蓝',
      styleNameEn: 'DE Precision Lab',
      accentHex: '#38bdf8',
      cardBg: 'linear-gradient(155deg, rgba(16, 30, 52, 0.95), rgba(11, 19, 34, 0.96))',
      cardBorder: 'rgba(56, 189, 248, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(56, 189, 248, 0.2)',
      badgeBg: 'rgba(56, 189, 248, 0.16)',
    },
  },
  GB: {
    id: 'GB',
    continent: 'europe',
    wallLeft: '#4a5f58',
    wallRight: '#384a44',
    wallTop: '#6e877e',
    wallInnerStroke: '#1d2925',
    skirting: '#293833',
    floorBase: '#6f827b',
    floorAlt: '#64756f',
    floorGrid: 'rgba(28, 41, 37, 0.36)',
    slabLeft: '#2a3834',
    slabRight: '#1c2623',
    lightRgb: '253, 230, 138',
    bulbColor: '#fde68a',
    texture: 'stone',
    landmark: 'gb_big_ben',
    card: {
      styleNameZh: '英伦复古墨绿',
      styleNameEn: 'London Heritage',
      accentHex: '#a7f3d0',
      cardBg: 'linear-gradient(155deg, rgba(22, 34, 32, 0.95), rgba(14, 20, 22, 0.96))',
      cardBorder: 'rgba(167, 243, 208, 0.44)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 20px rgba(52, 211, 153, 0.16)',
      badgeBg: 'rgba(167, 243, 208, 0.14)',
    },
  },
  KR: {
    id: 'KR',
    continent: 'asia',
    wallLeft: '#766b9c',
    wallRight: '#5c527d',
    wallTop: '#9c91c4',
    wallInnerStroke: '#30294a',
    skirting: '#3f375e',
    floorBase: '#a399c4',
    floorAlt: '#958ab8',
    floorGrid: 'rgba(54, 44, 87, 0.30)',
    slabLeft: '#3c3459',
    slabRight: '#292340',
    lightRgb: '216, 180, 254',
    bulbColor: '#e9d5ff',
    texture: 'tile',
    landmark: 'kr_seoul_tower',
    card: {
      styleNameZh: '首尔星夜霓虹',
      styleNameEn: 'Seoul Lavender',
      accentHex: '#c084fc',
      cardBg: 'linear-gradient(155deg, rgba(33, 25, 52, 0.95), rgba(17, 15, 30, 0.96))',
      cardBorder: 'rgba(192, 132, 252, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(192, 132, 252, 0.2)',
      badgeBg: 'rgba(192, 132, 252, 0.16)',
    },
  },
  TW: {
    id: 'TW',
    continent: 'asia',
    wallLeft: '#a66b56',
    wallRight: '#855240',
    wallTop: '#cc8f78',
    wallInnerStroke: '#4a291e',
    skirting: '#5e3527',
    floorBase: '#d4a68e',
    floorAlt: '#c79981',
    floorGrid: 'rgba(94, 52, 36, 0.34)',
    slabLeft: '#543125',
    slabRight: '#3b2118',
    lightRgb: '253, 186, 116',
    bulbColor: '#fed7aa',
    texture: 'wood',
    landmark: 'tw_101',
    card: {
      styleNameZh: '台式暖红木阁',
      styleNameEn: 'TW Lantern Loft',
      accentHex: '#f87171',
      cardBg: 'linear-gradient(155deg, rgba(46, 24, 22, 0.95), rgba(22, 14, 16, 0.96))',
      cardBorder: 'rgba(248, 113, 113, 0.48)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(248, 113, 113, 0.18)',
      badgeBg: 'rgba(248, 113, 113, 0.16)',
    },
  },
  FR: {
    id: 'FR',
    continent: 'europe',
    wallLeft: '#5e6f8c',
    wallRight: '#495870',
    wallTop: '#8598b8',
    wallInnerStroke: '#253042',
    skirting: '#334057',
    floorBase: '#8798b3',
    floorAlt: '#7a8ba6',
    floorGrid: 'rgba(34, 46, 66, 0.34)',
    slabLeft: '#303c52',
    slabRight: '#212a3b',
    lightRgb: '254, 240, 138',
    bulbColor: '#fef08a',
    texture: 'stone',
    landmark: 'fr_eiffel',
    card: {
      styleNameZh: '巴黎铁塔暮蓝',
      styleNameEn: 'Paris Twilight',
      accentHex: '#fde047',
      cardBg: 'linear-gradient(155deg, rgba(26, 32, 52, 0.95), rgba(14, 18, 30, 0.96))',
      cardBorder: 'rgba(253, 224, 71, 0.45)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(253, 224, 71, 0.16)',
      badgeBg: 'rgba(253, 224, 71, 0.15)',
    },
  },
  AU: {
    id: 'AU',
    continent: 'oceania',
    wallLeft: '#46879c',
    wallRight: '#346b7d',
    wallTop: '#6cb3c9',
    wallInnerStroke: '#1b3e4a',
    skirting: '#245161',
    floorBase: '#72b1c2',
    floorAlt: '#65a3b5',
    floorGrid: 'rgba(26, 68, 82, 0.32)',
    slabLeft: '#264d59',
    slabRight: '#1a3640',
    lightRgb: '165, 243, 252',
    bulbColor: '#cffafe',
    texture: 'tile',
    landmark: 'au_opera',
    card: {
      styleNameZh: '悉尼海岸晴蓝',
      styleNameEn: 'Sydney Coastal',
      accentHex: '#22d3ee',
      cardBg: 'linear-gradient(155deg, rgba(14, 38, 48, 0.95), rgba(11, 22, 30, 0.96))',
      cardBorder: 'rgba(34, 211, 238, 0.5)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(34, 211, 238, 0.2)',
      badgeBg: 'rgba(34, 211, 238, 0.16)',
    },
  },
}

const CONTINENT_FALLBACK: Record<ContinentId, RegionTheme> = {
  asia: REGION_THEMES.HK,
  europe: REGION_THEMES.DE,
  north_america: REGION_THEMES.US,
  oceania: REGION_THEMES.AU,
  south_america: {
    id: 'SA',
    continent: 'south_america',
    wallLeft: '#94734d',
    wallRight: '#755939',
    wallTop: '#ba9870',
    wallInnerStroke: '#45321c',
    skirting: '#594226',
    floorBase: '#bfa075',
    floorAlt: '#b39469',
    floorGrid: 'rgba(84, 60, 32, 0.34)',
    slabLeft: '#4f3b23',
    slabRight: '#382918',
    lightRgb: '250, 204, 21',
    bulbColor: '#fef08a',
    texture: 'wood',
    landmark: 'generic_skyline',
    card: {
      styleNameZh: '南美暖阳赤陶',
      styleNameEn: 'South America Sun',
      accentHex: '#facc15',
      cardBg: 'linear-gradient(155deg, rgba(44, 34, 18, 0.95), rgba(22, 18, 13, 0.96))',
      cardBorder: 'rgba(250, 204, 21, 0.48)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(250, 204, 21, 0.18)',
      badgeBg: 'rgba(250, 204, 21, 0.16)',
    },
  },
  africa: {
    id: 'AF',
    continent: 'africa',
    wallLeft: '#a18253',
    wallRight: '#80653e',
    wallTop: '#c7a775',
    wallInnerStroke: '#4a381e',
    skirting: '#5e4827',
    floorBase: '#cfb380',
    floorAlt: '#c2a572',
    floorGrid: 'rgba(92, 68, 34, 0.34)',
    slabLeft: '#544126',
    slabRight: '#3b2d19',
    lightRgb: '252, 211, 77',
    bulbColor: '#fde68a',
    texture: 'brick',
    landmark: 'generic_skyline',
    card: {
      styleNameZh: '撒哈拉砂岩金',
      styleNameEn: 'Sahara Sandstone',
      accentHex: '#f59e0b',
      cardBg: 'linear-gradient(155deg, rgba(44, 32, 16, 0.95), rgba(22, 17, 12, 0.96))',
      cardBorder: 'rgba(245, 158, 11, 0.48)',
      cardShadow: '0 18px 44px rgba(0,0,0,0.58), 0 0 24px rgba(245, 158, 11, 0.18)',
      badgeBg: 'rgba(245, 158, 11, 0.16)',
    },
  },
}

const OFFLINE_WALL = {
  wallLeft: '#353c4a',
  wallRight: '#292f3b',
  wallTop: '#4c5466',
  wallInnerStroke: '#161a22',
  skirting: '#20252e',
  floorBase: '#3e4656',
  floorAlt: '#363d4c',
  floorGrid: 'rgba(18, 22, 30, 0.40)',
  slabLeft: '#222732',
  slabRight: '#171b23',
  lightRgb: '100, 116, 139',
  bulbColor: '#475569',
}

export function getRegionTheme(regionCode: string): RegionTheme {
  const c = regionCode.toUpperCase()
  if (c === 'UK') return REGION_THEMES.GB
  if (REGION_THEMES[c]) return REGION_THEMES[c]
  return CONTINENT_FALLBACK[resolveContinent(c)]
}

function wallPtL(c: IsoRoomCorners, wallH: number, u: number, v: number) {
  return {
    x: c.L.x + (c.B.x - c.L.x) * u,
    y: c.L.y + (c.B.y - c.L.y) * u - v * wallH,
  }
}

function wallPtR(c: IsoRoomCorners, wallH: number, u: number, v: number) {
  return {
    x: c.B.x + (c.R.x - c.B.x) * u,
    y: c.B.y + (c.R.y - c.B.y) * u - v * wallH,
  }
}

function drawQuad(
  ctx: CanvasRenderingContext2D,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  p4: { x: number; y: number },
  fill: string,
  stroke?: string,
  lineWidth = 1.2
) {
  ctx.beginPath()
  ctx.moveTo(p1.x, p1.y)
  ctx.lineTo(p2.x, p2.y)
  ctx.lineTo(p3.x, p3.y)
  ctx.lineTo(p4.x, p4.y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function drawWallPanel(
  ctx: CanvasRenderingContext2D,
  c: IsoRoomCorners,
  wallH: number,
  side: 'left' | 'right',
  u1: number,
  v1: number,
  u2: number,
  v2: number,
  fill: string,
  stroke = '#111827'
) {
  const pt = side === 'left' ? wallPtL : wallPtR
  drawQuad(
    ctx,
    pt(c, wallH, u1, v1),
    pt(c, wallH, u2, v1),
    pt(c, wallH, u2, v2),
    pt(c, wallH, u1, v2),
    fill,
    stroke,
    1.1
  )
}

function drawPixelPlant(ctx: CanvasRenderingContext2D, x: number, y: number, offline: boolean) {
  ctx.fillStyle = offline ? '#475569' : '#9a5233'
  ctx.strokeStyle = '#111827'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(x - 5.5, y - 7)
  ctx.lineTo(x + 5.5, y - 7)
  ctx.lineTo(x + 4, y)
  ctx.lineTo(x - 4, y)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = offline ? '#64748b' : '#b86843'
  ctx.fillRect(x - 6.5, y - 9, 13, 2.8)
  ctx.strokeRect(x - 6.5, y - 9, 13, 2.8)

  const leafDark = offline ? '#334155' : '#15803d'
  const leafLight = offline ? '#475569' : '#4ade80'
  for (const [lx, ly, lw, lh] of [
    [-6, -14, 4.5, 5.5],
    [1.5, -14, 4.5, 5.5],
    [-3.5, -18.5, 3.8, 8],
    [0, -19.5, 3.8, 9],
  ]) {
    ctx.fillStyle = leafDark
    ctx.fillRect(x + lx, y + ly, lw, lh)
    ctx.fillStyle = leafLight
    ctx.fillRect(x + lx + 1, y + ly + 1, Math.max(1, lw - 2), Math.max(1, lh - 3))
  }
}

function drawWallAC(
  ctx: CanvasRenderingContext2D,
  c: IsoRoomCorners,
  wallH: number,
  side: 'left' | 'right',
  u1: number,
  u2: number,
  offline: boolean
) {
  const pt = side === 'left' ? wallPtL : wallPtR
  drawWallPanel(ctx, c, wallH, side, u1, 0.74, u2, 0.91, offline ? '#64748b' : '#e2e8f0', '#0f172a')
  drawWallPanel(ctx, c, wallH, side, u1 + 0.015, 0.76, u2 - 0.015, 0.8, '#334155', '#0f172a')
  const led = pt(c, wallH, u2 - 0.04, 0.85)
  ctx.fillStyle = offline ? '#475569' : '#22c55e'
  ctx.fillRect(led.x - 1.5, led.y - 1.5, 3, 3)
}

/**
 * 机房中央「地板镶嵌式 2:1 等距像素地标建筑地毯/壁画」!
 * 腾出左右两面完整后墙来紧挨并排摆服务器机柜,同时让每个地区的标志性建筑在地板中央清晰展现!
 */
function drawFloorLandmarkMosaic(
  ctx: CanvasRenderingContext2D,
  c: IsoRoomCorners,
  landmark: LandmarkId,
  accentHex: string,
  offline: boolean,
  t: number
) {
  // 将画布平铺在机房地板偏前中央开阔区(绝不压到贴墙机柜,也完全不被墙遮挡!)
  // 地板等距归一化坐标: alpha ∈ [0.36, 0.84] (沿 dL 左前方向), beta ∈ [0.36, 0.84] (沿 dR 右前方向)
  // 画布内 (px, py) 映射: px ∈ [0,1] 从左角到右角(水平屏幕感), py ∈ [0,1] 从前底到后顶(直立画面感!)
  const aMin = 0.36
  const aMax = 0.84
  const bMin = 0.36
  const bMax = 0.84

  const floorPt = (alpha: number, beta: number) => ({
    x: c.B.x + alpha * c.dL.x + beta * c.dR.x,
    y: c.B.y + alpha * c.dL.y + beta * c.dR.y,
  })

  // 外框菱形地毯镶边
  const pad = 0.035
  const oTop = floorPt(aMin - pad, bMin - pad)
  const oRight = floorPt(aMin - pad, bMax + pad)
  const oBot = floorPt(aMax + pad, bMax + pad)
  const oLeft = floorPt(aMax + pad, bMin - pad)

  drawQuad(
    ctx,
    oTop,
    oRight,
    oBot,
    oLeft,
    offline ? '#252b38' : '#162033',
    offline ? '#475569' : accentHex,
    1.5
  )

  // 内画布四角(以屏幕直立视觉为正方向裁剪在菱形地毯框内!)
  const iTop = floorPt(aMin, bMin)
  const iRight = floorPt(aMin, bMax)
  const iBot = floorPt(aMax, bMax)
  const iLeft = floorPt(aMax, bMin)

  // 内画布轴对齐包围盒,便于画出最清晰易辨的像素地标图标,再由菱形 clip 完美裁进地板镶框!
  const minX = iLeft.x
  const maxX = iRight.x
  const minY = iTop.y
  const maxY = iBot.y
  const bw = maxX - minX
  const bh = maxY - minY
  const P = (px: number, py: number) => ({
    x: minX + bw * px,
    y: maxY - bh * py,
  })

  const rect = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
    const a = P(x1, y2)
    const b = P(x2, y1)
    ctx.fillStyle = fill
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
  }
  const poly = (pts: Array<[number, number]>, fill: string) => {
    ctx.beginPath()
    pts.forEach(([x, y], idx) => {
      const p = P(x, y)
      if (idx === 0) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    })
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
  }
  const seg = (x1: number, y1: number, x2: number, y2: number, stroke: string, w = 1.4) => {
    const a = P(x1, y1)
    const b = P(x2, y2)
    ctx.strokeStyle = stroke
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(iTop.x, iTop.y)
  ctx.lineTo(iRight.x, iRight.y)
  ctx.lineTo(iBot.x, iBot.y)
  ctx.lineTo(iLeft.x, iLeft.y)
  ctx.closePath()
  ctx.clip()

  if (landmark === 'hk_boc') {
    // 🇭🇰 维港 & 中银大厦地板镶嵌画
    rect(0, 0.3, 1, 1, offline ? '#111827' : '#0f1c3f')
    rect(0, 0, 1, 0.31, offline ? '#0b101d' : '#0b2847')
    rect(0.2, 0.3, 0.32, 0.58, '#1e293b')
    rect(0.68, 0.3, 0.8, 0.62, '#1e293b')
    poly([[0.4, 0.3], [0.6, 0.3], [0.6, 0.76], [0.5, 0.92], [0.4, 0.8]], '#1e3a5f')
    seg(0.5, 0.9, 0.5, 0.98, offline ? '#475569' : '#93c5fd', 1.2)
    if (!offline) {
      seg(0.41, 0.34, 0.59, 0.62, '#38bdf8', 1.3)
      seg(0.59, 0.34, 0.41, 0.62, '#38bdf8', 1.3)
      seg(0.41, 0.56, 0.59, 0.76, '#67e8f9', 1.2)
      seg(0.28, 0.2, 0.44, 0.2, '#f472b6', 1.5)
      seg(0.46, 0.14, 0.68, 0.14, '#fbbf24', 1.6)
    }
  } else if (landmark === 'jp_fuji_tower') {
    // 🇯🇵 富士山 + 红白东京塔 + 樱花
    rect(0, 0.45, 1, 1, offline ? '#1e293b' : '#bae6fd')
    rect(0, 0, 1, 0.46, offline ? '#141c2b' : '#7dd3fc')
    poly([[0.12, 0.24], [0.66, 0.24], [0.46, 0.76], [0.32, 0.76]], offline ? '#334155' : '#2563eb')
    poly([[0.32, 0.76], [0.46, 0.76], [0.51, 0.6], [0.42, 0.64], [0.39, 0.58], [0.34, 0.64], [0.27, 0.6]], offline ? '#64748b' : '#f8fafc')
    poly([[0.64, 0.2], [0.8, 0.2], [0.74, 0.86], [0.7, 0.86]], offline ? '#475569' : '#ef4444')
    rect(0.68, 0.46, 0.76, 0.54, offline ? '#64748b' : '#f8fafc')
    if (!offline) {
      for (const [sx, sy] of [[0.24, 0.74], [0.58, 0.82]]) {
        const sp = P(sx, sy)
        ctx.fillStyle = '#f472b6'
        ctx.fillRect(sp.x - 1.8, sp.y - 1.8, 3.6, 3.6)
      }
    }
  } else if (landmark === 'sg_mbs') {
    // 🇸🇬 新加坡滨海湾金沙酒店三塔+船顶
    rect(0, 0.28, 1, 1, offline ? '#111827' : '#0c2238')
    rect(0, 0, 1, 0.29, offline ? '#0b101d' : '#082f49')
    for (const tx of [0.28, 0.45, 0.62]) {
      rect(tx, 0.28, tx + 0.1, 0.72, offline ? '#334155' : '#1e3a5f')
      if (!offline) seg(tx + 0.05, 0.32, tx + 0.05, 0.68, '#34d399', 1.4)
    }
    poly([[0.2, 0.71], [0.8, 0.71], [0.85, 0.8], [0.22, 0.78]], offline ? '#475569' : '#cbd5e1')
    if (!offline) seg(0.28, 0.18, 0.72, 0.18, '#34d399', 1.6)
  } else if (landmark === 'us_golden_gate') {
    // 🇺🇸 金门大桥日落
    rect(0, 0.56, 1, 1, offline ? '#1e293b' : '#f97316')
    rect(0, 0.26, 1, 0.57, offline ? '#172033' : '#fb923c')
    rect(0, 0, 1, 0.27, offline ? '#0f172a' : '#1e3a5f')
    if (!offline) {
      const sun = P(0.5, 0.54)
      ctx.fillStyle = '#fef08a'
      ctx.beginPath()
      ctx.arc(sun.x, sun.y, 4.5, 0, Math.PI * 2)
      ctx.fill()
    }
    const red = offline ? '#475569' : '#dc2626'
    rect(0.3, 0.24, 0.36, 0.82, red)
    rect(0.64, 0.24, 0.7, 0.82, red)
    rect(0.12, 0.38, 0.88, 0.45, red)
    const t1 = P(0.33, 0.8)
    const t2 = P(0.67, 0.8)
    const mid = P(0.5, 0.46)
    ctx.strokeStyle = red
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(P(0.12, 0.44).x, P(0.12, 0.44).y)
    ctx.lineTo(t1.x, t1.y)
    ctx.quadraticCurveTo(mid.x, mid.y, t2.x, t2.y)
    ctx.lineTo(P(0.88, 0.44).x, P(0.88, 0.44).y)
    ctx.stroke()
  } else if (landmark === 'de_brandenburg') {
    // 🇩🇪 勃兰登堡门
    rect(0, 0.26, 1, 1, offline ? '#111827' : '#1e3a5f')
    rect(0, 0, 1, 0.27, offline ? '#0f172a' : '#334155')
    const stone = offline ? '#475569' : '#cbd5e1'
    for (let i = 0; i < 5; i++) {
      const cx = 0.22 + i * 0.128
      rect(cx, 0.26, cx + 0.055, 0.66, stone)
    }
    rect(0.18, 0.66, 0.82, 0.78, stone)
    rect(0.38, 0.78, 0.62, 0.88, offline ? '#334155' : '#94a3b8')
    if (!offline) seg(0.22, 0.27, 0.78, 0.27, '#38bdf8', 1.4)
  } else if (landmark === 'gb_big_ben') {
    // 🇬🇧 伦敦大本钟
    rect(0, 0.22, 1, 1, offline ? '#111827' : '#1e293b')
    rect(0, 0, 1, 0.23, offline ? '#0b101d' : '#172554')
    rect(0.38, 0.22, 0.62, 0.72, offline ? '#3f4859' : '#a17c52')
    poly([[0.38, 0.72], [0.62, 0.72], [0.5, 0.94]], offline ? '#334155' : '#475569')
    const dial = P(0.5, 0.56)
    ctx.fillStyle = offline ? '#475569' : '#fef08a'
    ctx.beginPath()
    ctx.arc(dial.x, dial.y, 4.2, 0, Math.PI * 2)
    ctx.fill()
  } else if (landmark === 'tw_101') {
    rect(0, 0, 1, 1, offline ? '#111827' : '#2a1624')
    for (let i = 0; i < 4; i++) {
      const y1 = 0.16 + i * 0.17
      poly([[0.43, y1], [0.57, y1], [0.61, y1 + 0.15], [0.39, y1 + 0.15]], offline ? '#475569' : '#38bdf8')
    }
    seg(0.5, 0.84, 0.5, 0.95, '#fde047', 1.5)
  } else if (landmark === 'kr_seoul_tower') {
    rect(0, 0, 1, 1, offline ? '#111827' : '#2e1f47')
    poly([[0, 0], [1, 0], [0.55, 0.38], [0.35, 0.34]], offline ? '#1e293b' : '#1e3a3a')
    rect(0.47, 0.34, 0.53, 0.84, offline ? '#475569' : '#e2e8f0')
    rect(0.4, 0.62, 0.6, 0.72, offline ? '#64748b' : '#c084fc')
  } else if (landmark === 'fr_eiffel') {
    rect(0, 0, 1, 1, offline ? '#111827' : '#172554')
    poly([[0.32, 0.16], [0.68, 0.16], [0.53, 0.88], [0.47, 0.88]], offline ? '#475569' : '#f59e0b')
  } else if (landmark === 'au_opera') {
    rect(0, 0.34, 1, 1, offline ? '#1e293b' : '#38bdf8')
    rect(0, 0, 1, 0.35, offline ? '#0f172a' : '#0369a1')
    const sail = offline ? '#64748b' : '#f8fafc'
    poly([[0.18, 0.34], [0.48, 0.34], [0.28, 0.74]], sail)
    poly([[0.4, 0.34], [0.72, 0.34], [0.52, 0.82]], sail)
    poly([[0.64, 0.34], [0.88, 0.34], [0.74, 0.66]], sail)
  } else {
    rect(0, 0, 1, 1, offline ? '#111827' : '#1e293b')
    poly([[0.1, 0.1], [0.6, 0.1], [0.34, 0.7]], '#475569')
    poly([[0.42, 0.1], [0.9, 0.1], [0.66, 0.78]], '#64748b')
  }

  // 微微星光闪烁
  if (!offline && (landmark === 'hk_boc' || landmark === 'sg_mbs' || landmark === 'gb_big_ben')) {
    const st = P(0.32, 0.78)
    ctx.fillStyle = Math.sin(t * 2.5) > 0 ? '#fef08a' : '#93c5fd'
    ctx.fillRect(st.x - 1, st.y - 1, 2, 2)
  }

  ctx.restore()
}

function drawWallTexture(
  ctx: CanvasRenderingContext2D,
  c: IsoRoomCorners,
  wallH: number,
  tilesLeft: number,
  tilesRight: number,
  texture: RegionTheme['texture']
) {
  ctx.save()
  ctx.lineWidth = 1
  if (texture === 'wood' || texture === 'shoji') {
    ctx.strokeStyle =
      texture === 'shoji'
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(60, 38, 22, 0.16)'
    const lDivs = Math.max(4, tilesLeft + 1)
    for (let i = 1; i < lDivs; i++) {
      const u = i / lDivs
      const a = wallPtL(c, wallH, u, 0.1)
      const b = wallPtL(c, wallH, u, 0.96)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    const rDivs = Math.max(4, tilesRight + 1)
    for (let i = 1; i < rDivs; i++) {
      const u = i / rDivs
      const a = wallPtR(c, wallH, u, 0.1)
      const b = wallPtR(c, wallH, u, 0.96)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    if (texture === 'shoji') {
      for (const v of [0.35, 0.65]) {
        const a = wallPtL(c, wallH, 0.02, v)
        const b = wallPtL(c, wallH, 0.98, v)
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
    }
  } else if (texture === 'brick' || texture === 'stone') {
    ctx.strokeStyle =
      texture === 'brick'
        ? 'rgba(38, 16, 20, 0.24)'
        : 'rgba(18, 30, 48, 0.20)'
    const rows = texture === 'brick' ? [0.22, 0.38, 0.54, 0.7, 0.86] : [0.3, 0.58, 0.84]
    for (const v of rows) {
      const a = wallPtL(c, wallH, 0.02, v)
      const b = wallPtL(c, wallH, 0.98, v)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      const p1 = wallPtR(c, wallH, 0.02, v)
      const p2 = wallPtR(c, wallH, 0.98, v)
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.stroke()
    }
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    for (const v of [0.35, 0.68]) {
      const a = wallPtL(c, wallH, 0.02, v)
      const b = wallPtL(c, wallH, 0.98, v)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
  }
  ctx.restore()
}

/**
 * 绘制一间「0 墙门 + 地板地标像素画 + 地板3D侧边嵌入式LED(上下行/TCP·UDP) + 负载动态灯光」的等距像素机房
 */
export function drawPixelServerRoomShell(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number
    cy: number
    tilesLeft: number
    tilesRight: number
    wallH: number
    regionCode: string
    loadPct: number
    /** 地板左前侧边嵌入式 LED 文本(上下行网速) */
    slabLeftText?: string
    /** 地板右前侧边嵌入式 LED 文本(TCP/UDP 连接数) */
    slabRightText?: string
    hasIslandAisle?: boolean
    isLit: boolean
    hasAlert: boolean
    isAllOffline: boolean
    t: number
  }
) {
  const {
    cx,
    cy,
    tilesLeft,
    tilesRight,
    wallH,
    regionCode,
    loadPct,
    slabLeftText,
    slabRightText,
    hasIslandAisle = false,
    isLit,
    hasAlert,
    isAllOffline,
    t,
  } = opts
  const theme = getRegionTheme(regionCode)
  const p = isAllOffline ? OFFLINE_WALL : theme
  const c = getIsoRoomCorners(cx, cy, tilesLeft, tilesRight)
  const slabH = ISO_SLAB_H
  const wallThick = ISO_WALL_THICKNESS
  const spanHalfW = (c.R.x - c.L.x) / 2
  const spanHalfH = (c.F.y - c.B.y) / 2

  const clampedLoad = Math.max(0, Math.min(100, loadPct))
  const baseBrightness = isAllOffline
    ? 0
    : Math.min(1, 0.18 + (clampedLoad / 100) * 0.82)
  const brightness = isAllOffline
    ? 0
    : Math.min(1, baseBrightness + (isLit ? 0.12 : 0))

  // 1. 底部柔光投影
  ctx.save()
  ctx.fillStyle = isAllOffline
    ? 'rgba(2, 6, 23, 0.45)'
    : `rgba(${p.lightRgb}, ${(0.04 + brightness * 0.18).toFixed(3)})`
  ctx.beginPath()
  ctx.ellipse(cx, cy + slabH + 6, spanHalfW + 14, spanHalfH + 10, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 2. 3D 机房厚底板(26px, 下半嵌入防遮挡 LED 状态屏!)
  drawQuad(ctx, c.L, c.F, { x: c.F.x, y: c.F.y + slabH }, { x: c.L.x, y: c.L.y + slabH }, p.slabLeft, '#0b1020', 1.5)
  drawQuad(ctx, c.F, c.R, { x: c.R.x, y: c.R.y + slabH }, { x: c.F.x, y: c.F.y + slabH }, p.slabRight, '#0b1020', 1.5)

  // 2.5 地板 3D 侧边嵌入式 LED 电子屏(完整宽幅 0.06..0.94, 因为天桥图层已下调至机房之下,完全不被遮挡!)
  const drawSlabLed = (
    pStart: { x: number; y: number },
    pEnd: { x: number; y: number },
    text: string | undefined,
    borderCol: string,
    textCol: string
  ) => {
    if (!text) return
    const dx = pEnd.x - pStart.x
    const dy = pEnd.y - pStart.y
    const slope = dy / (dx || 1)
    const topOff = 6
    const botOff = slabH - 3
    const padF = 0.06
    const s1 = { x: pStart.x + dx * padF, y: pStart.y + dy * padF }
    const s2 = { x: pEnd.x - dx * padF, y: pEnd.y - dy * padF }
    drawQuad(
      ctx,
      { x: s1.x, y: s1.y + topOff },
      { x: s2.x, y: s2.y + topOff },
      { x: s2.x, y: s2.y + botOff },
      { x: s1.x, y: s1.y + botOff },
      'rgba(8, 13, 25, 0.94)',
      isAllOffline ? '#334155' : borderCol,
      1.1
    )

    const mx = (s1.x + s2.x) / 2
    const my = (s1.y + s2.y) / 2 + (topOff + botOff) / 2 + 0.5
    const maxW = Math.abs(s2.x - s1.x) - 8
    ctx.save()
    ctx.translate(mx, my)
    ctx.transform(1, slope, 0, 1, 0, 0)
    ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
    ctx.fillStyle = isAllOffline ? '#64748b' : textCol
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 0, 0, Math.max(44, maxW))
    ctx.restore()
  }

  // 左右两侧底板均使用完整宽幅嵌入式 LED 屏
  drawSlabLed(c.L, c.F, slabLeftText, 'rgba(52, 211, 153, 0.7)', '#6ee7b7')
  drawSlabLed(c.F, c.R, slabRightText, 'rgba(56, 189, 248, 0.7)', '#7dd3fc')

  // 3. 等距地板瓷砖
  for (let ix = 0; ix < tilesRight; ix++) {
    for (let iy = 0; iy < tilesLeft; iy++) {
      const tp = (gx: number, gy: number) => ({
        x: c.B.x + (gx / tilesRight) * c.dR.x + (gy / tilesLeft) * c.dL.x,
        y: c.B.y + (gx / tilesRight) * c.dR.y + (gy / tilesLeft) * c.dL.y,
      })
      const fill = (ix + iy) % 2 === 0 ? p.floorBase : p.floorAlt
      drawQuad(ctx, tp(ix, iy), tp(ix + 1, iy), tp(ix + 1, iy + 1), tp(ix, iy + 1), fill, p.floorGrid, 0.85)
    }
  }

  // 3.5 中央地板镶嵌地区地标像素建筑画!(腾出两面后墙满排摆机柜!)
  if (!hasIslandAisle) {
    drawFloorLandmarkMosaic(ctx, c, theme.landmark, theme.card.accentHex, isAllOffline, t)
  } else if (!isAllOffline) {
    const a1 = {
      x: c.B.x + 0.52 * c.dR.x + 0.16 * c.dL.x,
      y: c.B.y + 0.52 * c.dR.y + 0.16 * c.dL.y,
    }
    const a2 = {
      x: c.B.x + 0.52 * c.dR.x + 0.82 * c.dL.x,
      y: c.B.y + 0.52 * c.dR.y + 0.82 * c.dL.y,
    }
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(a1.x, a1.y)
    ctx.lineTo(a2.x, a2.y)
    ctx.stroke()
  }

  // 4. 100% 完整无门实色左后墙 + 实色右后墙 + 建筑材质纹理 + 立体厚墙顶檐
  drawQuad(ctx, c.L, c.B, { x: c.B.x, y: c.B.y - wallH }, { x: c.L.x, y: c.L.y - wallH }, p.wallLeft, '#0b1020', 1.5)
  drawQuad(ctx, c.B, c.R, { x: c.R.x, y: c.R.y - wallH }, { x: c.B.x, y: c.B.y - wallH }, p.wallRight, '#0b1020', 1.5)

  drawWallTexture(ctx, c, wallH, tilesLeft, tilesRight, theme.texture)

  drawWallPanel(ctx, c, wallH, 'left', 0, 0, 1, 0.1, p.skirting, p.wallInnerStroke)
  drawWallPanel(ctx, c, wallH, 'right', 0, 0, 1, 0.1, p.skirting, p.wallInnerStroke)

  drawQuad(ctx, { x: c.L.x - wallThick, y: c.L.y - wallH - wallThick * 0.5 }, { x: c.B.x, y: c.B.y - wallH - wallThick }, { x: c.B.x, y: c.B.y - wallH }, { x: c.L.x, y: c.L.y - wallH }, p.wallTop, '#0b1020', 1.3)
  drawQuad(ctx, { x: c.B.x, y: c.B.y - wallH - wallThick }, { x: c.R.x + wallThick, y: c.R.y - wallH - wallThick * 0.5 }, { x: c.R.x, y: c.R.y - wallH }, { x: c.B.x, y: c.B.y - wallH }, p.wallTop, '#0b1020', 1.3)
  drawQuad(ctx, { x: c.L.x - wallThick, y: c.L.y - wallH - wallThick * 0.5 }, { x: c.L.x, y: c.L.y - wallH }, { x: c.L.x, y: c.L.y + slabH }, { x: c.L.x - wallThick, y: c.L.y + slabH - wallThick * 0.5 }, p.slabLeft, '#0b1020', 1.3)
  drawQuad(ctx, { x: c.R.x, y: c.R.y - wallH }, { x: c.R.x + wallThick, y: c.R.y - wallH - wallThick * 0.5 }, { x: c.R.x + wallThick, y: c.R.y + slabH - wallThick * 0.5 }, { x: c.R.x, y: c.R.y + slabH }, p.slabRight, '#0b1020', 1.3)

  // 5. 墙顶高处壁挂空调(位于机柜上方 v ∈ [0.74, 0.91], 绝不与双墙机柜冲突!) + 角落盆栽 + 外机
  if (tilesLeft >= 6) {
    drawWallAC(ctx, c, wallH, 'left', 0.12, 0.36, isAllOffline)
    drawWallAC(ctx, c, wallH, 'left', 0.56, 0.8, isAllOffline)
  } else {
    drawWallAC(ctx, c, wallH, 'left', 0.28, 0.66, isAllOffline)
  }
  drawWallAC(ctx, c, wallH, 'right', 0.32, 0.72, isAllOffline)

  drawPixelPlant(ctx, c.L.x + 16, c.L.y - 1, isAllOffline)
  drawPixelPlant(ctx, c.R.x - 16, c.R.y - 1, isAllOffline)

  // 6. 负载驱动动态灯光亮度
  if (!isAllOffline && brightness < 0.6) {
    const dimAlpha = (0.6 - brightness) * 0.52
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(c.L.x, c.L.y - wallH)
    ctx.lineTo(c.B.x, c.B.y - wallH)
    ctx.lineTo(c.R.x, c.R.y - wallH)
    ctx.lineTo(c.R.x, c.R.y)
    ctx.lineTo(c.F.x, c.F.y)
    ctx.lineTo(c.L.x, c.L.y)
    ctx.closePath()
    ctx.fillStyle = `rgba(8, 12, 24, ${dimAlpha.toFixed(3)})`
    ctx.fill()
    ctx.restore()
  }

  const lamps =
    tilesLeft >= 6
      ? [
          { x: c.B.x, y: c.B.y - wallH + 16 },
          {
            x: c.B.x + c.dL.x * 0.52,
            y: c.B.y + c.dL.y * 0.52 - wallH + 16,
          },
        ]
      : [{ x: c.B.x, y: c.B.y - wallH + 16 }]

  ctx.save()
  for (const bulb of lamps) {
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(bulb.x, bulb.y - 12)
    ctx.lineTo(bulb.x, bulb.y)
    ctx.stroke()

    ctx.fillStyle = '#334155'
    ctx.beginPath()
    ctx.moveTo(bulb.x - 5.5, bulb.y)
    ctx.lineTo(bulb.x + 5.5, bulb.y)
    ctx.lineTo(bulb.x + 3, bulb.y - 3.5)
    ctx.lineTo(bulb.x - 3, bulb.y - 3.5)
    ctx.closePath()
    ctx.fill()

    if (!isAllOffline) {
      const glowR = 14 + brightness * 42
      const bulbGrad = ctx.createRadialGradient(bulb.x, bulb.y + 2, 1, bulb.x, bulb.y + 2, glowR)
      bulbGrad.addColorStop(0, `rgba(${p.lightRgb}, ${(0.35 + brightness * 0.6).toFixed(3)})`)
      bulbGrad.addColorStop(0.45, `rgba(${p.lightRgb}, ${(0.12 + brightness * 0.28).toFixed(3)})`)
      bulbGrad.addColorStop(1, `rgba(${p.lightRgb}, 0)`)
      ctx.fillStyle = bulbGrad
      ctx.beginPath()
      ctx.arc(bulb.x, bulb.y + 2, glowR, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = p.bulbColor
      ctx.beginPath()
      ctx.arc(bulb.x, bulb.y + 2, 2.5 + brightness * 1.3, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.fillStyle = '#475569'
      ctx.beginPath()
      ctx.arc(bulb.x, bulb.y + 2, 2.3, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  if (!isAllOffline) {
    ctx.beginPath()
    ctx.moveTo(c.B.x, c.B.y)
    ctx.lineTo(c.R.x, c.R.y)
    ctx.lineTo(c.F.x, c.F.y)
    ctx.lineTo(c.L.x, c.L.y)
    ctx.closePath()
    ctx.clip()

    const floorRadius = spanHalfW * (0.52 + brightness * 0.56)
    const floorGrad = ctx.createRadialGradient(cx, cy - 6, 6, cx, cy, floorRadius)
    floorGrad.addColorStop(0, `rgba(${p.lightRgb}, ${(0.08 + brightness * 0.36).toFixed(3)})`)
    floorGrad.addColorStop(0.65, `rgba(${p.lightRgb}, ${(0.03 + brightness * 0.14).toFixed(3)})`)
    floorGrad.addColorStop(1, `rgba(${p.lightRgb}, 0)`)
    ctx.fillStyle = floorGrad
    ctx.fillRect(c.L.x - 10, c.B.y - 10, spanHalfW * 2 + 20, spanHalfH * 2 + 20)

    if (hasAlert || clampedLoad >= 85) {
      const pulse = 0.13 + 0.1 * Math.sin(t * 5)
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse.toFixed(3)})`
      ctx.fillRect(c.L.x - 10, c.B.y - 10, spanHalfW * 2 + 20, spanHalfH * 2 + 20)
    }
  }
  ctx.restore()

  // 7. 地板发光描边
  if (!isAllOffline && (isLit || hasAlert || brightness >= 0.45)) {
    ctx.save()
    ctx.strokeStyle = hasAlert
      ? 'rgba(248, 113, 113, 0.85)'
      : isLit
        ? `rgba(${p.lightRgb}, 0.92)`
        : `rgba(${p.lightRgb}, ${(brightness * 0.52).toFixed(3)})`
    ctx.lineWidth = isLit || hasAlert ? 1.9 : 1.2
    ctx.beginPath()
    ctx.moveTo(c.B.x, c.B.y)
    ctx.lineTo(c.R.x, c.R.y)
    ctx.lineTo(c.F.x, c.F.y)
    ctx.lineTo(c.L.x, c.L.y)
    ctx.closePath()
    ctx.stroke()
    ctx.restore()
  }
}

/**
 * 绘制 2:1 等距菱形光纤中转节点台(支持紫色发光「量子传送光环」全网互通传送点 & 传送激活波纹!)
 */
export function drawJunctionHub(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    isTeleport: boolean
    t: number
    flash?: number
  }
) {
  const { x, y, isTeleport, t, flash = 0 } = opts
  const hw = isTeleport ? 24 : 21
  const hh = isTeleport ? 12 : 10.5
  const thick = 8

  ctx.save()
  // 底座柔光
  if (isTeleport) {
    const pulse = 0.22 + 0.14 * Math.sin(t * 4) + flash * 0.35
    ctx.fillStyle = `rgba(192, 132, 252, ${Math.min(0.75, pulse).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(x, y + 4, hw + 11 + flash * 8, hh + 7 + flash * 4, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // 3D 菱形平台侧厚
  drawQuad(ctx, { x: x - hw, y }, { x, y: y + hh }, { x, y: y + hh + thick }, { x: x - hw, y: y + thick }, '#1e293b', '#0b1020', 1.2)
  drawQuad(ctx, { x, y: y + hh }, { x: x + hw, y }, { x: x + hw, y: y + thick }, { x, y: y + hh + thick }, '#0f172a', '#0b1020', 1.2)

  // 平台顶面
  drawQuad(
    ctx,
    { x, y: y - hh },
    { x: x + hw, y },
    { x, y: y + hh },
    { x: x - hw, y },
    isTeleport ? (flash > 0.15 ? '#4c1d95' : '#2e1b4d') : '#334155',
    isTeleport ? (flash > 0.15 ? '#67e8f9' : '#c084fc') : '#38bdf8',
    1.5
  )

  if (isTeleport) {
    // 发光量子传送双环 + 上升光粒
    const ringPulse = 0.75 + 0.25 * Math.sin(t * 5)
    ctx.strokeStyle = `rgba(232, 121, 249, ${ringPulse.toFixed(2)})`
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(x, y, 13, 6.5, 0, 0, Math.PI * 2)
    ctx.stroke()

    ctx.fillStyle = flash > 0.1 ? '#ecfeff' : '#f5d0fe'
    ctx.beginPath()
    ctx.ellipse(x, y, 5.5 + flash * 2.5, 2.8 + flash * 1.2, 0, 0, Math.PI * 2)
    ctx.fill()

    // 角色量子传送瞬间扩散脉冲光环
    if (flash > 0.02) {
      const expand = 1 - flash
      ctx.strokeStyle = `rgba(103, 232, 249, ${(flash * 0.95).toFixed(2)})`
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.ellipse(x, y, 14 + expand * 20, 7 + expand * 10, 0, 0, Math.PI * 2)
      ctx.stroke()
    }

    // 3 颗垂直飘升的量子光点
    for (let i = 0; i < 3; i++) {
      const phase = (t * 1.1 + i * 0.33) % 1
      const px = x + Math.sin(t * 3 + i * 2.1) * 8
      const py = y - phase * 22
      ctx.fillStyle = `rgba(240, 171, 252, ${(1 - phase).toFixed(2)})`
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3)
    }
  } else {
    // 普通青色光纤节点核心
    ctx.fillStyle = '#22d3ee'
    ctx.strokeStyle = '#ecfeff'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.ellipse(x, y, 5, 2.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}

export function drawPixelCatwalkBridge(
  ctx: CanvasRenderingContext2D,
  opts: {
    x1: number
    y1: number
    x2: number
    y2: number
    speedBps: number
    index: number
    t: number
  }
) {
  const { x1, y1, x2, y2, speedBps, index, t } = opts
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const halfDeck = 13
  const nx = -uy * halfDeck
  const ny = ux * halfDeck
  const deckThick = 7
  const railH = 10

  ctx.save()

  const midX = (x1 + x2) / 2
  const midY = (y1 + y2) / 2
  ctx.strokeStyle = '#0ea5e9'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(x1 + dx * 0.2, y1 + dy * 0.2 + deckThick)
  ctx.quadraticCurveTo(midX, midY + deckThick + 18, x1 + dx * 0.8, y1 + dy * 0.8 + deckThick)
  ctx.stroke()

  drawQuad(ctx, { x: x1 + nx, y: y1 + ny }, { x: x2 + nx, y: y2 + ny }, { x: x2 + nx, y: y2 + ny + deckThick }, { x: x1 + nx, y: y1 + ny + deckThick }, '#1e293b', '#0b1020', 1.1)
  drawQuad(ctx, { x: x1 - nx, y: y1 - ny }, { x: x2 - nx, y: y2 - ny }, { x: x2 - nx, y: y2 - ny + deckThick }, { x: x1 - nx, y: y1 - ny + deckThick }, '#273449', '#0b1020', 1.1)
  drawQuad(ctx, { x: x1 - nx, y: y1 - ny }, { x: x2 - nx, y: y2 - ny }, { x: x2 + nx, y: y2 + ny }, { x: x1 + nx, y: y1 + ny }, '#334155', '#0f172a', 1.3)

  // 双车道发光光纤通道(并行往返双向流动!)
  const laneOff = 0.34
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)'
  ctx.lineWidth = 3.5
  for (const laneSign of [-1, 1]) {
    const ox = nx * laneOff * laneSign
    const oy = ny * laneOff * laneSign
    ctx.beginPath()
    ctx.moveTo(x1 + ox, y1 + oy)
    ctx.lineTo(x2 + ox, y2 + oy)
    ctx.stroke()
  }

  // 双向动态像素箭头: 车道 A 正向 >>> (青绿), 车道 B 反向 <<< (天青/暖金)
  const speedNorm = Math.min(1, speedBps / (60 * 1024 * 1024))
  const chevronCount = Math.max(2, Math.floor(len / 46))
  const flowSpeed = 0.24 + speedNorm * 0.26
  ctx.lineWidth = 1.7
  ctx.lineCap = 'round'

  for (const dir of [1, -1] as const) {
    const ox = nx * laneOff * dir
    const oy = ny * laneOff * dir
    ctx.strokeStyle = dir === 1 ? '#67e8f9' : '#34d399'
    for (let k = 0; k < chevronCount; k++) {
      const raw = (t * flowSpeed + index * 0.19 + (dir === -1 ? 0.5 : 0) + k / chevronCount) % 1
      const f = dir === 1 ? raw : 1 - raw
      if (f < 0.1 || f > 0.9) continue
      const px = x1 + dx * f + ox
      const py = y1 + dy * f + oy
      const tipX = px + ux * 4 * dir
      const tipY = py + uy * 4 * dir
      const wing1X = px - ux * 2.2 * dir + nx * 0.2
      const wing1Y = py - uy * 2.2 * dir + ny * 0.2
      const wing2X = px - ux * 2.2 * dir - nx * 0.2
      const wing2Y = py - uy * 2.2 * dir - ny * 0.2
      ctx.beginPath()
      ctx.moveTo(wing1X, wing1Y)
      ctx.lineTo(tipX, tipY)
      ctx.lineTo(wing2X, wing2Y)
      ctx.stroke()
    }
  }

  const postSteps = Math.max(2, Math.floor(len / 42))
  for (const sign of [-1, 1]) {
    const sx = nx * sign
    const sy = ny * sign
    ctx.strokeStyle = '#64748b'
    ctx.lineWidth = 1.3
    for (let i = 1; i < postSteps; i++) {
      const f = i / postSteps
      const bx = x1 + dx * f + sx
      const by = y1 + dy * f + sy
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.lineTo(bx, by - railH)
      ctx.stroke()
    }
    ctx.strokeStyle = '#94a3b8'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(x1 + sx, y1 + sy - railH)
    ctx.lineTo(x2 + sx, y2 + sy - railH)
    ctx.stroke()
  }

  ctx.restore()
}

type PixelRack = {
  wx: number
  wy: number
  wallSide: 'left' | 'right'
  status: 'healthy' | 'fast' | 'overload' | 'offline'
  loadPct: number
  serverIndex: number
}

export function drawPixelServerRacks(
  ctx: CanvasRenderingContext2D,
  racks: PixelRack[],
  selectedIndex: number | null | undefined,
  accent: string,
  t: number
) {
  // 光圈属于地板层，选中机柜和相邻机柜都要遮住它。
  const selected = selectedIndex == null
    ? undefined
    : racks.find((rack) => rack.serverIndex === selectedIndex)
  if (selected) {
    ctx.save()
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(selected.wx, selected.wy + 2, 22, 11, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  for (const rack of racks) drawPixelServerRack(ctx, rack, t)
}

function drawPixelServerRack(
  ctx: CanvasRenderingContext2D,
  rack: PixelRack,
  t: number
) {
  const { wx, wy, wallSide, status, loadPct, serverIndex: seed } = rack
  const rw = 16
  const rh = 8
  const h = 44

  const ledPalette = getRackLoadPalette(loadPct, status)

  const topColor =
    status === 'overload'
      ? '#b94a48'
      : status === 'offline'
        ? '#3f4859'
        : '#5a6c82'
  const frontColor =
    status === 'overload'
      ? '#5c2326'
      : status === 'offline'
        ? '#232936'
        : '#273244'
  const sideColor =
    status === 'overload'
      ? '#7c2f32'
      : status === 'offline'
        ? '#2e3545'
        : '#3b4a5e'

  ctx.save()

  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)'
  ctx.beginPath()
  ctx.moveTo(wx, wy - rh - 1)
  ctx.lineTo(wx + rw + 2, wy + 1)
  ctx.lineTo(wx, wy + rh + 3)
  ctx.lineTo(wx - rw - 2, wy + 1)
  ctx.closePath()
  ctx.fill()

  const pFront = { x: wx, y: wy + rh }
  const pLeft = { x: wx - rw, y: wy }
  const pRight = { x: wx + rw, y: wy }
  const pTopFront = { x: wx, y: wy + rh - h }
  const pTopLeft = { x: wx - rw, y: wy - h }
  const pTopRight = { x: wx + rw, y: wy - h }
  const pTopBack = { x: wx, y: wy - rh - h }

  const leftIsFront = wallSide === 'right'

  drawQuad(ctx, pLeft, pFront, pTopFront, pTopLeft, leftIsFront ? frontColor : sideColor, '#0b1020', 1.3)
  drawQuad(ctx, pFront, pRight, pTopRight, pTopFront, leftIsFront ? sideColor : frontColor, '#0b1020', 1.3)
  drawQuad(ctx, pTopBack, pTopRight, pTopFront, pTopLeft, topColor, '#0b1020', 1.3)

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)'
  ctx.lineWidth = 1.1
  for (let i = 1; i <= 3; i++) {
    const f = i / 4
    const a = {
      x: pTopBack.x + (pTopLeft.x - pTopBack.x) * f + 3,
      y: pTopBack.y + (pTopLeft.y - pTopBack.y) * f + 1.5,
    }
    const b = {
      x: pTopRight.x + (pTopFront.x - pTopRight.x) * f - 3,
      y: pTopRight.y + (pTopFront.y - pTopRight.y) * f - 1.5,
    }
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }

  const bladeCount = 5
  for (let b = 0; b < bladeCount; b++) {
    const vTop = 0.14 + b * 0.165
    const vBot = vTop + 0.12
    const lerpFace = (u: number, v: number) => {
      if (leftIsFront) {
        return {
          x: pLeft.x + (pFront.x - pLeft.x) * u,
          y: pTopLeft.y + (pTopFront.y - pTopLeft.y) * u + v * h,
        }
      }
      return {
        x: pFront.x + (pRight.x - pFront.x) * u,
        y: pTopFront.y + (pTopRight.y - pTopFront.y) * u + v * h,
      }
    }

    drawQuad(
      ctx,
      lerpFace(0.1, vTop),
      lerpFace(0.9, vTop),
      lerpFace(0.9, vBot),
      lerpFace(0.1, vBot),
      status === 'overload' ? '#3b1518' : '#141b28',
      '#0b1020',
      0.8
    )

    if (status !== 'offline') {
      for (let l = 0; l < 3; l++) {
        const lu = 0.24 + l * 0.18
        const lv = (vTop + vBot) * 0.5
        const pt = lerpFace(lu, lv)
        const on =
          Math.sin(t * ledPalette.rate + seed * 1.7 + b * 2.1 + l * 1.3) > -0.35
        ctx.fillStyle = on ? (l === 1 ? ledPalette.alt : ledPalette.on) : ledPalette.dim
        ctx.fillRect(pt.x - 1.25, pt.y - 1.25, 2.5, 2.5)
      }
      const pwr = lerpFace(0.8, (vTop + vBot) * 0.5)
      ctx.fillStyle = ledPalette.pwr
      ctx.fillRect(pwr.x - 1.15, pwr.y - 1.15, 2.3, 2.3)
    }
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.6)'
  ctx.lineWidth = 1.2
  for (let s = 0; s < 4; s++) {
    const v = 0.62 + s * 0.08
    const a = leftIsFront
      ? { x: pFront.x + rw * 0.24, y: pTopFront.y - rh * 0.24 + v * h }
      : { x: pLeft.x + rw * 0.24, y: pTopLeft.y + rh * 0.24 + v * h }
    const b = leftIsFront
      ? { x: pFront.x + rw * 0.78, y: pTopFront.y - rh * 0.78 + v * h }
      : { x: pLeft.x + rw * 0.78, y: pTopLeft.y + rh * 0.78 + v * h }
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }

  if (status === 'overload') {
    const pulse = 0.7 + 0.3 * Math.sin(t * 7)
    ctx.fillStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`
    ctx.strokeStyle = '#0b1020'
    ctx.lineWidth = 1.2
    ctx.fillRect(wx + rw - 1, wy - h - 10, 5, 10)
    ctx.strokeRect(wx + rw - 1, wy - h - 10, 5, 10)
    ctx.fillRect(wx + rw - 1, wy - h + 2, 5, 4)
    ctx.strokeRect(wx + rw - 1, wy - h + 2, 5, 4)
  } else if (status === 'offline') {
    const cx = leftIsFront ? wx - rw * 0.45 : wx + rw * 0.45
    const cy = wy - h * 0.45
    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(cx - 4, cy - 4)
    ctx.lineTo(cx + 4, cy + 4)
    ctx.moveTo(cx + 4, cy - 4)
    ctx.lineTo(cx - 4, cy + 4)
    ctx.stroke()
  }

  ctx.restore()
}
