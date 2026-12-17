import type { ProbeReturnRoute } from './types'

/** 三网回程的显示口径：线路名、精品线路、IPv4 / IPv6 合并。各主题共用，组件只管怎么画。 */
export const ROUTE_CARRIERS = ['telecom', 'unicom', 'mobile'] as const
export type RouteCarrier = (typeof ROUTE_CARRIERS)[number]

export const routeCarrierLabels = {
  telecom: '电信',
  unicom: '联通',
  mobile: '移动',
} as const

export const goldRoutes = new Set(['CN2GIA', 'CTGGIA', '9929', 'CMIN2', '163PP'])

export function displayReturnRoute(route: string): string {
  return route.toUpperCase().replace(/[^A-Z0-9]/g, '') === 'CMIN' ? 'CMI' : route
}

const routeKey = (label: string) => label.toUpperCase().replace(/[^A-Z0-9]/g, '')

export function isGoldRoute(label: string): boolean {
  return goldRoutes.has(routeKey(label))
}

/** 一家运营商的线路名：CMIN 显示 CMI，电信付费对等的 163 显示 163 PP（IPv4、IPv6 同一口径） */
export function routeTypeLabel(route: Pick<ProbeReturnRoute, 'route_type'> | undefined, carrier: string, telecomPaidPeer?: boolean): string {
  const detected = displayReturnRoute(route?.route_type?.trim() || 'Unknown')
  return carrier === 'telecom' && telecomPaidPeer && detected === '163' ? '163 PP' : detected
}

const known = (route?: Pick<ProbeReturnRoute, 'route_type'>) => !!route?.route_type?.trim() && route.route_type.trim().toLowerCase() !== 'unknown'

export interface ReturnRouteV6 {
  routeType: string
  premium: boolean
  region?: string
  tested_at?: string
}

export interface ReturnRouteLine {
  carrier: RouteCarrier
  label: string
  /** IPv4 结果；这一家没测时为空 */
  route?: ProbeReturnRoute
  routeType: string
  premium: boolean
  /** IPv4 有结果且不是 Unknown */
  known: boolean
  /** IPv6 结果；没有或是 Unknown 时为空 */
  v6?: ReturnRouteV6
  /** IPv4、IPv6 是同一条线路：只写一遍、标「4·6」；不同才另写 IPv6 */
  same: boolean
  /** 悬停提示：「浙江 · CN2 GIA」，有 IPv6 时「浙江 · IPv4 CN2 GIA · IPv6 163」 */
  title: string
}

export interface ReturnRouteSource {
  return_routes?: ProbeReturnRoute[]
  /** 主控开了「同时测 IPv6 回程」且这台有 IPv6 结果才有 */
  return_routes_v6?: ProbeReturnRoute[]
  telecom_paid_peer?: boolean
}

/**
 * 主控（v0.6.6-beta.14 起）设了这台不在探针上显示回程：回程数据不下发，另带 return_route_hidden。
 * 各主题对这种服务器连「未知」「暂无回程数据」之类的占位也不画；没测过回程的服务器不带这个标记，照旧。
 */
export const returnRoutesHidden = (server: { return_route_hidden?: boolean } | null | undefined): boolean => server?.return_route_hidden === true

export function returnRouteTitle(region: string | undefined, routeType: string, routeTypeV6?: string): string {
  const body = routeTypeV6 ? `IPv4 ${routeType} · IPv6 ${routeTypeV6}` : routeType
  return region ? `${region} · ${body}` : body
}

/** 电信、联通、移动各一行（固定三行、固定顺序）；hasV6 表示至少一家有 IPv6 结果 */
export function returnRouteLines(source: ReturnRouteSource): { lines: ReturnRouteLine[]; hasV6: boolean } {
  const v4 = new Map((source.return_routes || []).map(route => [route.carrier, route]))
  const v6 = new Map((source.return_routes_v6 || []).filter(known).map(route => [route.carrier, route]))
  const lines = ROUTE_CARRIERS.map((carrier): ReturnRouteLine => {
    const route = v4.get(carrier)
    const routeType = routeTypeLabel(route, carrier, source.telecom_paid_peer)
    const route6 = v6.get(carrier)
    const type6 = route6 ? routeTypeLabel(route6, carrier, source.telecom_paid_peer) : undefined
    return {
      carrier, label: routeCarrierLabels[carrier], route, routeType, premium: isGoldRoute(routeType), known: known(route),
      same: !!type6 && known(route) && routeKey(type6) === routeKey(routeType),
      v6: route6 && type6 ? { routeType: type6, premium: isGoldRoute(type6), region: route6.region, tested_at: route6.tested_at } : undefined,
      title: returnRouteTitle(route?.region || route6?.region, routeType, type6),
    }
  })
  return { lines, hasV6: lines.some(line => line.v6) }
}
