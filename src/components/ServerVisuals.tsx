import { useEffect, useRef, type ReactNode } from 'react'
import { Monitor } from 'lucide-react'
import { siAlmalinux, siAlpinelinux, siApple, siArchlinux, siCentos, siDebian, siFedora, siFreebsd, siGentoo, siKalilinux, siLinux, siLinuxmint, siNixos, siOpensuse, siProxmox, siRedhat, siRockylinux, siUbuntu } from 'simple-icons'
import type { ProbeReturnRoute, ProbeServer } from '../types'
import { meterTone } from '../probe-overview'
import { routeBadgeSources, watchRouteBadge } from '../route-badge-motion'
import routeBadgeSheet from '../assets/return-route/sprite.json'
import { displayReturnRoute, goldRoutes, returnRouteLines, routeCarrierLabels, type ReturnRouteLine } from '../return-routes'
import '../return-routes.css'

/** 经典卡片的占用条：超过 70% 变黄、超过 90% 变红；sub / subRight 是条下的小字（核心数、已用 / 总量等） */
export function Meter({ icon, label, value, percent, sub, subRight, title }: { icon: React.ReactNode; label: string; value: string; percent: number; sub?: ReactNode; subRight?: ReactNode; title?: string }) {
  return (
    <div className="metric" title={title}>
      <div className="metric-head">
        <span>
          {icon}
          {label}
        </span>
        <strong>{value}</strong>
      </div>
      <div className="meter">
        <i className={meterTone(percent)} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
      </div>
      {(sub || subRight) && <div className="metric-sub"><span>{sub}</span>{subRight && <span>{subRight}</span>}</div>}
    </div>
  )
}


export function systemTitle(server: ProbeServer): string {
  return (
    [server.os, server.kernel, server.arch].filter(Boolean).join(' · ') ||
    '系统信息未上报'
  )
}

const systemIcons = [
  { terms: ['alma'], icon: siAlmalinux },
  { terms: ['alpine'], icon: siAlpinelinux },
  { terms: ['arch'], icon: siArchlinux },
  { terms: ['centos'], icon: siCentos },
  { terms: ['debian'], icon: siDebian },
  { terms: ['fedora'], icon: siFedora },
  { terms: ['freebsd'], icon: siFreebsd },
  { terms: ['gentoo'], icon: siGentoo },
  { terms: ['kali'], icon: siKalilinux },
  { terms: ['mint'], icon: siLinuxmint },
  { terms: ['nixos', 'nix os'], icon: siNixos },
  { terms: ['opensuse', 'open suse', 'suse'], icon: siOpensuse },
  { terms: ['proxmox'], icon: siProxmox },
  { terms: ['red hat', 'redhat', 'rhel'], icon: siRedhat },
  { terms: ['rocky'], icon: siRockylinux },
  { terms: ['ubuntu'], icon: siUbuntu },
  { terms: ['darwin', 'macos', 'mac os'], icon: siApple },
]

export function SystemIcon({ server }: { server: ProbeServer }) {
  const os = (server.os || '').toLowerCase()
  if (os.includes('windows')) return <Monitor size={16} />
  const icon =
    systemIcons.find(({ terms }) => terms.some((term) => os.includes(term)))?.icon ?? siLinux
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      role="img"
      viewBox="0 0 24 24"
      fill={`#${icon.hex}`}
    >
      <path d={icon.path} />
    </svg>
  )
}


export { displayReturnRoute, goldRoutes, routeCarrierLabels }


// 回程勋章动画是一张帧图，外层只露出一格（见 route-badge-motion.ts）。勋章 20px，窄屏 16px（styles.css）
const routeBadgeFiles = import.meta.glob<string>('../assets/return-route/*.webp', { eager: true, query: '?url', import: 'default' })
const ROUTE_BADGES = {
  common: routeBadgeSources(routeBadgeFiles, 'common', routeBadgeSheet.columns, [20, 16], '(max-width: 640px)'),
  premium: routeBadgeSources(routeBadgeFiles, 'premium', routeBadgeSheet.columns, [20, 16], '(max-width: 640px)'),
}
const ROUTE_BADGE_SHEET_STYLE = { width: `${routeBadgeSheet.columns * 100}%`, height: `${routeBadgeSheet.rows * 100}%` }

function ReturnRouteIcon({ premium }: { premium: boolean }) {
  const boxRef = useRef<HTMLSpanElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (boxRef.current && imageRef.current) return watchRouteBadge(boxRef.current, imageRef.current, routeBadgeSheet)
  }, [])
  const badge = premium ? ROUTE_BADGES.premium : ROUTE_BADGES.common
  return (
    <span ref={boxRef} className="route-badge-icon" aria-hidden="true">
      <img ref={imageRef} src={badge.src} srcSet={badge.srcSet} sizes={badge.sizes} style={ROUTE_BADGE_SHEET_STYLE} alt="" decoding="async" draggable={false} />
    </span>
  )
}


/**
 * 有 IPv6 回程的服务器，每家格子里 IPv6 的写法：和 IPv4 同线只在角上标「4·6」；
 * 不同线在下面加一行「v6 · 线路」（精品线路金色）。这一家没有 IPv6 结果时什么都不加。
 */
export function RouteV6Mark({ line }: { line: ReturnRouteLine }) {
  if (!line.v6) return null
  return line.same
    ? <i className="route-both" title="IPv4、IPv6 同一线路">4·6</i>
    : <em className={`route-sub${line.v6.premium ? ' gold' : ''}`}><i>v6</i><b>{line.v6.routeType}</b></em>
}

export function ReturnRouteBadges({ routes, routesV6, telecomPaidPeer, variant }: { routes: ProbeReturnRoute[]; routesV6?: ProbeReturnRoute[]; telecomPaidPeer?: boolean; variant?: 'lumina' | 'anime' | 'glass' | 'emerald' }) {
  const { lines, hasV6 } = returnRouteLines({ return_routes: routes, return_routes_v6: routesV6, telecom_paid_peer: telecomPaidPeer })
  // 有 IPv6 结果的服务器三格都加 route-dual（等高、可放角标和副标）；没有的服务器结构和高度都不变
  const body = (line: ReturnRouteLine) => hasV6
    ? <><span className="route-main"><small>{line.label}</small><strong>{line.routeType}</strong></span><RouteV6Mark line={line} /></>
    : <><small>{line.label}</small><strong>{line.routeType}</strong></>
  if (variant === 'lumina' || variant === 'anime' || variant === 'glass' || variant === 'emerald') {
    // 主题化勋章：用主题原生 chip 代替通用 Lottie 动画，避免详情页与卡片视觉割裂。
    const flat = variant === 'lumina' ? 'lumina-route' : variant === 'anime' ? 'anime-route' : variant === 'glass' ? 'glass-route' : 'emerald-detail-route'
    return (
      <div className={`${flat}-badges`}>
        {lines.map(line => (
          <span className={`${flat}-chip${line.premium ? ' gold' : ''}${hasV6 ? ' route-dual' : ''}`} key={line.carrier} title={line.title}>
            {body(line)}
          </span>
        ))}
      </div>
    )
  }
  return (
    <div className="return-route-badges">
      {lines.map(line => (
        <div className="route-badge" key={line.carrier} title={line.title}>
          <div className={line.premium ? 'route-badge-animation gold' : 'route-badge-animation silver'}><ReturnRouteIcon premium={line.premium} /></div>
          <div className={`route-badge-text ${line.premium ? 'gold' : 'silver'}${hasV6 ? ' route-dual' : ''}`}>
            {body(line)}
          </div>
        </div>
      ))}
    </div>
  )
}
