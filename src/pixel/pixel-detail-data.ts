import { returnRouteLines } from '../return-routes.ts'
import type { ProbeServer } from '../types.ts'

/**
 * 三网回程走各主题共用的口径（return-routes.ts）：线路名、163 PP、精品线路、IPv4 / IPv6 同线合并。
 * 只留有结果的运营商；单栈 IPv6（没有 IPv4 结果）的那一家也要展示。
 */
export function pixelRouteLines(server: ProbeServer) {
  const { lines } = returnRouteLines(server)
  return lines
    .filter((line) => line.route || line.v6)
    .map((line) => {
      // 没有 IPv4 结果时卡片上直接写 IPv6 的线路
      const v6Only = !line.known && !!line.v6
      return {
        ...line,
        v6Only,
        /** 卡片上写的线路名 */
        text: v6Only ? line.v6!.routeType : line.routeType,
        gold: v6Only ? line.v6!.premium : line.known && line.premium,
        /** IPv6 走的是另一条线，要另写一行 */
        differs: line.known && !!line.v6 && !line.same,
      }
    })
}

export function uptimeText(seconds: number, zh: boolean) {
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  if (!minutes) return zh ? '不足 1 分钟' : '< 1 min'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor(minutes / 60) % 24
  const tail = minutes % 60
  return [
    days ? days + (zh ? ' 天' : 'd') : '',
    hours ? hours + (zh ? ' 小时' : 'h') : '',
    tail ? tail + (zh ? ' 分钟' : 'm') : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function renewalText(server: ProbeServer, zh: boolean) {
  const labels = {
    month: ['每月', 'Monthly'],
    quarter: ['每季度', 'Quarterly'],
    half_year: ['每半年', 'Half-yearly'],
    year: ['每年', 'Yearly'],
    two_year: ['每两年', 'Every 2 years'],
    three_year: ['每三年', 'Every 3 years'],
    five_year: ['每五年', 'Every 5 years'],
    permanent: ['永久', 'Lifetime'],
  }
  const cycle =
    server.renewal_cycle && labels[server.renewal_cycle]?.[zh ? 0 : 1]
  const cny = server.renewal_price_cny
  const original = server.renewal_price
  const currency = server.renewal_currency
  const showLocal =
    original != null && (cny == null || (currency && currency !== 'CNY'))
  return [
    showLocal ? [currency, original.toFixed(2)].filter(Boolean).join(' ') : '',
    cny != null ? '¥' + cny.toFixed(2) : '',
    cycle,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function checkedTime(value?: string) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}
