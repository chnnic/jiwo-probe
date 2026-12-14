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


/** IPv6 回程一行：三格对着上面三家的格子，每格「v6 + 线路名」，精品线路金色；这一家没有 IPv6 结果时留空位 */
export function ReturnRouteV6Row({ lines, className }: { lines: ReturnRouteLine[]; className?: string }) {
  return (
    <div className={`route-v6-row${className ? ` ${className}` : ''}`} aria-label="IPv6 回程">
      {lines.map(line => (
        <span key={line.carrier} title={line.title}>
          {line.v6 && <><i>v6</i><b className={line.v6.premium ? 'gold' : undefined}>{line.v6.routeType}</b></>}
        </span>
      ))}
    </div>
  )
}

export function ReturnRouteBadges({ routes, routesV6, telecomPaidPeer, variant }: { routes: ProbeReturnRoute[]; routesV6?: ProbeReturnRoute[]; telecomPaidPeer?: boolean; variant?: 'lumina' | 'anime' | 'glass' | 'emerald' }) {
  const { lines, hasV6 } = returnRouteLines({ return_routes: routes, return_routes_v6: routesV6, telecom_paid_peer: telecomPaidPeer })
  // 有 IPv6 结果才多包一层、下面加一行；没有的服务器结构和高度都不变
  const withV6 = (badges: ReactNode) => hasV6 ? <div className="route-stack">{badges}<ReturnRouteV6Row lines={lines} /></div> : badges
  if (variant === 'lumina' || variant === 'anime' || variant === 'glass' || variant === 'emerald') {
    // 主题化勋章：用主题原生 chip 代替通用 Lottie 动画，避免详情页与卡片视觉割裂。
    const flat = variant === 'lumina' ? 'lumina-route' : variant === 'anime' ? 'anime-route' : variant === 'glass' ? 'glass-route' : 'emerald-detail-route'
    return withV6(
      <div className={`${flat}-badges`}>
        {lines.map(({ carrier, label, routeType, premium, title }) => (
          <span className={`${flat}-chip${premium ? ' gold' : ''}`} key={carrier} title={title}>
            <small>{label}</small>
            <strong>{routeType}</strong>
          </span>
        ))}
      </div>,
    )
  }
  return withV6(
    <div className="return-route-badges">
      {lines.map(({ carrier, label, routeType, premium, title }) => (
        <div className="route-badge" key={carrier} title={title}>
          <div className={premium ? 'route-badge-animation gold' : 'route-badge-animation silver'}><ReturnRouteIcon premium={premium} /></div>
          <div className={premium ? 'route-badge-text gold' : 'route-badge-text silver'}>
            <small>{label}</small>
            <strong>{routeType}</strong>
          </div>
        </div>
      ))}
    </div>,
  )
}
