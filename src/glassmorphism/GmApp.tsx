import { ProviderLogo } from '../ProviderLogo'
import { THEME_OPTIONS } from '../theme-picker-model'
import { ThemeSelect } from '../ThemePicker'
import { BackgroundToggle } from '../BackgroundToggle'
import { useNetworkSpeed } from '../use-network-speed'
import { UnlockButton } from '../ServerCapabilities'
import { ConnectionLabel } from '../ConnectionLabel'
import { connectionCount } from '../unlocks'
import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock3,
  Cpu,
  Database,
  Globe2,
  HardDrive,
  LayoutGrid,
  MemoryStick,
  Moon,
  PieChart,
  Search,
  Sun,
  SunMoon,
  Table2,
  Wallet,
  X,
} from 'lucide-react'
import type { ProbePayload, ProbeServer, ThemeName } from '../types'
import { computeRemainingValue, formatMoney } from '../value'
import { CYCLE_LABELS, isPermanent, renewalPriceCny } from '../renewal'
import { flagToCountryCode } from '../country-flag'
import { Twemoji } from '../Twemoji'
import { PasskeyLogin } from '../PasskeyLogin'
import { CardPingGroups } from '../CardPingGroups'
import { LazyCard } from '../LazyCard'
import { ConnectionHistory } from '../ConnectionHistory'
import './gm.css'
import { useVisitorInfo } from '../ran/hooks/useVisitorInfo'
import { ReturnRouteBadges, SystemIcon } from '../components/ServerVisuals'
import { returnRouteLines } from '../return-routes'
import { ForwardOverview, ServerDetail, TrafficDialog } from '../deferred'
import { bytes, expiring, expired, hasLeadingFlag, pct, regionFlag } from '../server-format'
import { sharedTrafficUnit } from '../traffic-display'
import type { EnrichedServer } from '../use-probe'
import { GmEarth, type GmRegion } from './GmEarth'


function formatUptimeDays(seconds: number): string {
  return `${Math.floor(seconds / 86400)} 天`
}

function systemTitle(server: ProbeServer): string {
  const parts = [server.os, server.cpu_model, server.arch].filter(Boolean)
  return parts.join(' · ') || '系统信息'
}

function splitBytesText(value: number, trafficUnit?: string): { value: string; unit: string } {
  const v = bytes(value, true, trafficUnit)
  const match = /^([\d.]+)\s*(\w+)?$/.exec(v)
  if (!match) return { value: v, unit: '' }
  return { value: match[1], unit: match[2] || '' }
}

function splitSpeedText(value: number, networkSpeed: (value: number) => string): { value: string; unit: string } {
  const v = networkSpeed(value)
  const match = /^([\d.]+)\s*([\w/]+)?$/.exec(v)
  if (!match) return { value: v, unit: '' }
  return { value: match[1], unit: match[2] || '' }
}

const GM_REGION_NAMES: Record<string, string> = {
  HK: '香港', JP: '日本', SG: '新加坡', US: '美国', KR: '韩国', TW: '台湾',
  GB: '英国', DE: '德国', FR: '法国', NL: '荷兰', RU: '俄罗斯', CA: '加拿大',
  AU: '澳大利亚', BR: '巴西', CN: '中国', IN: '印度', VN: '越南', TH: '泰国',
  MY: '马来西亚', ID: '印度尼西亚', PH: '菲律宾', TR: '土耳其', IT: '意大利',
  ES: '西班牙', SE: '瑞典', CH: '瑞士', FI: '芬兰', PL: '波兰', UA: '乌克兰',
  RO: '罗马尼亚', BG: '保加利亚', CZ: '捷克', AT: '奥地利', LU: '卢森堡',
}

function countryFlag(code?: string): string {
  if (!code || !/^[A-Z]{2}$/.test(code)) return ''
  return String.fromCodePoint(...[...code].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65))
}

function serverRegionKey(server: ProbeServer): string {
  return (
    // 手动选的国旗（region）优先，按 IP 自动识别的 region_country 兜底（见 server-format probeRegion）
    flagToCountryCode(server.region ?? '') ||
    server.region_country ||
    server.region?.trim() ||
    'UNKNOWN'
  ).toUpperCase()
}

function buildRegions(servers: ProbeServer[]): GmRegion[] {
  const groups = new Map<string, ProbeServer[]>()
  for (const server of servers) {
    const key = serverRegionKey(server)
    const group = groups.get(key) || []
    group.push(server)
    groups.set(key, group)
  }
  return [...groups].map(([code, group]) => {
    const sample = group[0]
    const flag = countryFlag(code)
    const country = GM_REGION_NAMES[code] || ''
    const place = sample.region_city || sample.region_name || ''
    const detail = place && place !== country ? [country, place].filter(Boolean).join(' · ') : country || place
    return {
      code,
      label: [flag, detail || sample.region || '未知地区'].filter(Boolean).join(' '),
      total: group.length,
      online: group.filter((server) => server.online).length,
    }
  })
}

/* ================= 节点卡（照搬 Komari NodeCard 结构） ================= */
function GmNodeCard({ server, index }: { server: EnrichedServer; index: number }) {
  const networkSpeed = useNetworkSpeed()
  const [trafficOpen, setTrafficOpen] = useState(false)
  const name = server.name || `服务器 ${index + 1}`
  const flag = regionFlag(server.region)
  const isOffline = !server.online
  const cpuPct = server.cpu_pct
  const memPct = server.mem_total ? pct(server.mem_used, server.mem_total) : undefined
  const diskPct = server.disk_total ? pct(server.disk_used, server.disk_total) : undefined
  const trafficPct = server.traffic_limit ? pct(server.traffic_used, server.traffic_limit) : undefined
  const statusOf = (v: number) => (v >= 95 ? 'danger' : v >= 70 ? 'warn' : 'ok')
  const uptimeText = server.uptime !== undefined ? formatUptimeDays(server.uptime) : null
  const priceText =
    server.renewal_price !== undefined
      ? server.renewal_price_cny !== undefined
        ? `¥${server.renewal_price_cny.toFixed(2)} / ${CYCLE_LABELS[server.renewal_cycle || 'month'] || '月'}${
            server.renewal_currency && server.renewal_currency !== 'CNY'
              ? `（${server.renewal_currency} ${server.renewal_price}）`
              : ''
          }`
        : `${server.renewal_currency || 'CNY'} ${server.renewal_price} / ${CYCLE_LABELS[server.renewal_cycle || 'month'] || '月'}`
      : isPermanent(server) ? '永久' : null
  const loadParts = (server.loadavg || '').split(/\s+/).map(Number).filter((v) => Number.isFinite(v))
  // 周期流量（物理口径）
  let cycleUp = server.traffic_used_up
  let cycleDown = server.traffic_used_down
  if (cycleUp === undefined || cycleDown === undefined) {
    const cycleDaily = server.cycle_daily_traffic ?? server.daily_traffic ?? []
    const dailyUp = cycleDaily.reduce((acc, item) => acc + (item.uplink ?? 0), 0)
    const dailyDown = cycleDaily.reduce((acc, item) => acc + (item.downlink ?? 0), 0)
    const ratio = dailyUp + dailyDown > 0 ? dailyUp / (dailyUp + dailyDown) : 0.5
    const base = server.traffic_used ?? server.traffic_used_total
    if (base !== undefined) {
      cycleUp = base * ratio
      cycleDown = base * (1 - ratio)
    }
  }
  const tcpCount = connectionCount(server.tcp_connections)
  const udpCount = connectionCount(server.udp_connections)
  // 三网回程文字标签
  const carrierLabels: Record<string, string> = { telecom: '电信', unicom: '联通', mobile: '移动' }
  const displayRoute = (route: string): string => {
    const normalized = route.toUpperCase().replace(/[^A-Z0-9]/g, '')
    return normalized === 'CMIN' ? 'CMI' : normalized
  }
  const routesV6 = new Map(returnRouteLines(server).lines.flatMap((line) => line.v6 ? [[line.carrier as string, line.v6.routeType] as const] : []))
  const routeLines = (server.return_routes || [])
    .map((route) => ({ carrier: route.carrier, type: (route.route_type || '').trim() }))
    .filter((route) => route.type && route.type.toLowerCase() !== 'unknown')
    .map((route) => {
      // IPv6 回程接在同一家的标签后面
      const v6 = routesV6.get(route.carrier)
      const type = displayRoute(route.type)
      return { carrier: carrierLabels[route.carrier] || route.carrier, type, v6: v6 && displayRoute(v6), same: !!v6 && displayRoute(v6) === type }
    })

  return (
    <>
      <article
        className={`gm-node-card${isOffline ? ' is-offline' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`查看节点 ${name} 详情`}
        onClick={() => { location.hash = `#/server/${index}` }}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); location.hash = `#/server/${index}` } }}
      >
        <div className="gm-node-top">
          <div className="gm-node-title-wrap">
            <span className="gm-status-wrap">
              <span className={`status${server.online ? ' online' : ''}`} />
              {server.online && <span className="gm-status-ping" />}
            </span>
            <h2 className="gm-node-title" title={name}>{name}</h2>
          </div>
          <div className="gm-node-icons">
            <ProviderLogo path={server.provider_logo} name={server.provider_name} url={server.provider_url} /><UnlockButton server={server} />
            <span className="gm-node-os" title={systemTitle(server)} onClick={(event) => event.stopPropagation()}>
              <SystemIcon server={server} />
            </span>
            {flag && <Twemoji className="gm-node-flag">{flag}</Twemoji>}
          </div>
        </div>
        <div className="gm-node-body">
          <div className="gm-node-chips">
            {uptimeText && <span className="gm-chip">在线 {uptimeText}</span>}
            {priceText && <span className="gm-chip">{priceText}</span>}
          </div>
          <div className="gm-node-metrics">
            {cpuPct !== undefined && (
              <div className="gm-metric">
                <div className="gm-metric-head">
                  <span className="gm-metric-label"><Cpu size={13} className="gm-ic-cpu" />CPU</span>
                  <span className="tabular gm-metric-value">{cpuPct.toFixed(1)}%</span>
                </div>
                <div className="gm-meter"><i className={`gm-fill-${statusOf(cpuPct)}`} style={{ width: `${Math.min(100, cpuPct)}%` }} /></div>
                <div className="gm-metric-sub">{loadParts.length ? `${loadParts[0] ?? 0}, ${loadParts[1] ?? 0}, ${loadParts[2] ?? 0}` : '—'}</div>
              </div>
            )}
            {memPct !== undefined && (
              <div className="gm-metric" title="内存使用率">
                <div className="gm-metric-head">
                  <span className="gm-metric-label"><MemoryStick size={13} className="gm-ic-mem" />内存</span>
                  <span className="tabular gm-metric-value">{memPct.toFixed(1)}%</span>
                </div>
                <div className="gm-meter"><i className={`gm-fill-${statusOf(memPct)}`} style={{ width: `${Math.min(100, memPct)}%` }} /></div>
                <div className="gm-metric-sub">{bytes(server.mem_used)} / {bytes(server.mem_total)}</div>
              </div>
            )}
            {diskPct !== undefined && (
              <div className="gm-metric">
                <div className="gm-metric-head">
                  <span className="gm-metric-label"><HardDrive size={13} className="gm-ic-disk" />硬盘</span>
                  <span className="tabular gm-metric-value">{diskPct.toFixed(1)}%</span>
                </div>
                <div className="gm-meter"><i className={`gm-fill-${statusOf(diskPct)}`} style={{ width: `${Math.min(100, diskPct)}%` }} /></div>
                <div className="gm-metric-sub">{bytes(server.disk_used)} / {bytes(server.disk_total)}</div>
              </div>
            )}
            {server.traffic_used !== undefined && (
              <button
                type="button"
                className="gm-metric gm-metric-button"
                title="查看日流量趋势"
                onClick={(event) => {
                  event.stopPropagation()
                  setTrafficOpen(true)
                }}
              >
                <div className="gm-metric-head">
                  <span className="gm-metric-label"><PieChart size={13} className="gm-ic-traffic" />流量</span>
                  <span className={`tabular gm-metric-value${trafficPct !== undefined && trafficPct >= 70 ? ` gm-text-${statusOf(trafficPct)}` : ''}`}>
                    {server.traffic_limit ? `${trafficPct!.toFixed(1)}%` : '∞'}
                  </span>
                </div>
                <div className="gm-meter"><i className={`gm-fill-${trafficPct !== undefined ? statusOf(trafficPct) : 'ok'}`} style={{ width: `${Math.min(100, trafficPct ?? (server.traffic_limit ? 0 : 100))}%` }} /></div>
                <div className="gm-metric-sub">
                  {bytes(server.traffic_used, false, server.traffic_unit)}
                  {server.traffic_limit ? ` / ${bytes(server.traffic_limit, false, server.traffic_unit)}` : ' / ∞'}
                </div>
              </button>
            )}
          </div>
          {/* 速率/周期流量/连接数 3 列块 */}
          <div className="gm-quick-row">
            <div className="gm-quick-cell">
              <div className="gm-quick-line gm-q-up">
                <ArrowUp size={11} />
                <span>{networkSpeed(server.upload_speed)}</span>
              </div>
              <div className="gm-quick-line gm-q-down">
                <ArrowDown size={11} />
                <span>{networkSpeed(server.download_speed)}</span>
              </div>
            </div>
            <div className="gm-quick-cell">
              <div className="gm-quick-line gm-q-cycle-up">
                <ArrowUp size={11} />
                <span>{cycleUp !== undefined ? bytes(cycleUp, true, server.traffic_unit) : '—'}</span>
              </div>
              <div className="gm-quick-line gm-q-cycle-down">
                <ArrowDown size={11} />
                <span>{cycleDown !== undefined ? bytes(cycleDown, true, server.traffic_unit) : '—'}</span>
              </div>
            </div>
            <div className="gm-quick-cell gm-connection-cell" aria-label="整机连接数">
              <div className="gm-quick-line gm-q-connection" title={`TCP ${tcpCount}：整机已建立连接数；未上报显示 —。`}>
                <ConnectionLabel protocol="TCP" size={11} />
                <strong>{tcpCount}</strong>
              </div>
              <div className="gm-quick-line gm-q-connection" title={`UDP ${udpCount}：整机 socket 数；未上报显示 —。`}>
                <ConnectionLabel protocol="UDP" size={11} />
                <strong>{udpCount}</strong>
              </div>
            </div>
          </div>
          <ConnectionHistory server={server} serverIndex={index} />
          <CardPingGroups variant="gm" ping={server.ping} serverIndex={index} serverName={server.name} />
          {/* 三网回程文字标签 */}
          {routeLines.length > 0 ? (
            <div className="gm-tags">
              {routeLines.map((line) => (
                <span key={line.carrier} className="gm-tag" title={`${line.carrier}回程: ${line.v6 ? `IPv4 ${line.type} · IPv6 ${line.v6}` : line.type}`}>
                  {line.carrier} {line.type}
                  {/* IPv6 回程：同线接「4·6」小标，不同线接「v6 线路」 */}
                  {line.v6 && (line.same ? <i className="route-both-inline">4·6</i> : <em className="route-v6-inline">v6 {line.v6}</em>)}
                </span>
              ))}
            </div>
          ) : (
            (server.return_routes?.length ?? 0) > 0 && (
              <div className="gm-tags">
                <span className="gm-tag">回程未知</span>
              </div>
            )
          )}
        </div>
      </article>
      {trafficOpen && <TrafficDialog server={server} close={() => setTrafficOpen(false)} />}
    </>
  )
}

/* ================= 总览卡片（照搬 Komari NodeGeneralCards） ================= */
interface GmGeneralCard {
  key: string
  label: string
  icon: React.ReactNode
  value: string
  unit?: string
  tooltip?: string
}

function GmGeneralCards({ servers }: { servers: ProbeServer[] }) {
  const networkSpeed = useNetworkSpeed()
  const [earthCollapsed, setEarthCollapsed] = useState(true)
  const cards = useMemo<GmGeneralCard[]>(() => {
    const memUsed = servers.reduce((acc, s) => acc + (s.mem_used || 0), 0)
    const memTotal = servers.reduce((acc, s) => acc + (s.mem_total || 0), 0)
    const diskUsed = servers.reduce((acc, s) => acc + (s.disk_used || 0), 0)
    const diskTotal = servers.reduce((acc, s) => acc + (s.disk_total || 0), 0)
    const trafficUsed = servers.reduce((acc, s) => acc + (s.traffic_used || 0), 0)
    const up = servers.reduce((acc, s) => acc + (s.upload_speed || 0), 0)
    const down = servers.reduce((acc, s) => acc + (s.download_speed || 0), 0)
    let totalValue = 0
    let totalPrice = 0
    for (const server of servers) {
      const rv = computeRemainingValue(server)
      // 只汇总人民币口径，外币没有主控换算价时不计入
      if (rv && rv.currency.toUpperCase() === 'CNY') totalValue += rv.value
      totalPrice += renewalPriceCny(server) ?? 0
    }
    const mem = splitBytesText(memUsed)
    const disk = splitBytesText(diskUsed)
    // 合计的进制：全部十进制才按 1000
    const trafficUnit = sharedTrafficUnit(servers)
    const traffic = splitBytesText(trafficUsed, trafficUnit)
    const upSpeed = splitSpeedText(up, networkSpeed)
    const downSpeed = splitSpeedText(down, networkSpeed)
    const valueText = totalValue > 0 ? formatMoney(totalValue, 'CNY', true).replace(/¥/, '') : '—'
    const result: GmGeneralCard[] = [
      {
        key: 'memory',
        label: '内存用量',
        icon: <MemoryStick size={20} />,
        value: mem.value,
        unit: `${mem.unit} / ${bytes(memTotal)}`,
        tooltip: `已用 ${bytes(memUsed)}\n总量 ${bytes(memTotal)}`,
      },
      {
        key: 'disk',
        label: '硬盘用量',
        icon: <HardDrive size={20} />,
        value: disk.value,
        unit: `${disk.unit} / ${bytes(diskTotal)}`,
        tooltip: `已用 ${bytes(diskUsed)}\n总量 ${bytes(diskTotal)}`,
      },
      {
        key: 'remainingValue',
        label: '剩余价值',
        icon: <Wallet size={20} />,
        value: valueText,
        unit: totalValue > 0 ? 'CNY' : undefined,
        tooltip: totalValue > 0 ? `总价值 ${formatMoney(totalPrice, 'CNY', true)}` : '暂无价格数据',
      },
      {
        key: 'totalTraffic',
        label: '累计流量',
        icon: <Database size={20} />,
        value: traffic.value,
        unit: traffic.unit,
        tooltip: `↑ ${bytes(servers.reduce((acc, s) => acc + (s.cumulative_up || 0), 0), true, trafficUnit)}\n↓ ${bytes(servers.reduce((acc, s) => acc + (s.cumulative_down || 0), 0), true, trafficUnit)}`,
      },
      {
        key: 'uploadSpeed',
        label: '实时上行',
        icon: <ArrowUp size={20} />,
        value: upSpeed.value,
        unit: upSpeed.unit,
        tooltip: `所有在线节点实时上行合计 ${networkSpeed(up)}`,
      },
      {
        key: 'downloadSpeed',
        label: '实时下行',
        icon: <ArrowDown size={20} />,
        value: downSpeed.value,
        unit: downSpeed.unit,
        tooltip: `所有在线节点实时下行合计 ${networkSpeed(down)}`,
      },
    ]
    return result
  }, [servers, networkSpeed])

  const regions = useMemo(() => buildRegions(servers), [servers])

  return (
    <section className={`gm-general${earthCollapsed ? ' is-earth-collapsed' : ''}`}>
      <div className="gm-general-cards">
        {cards.map((card) => (
          <article className="gm-general-card" key={card.key} title={card.tooltip}>
            <div className="gm-general-card-top">
              <span className="gm-general-card-label">{card.label}</span>
              <span className="gm-general-card-icon">{card.icon}</span>
            </div>
            <div className="gm-general-card-value">
              <span className="gm-general-card-number">{card.value}</span>
              {card.unit && <span className="gm-general-card-unit">{card.unit}</span>}
            </div>
          </article>
        ))}
      </div>
      <div className="gm-earth-wrap" id="gm-mobile-earth">
        <GmEarth regions={regions} />
      </div>
      <button
        type="button"
        className="gm-earth-toggle"
        aria-expanded={!earthCollapsed}
        aria-controls="gm-mobile-earth"
        onClick={() => setEarthCollapsed((value) => !value)}
      >
        <Globe2 size={14} />
        <span>{earthCollapsed ? '展开地球' : '收起地球'}</span>
        <ChevronDown size={14} className={earthCollapsed ? '' : 'rotated'} />
      </button>
    </section>
  )
}

/* ================= 访客条（照搬 Komari VisitorInfo 底部浮条） ================= */
function GmVisitorBar() {
  const [closed, setClosed] = useState(false)
  const { data } = useVisitorInfo(true)
  if (closed || !data) return null
  const country = data.country || '未知地区'
  return (
    <div className="gm-visitor">
      <Globe2 size={14} />
      <span className="gm-visitor-ip-label">Your IP:</span>
      <span className="gm-visitor-ip">{data.ip}</span>
      <span className="gm-visitor-sep">|</span>
      <span className="gm-visitor-country">{country}</span>
      {data.isp && (
        <>
          <span className="gm-visitor-sep">|</span>
          <span className="gm-visitor-isp">{data.isp}</span>
        </>
      )}
      <button type="button" className="gm-visitor-close" aria-label="关闭" title="关闭" onClick={() => setClosed(true)}>
        <X size={12} />
      </button>
    </div>
  )
}

/* ================= 主题菜单 ================= */
function GmThemeMenu({ current, onChange }: { current: ThemeName | null; onChange: (name: ThemeName | null) => void }) {
  return <ThemeSelect value={current} onChange={onChange} buttonClassName="gm-header-btn" />
}

/* ================= 主页面 ================= */
export default function GmApp({
  data,
  onThemeChange,
}: {
  data: ProbePayload
  onThemeChange: (name: ThemeName | null) => void
}) {
  const networkSpeed = useNetworkSpeed()
  const servers = useMemo(() => (data.servers || []) as EnrichedServer[], [data.servers])
  const title = data.title?.trim() || '服务器状态'
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'card' | 'list'>(() => (localStorage.getItem('probe-view') === 'list' ? 'list' : 'card'))
  const [detailIndex, setDetailIndex] = useState<number | null>(null)
  const [colorMode, setColorMode] = useState<'auto' | 'light' | 'dark'>(() => {
    // 优先级: 用户手动切过 > 主控下发(glassmorphism / light / dark) > 默认 auto
    const user = localStorage.getItem('gm-color-mode')
    const master = localStorage.getItem('gm-color-mode-master')
    const saved = user ?? master
    return saved === 'light' || saved === 'dark' ? saved : 'auto'
  })
  const [themeOverride, setThemeOverride] = useState<ThemeName | null>(() => {
    const v = localStorage.getItem('mmwx-probe-theme-override')
    return THEME_OPTIONS.some((opt) => opt.value === v) ? (v as ThemeName) : null
  })

  const toggleColorMode = () => {
    setColorMode((mode) => {
      // auto → light(白色) → dark(黑色) → auto 循环
      const next = mode === 'auto' ? 'light' : mode === 'light' ? 'dark' : 'auto'
      localStorage.setItem('gm-color-mode', next)
      return next
    })
  }

  // auto 模式: 北京时间 6:00-18:00 白天(浅色), 其余夜间(深色); 与 premium auto 同口径
  const resolvedColorMode: 'light' | 'dark' =
    colorMode === 'auto'
      ? (() => {
          const now = new Date()
          const hour = (now.getUTCHours() + 8) % 24
          return hour >= 6 && hour < 18 ? 'light' : 'dark'
        })()
      : colorMode

  useEffect(() => {
    const applyHash = () => {
      const match = /^#\/server\/(\d+)$/.exec(location.hash)
      setDetailIndex(match ? Number(match[1]) : null)
    }
    applyHash()
    window.addEventListener('hashchange', applyHash)
    return () => window.removeEventListener('hashchange', applyHash)
  }, [])

  // 主控下发 glassmorphism light/dark(auto) 实时跟随(主控改主题名每帧写 master; 用户手动切过则不跟随)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const master = localStorage.getItem('gm-color-mode-master')
      if (!localStorage.getItem('gm-color-mode') && master) {
        setColorMode(master === 'light' || master === 'dark' ? master : 'auto')
      }
    }, 30_000)
    // iOS/Safari 后台标签 interval 冻结: 回到前台立即重算一次(auto 时间判断)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setColorMode((mode) => (mode === 'auto' ? 'auto' : mode))
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [])

  // 详情页/弹窗是 portal 到 body 下, 需要在 body 上挂主题类供 CSS 变量覆盖
  useEffect(() => {
    document.body.classList.add('gm-body')
    document.body.classList.toggle('gm-light-body', resolvedColorMode === 'light')
    // 根元素的底色也要跟着明暗走（见 gm.css 的 :root.gm-root）
    document.documentElement.classList.add('gm-root')
    document.documentElement.classList.toggle('gm-light-root', resolvedColorMode === 'light')
    return () => {
      document.body.classList.remove('gm-body', 'gm-light-body')
      document.documentElement.classList.remove('gm-root', 'gm-light-root')
    }
  }, [colorMode])

  const query = search.trim().toLowerCase()
  const visible = servers.filter((server) => {
    if (!query) return true
    const haystack = [server.name, server.region, server.region_name, server.region_city, server.region_country, server.provider_name].filter(Boolean).join(' ').toLowerCase()
    return haystack.includes(query)
  })

  const setViewMode = (mode: 'card' | 'list') => {
    setView(mode)
    localStorage.setItem('probe-view', mode)
  }

  const handleThemeChange = (name: ThemeName | null) => {
    setThemeOverride(name)
    onThemeChange(name)
  }

  return (
    <div className={`gm-app gm-${resolvedColorMode}`}>
      <div className="gm-bg" aria-hidden="true" />
      <header className="gm-header">
        <a className="gm-brand" href="#/" onClick={() => setDetailIndex(null)}>
          {data.logo ? <img src={data.logo} alt="" className="gm-brand-logo" /> : <Activity size={18} className="gm-brand-icon" />}
          <span>{title}</span>
        </a>
        <div className="gm-header-actions">
          <BackgroundToggle className="gm-header-btn" />
          <button
            type="button"
            className="gm-header-btn gm-color-btn"
            title={
              colorMode === 'auto' ? '自动模式(北京时间6-18白天) · 点击切换' : colorMode === 'light' ? '白色模式 · 点击切换' : '黑色模式 · 点击切换'
            }
            aria-label={colorMode === 'auto' ? '自动模式' : colorMode === 'light' ? '白色模式' : '黑色模式'}
            onClick={toggleColorMode}
          >
            {colorMode === 'auto' ? (
              <SunMoon size={18} />
            ) : colorMode === 'light' ? (
              <Sun size={18} />
            ) : (
              <Moon size={18} />
            )}
          </button>
          <GmThemeMenu current={themeOverride} onChange={handleThemeChange} />
          <PasskeyLogin buttonClassName="gm-header-btn" />
        </div>
      </header>

      <main className="gm-main">
        <GmGeneralCards servers={servers} />
        <ForwardOverview data={data} />

        <div className="gm-controls">
          <div className={`gm-search${search ? ' has-text' : ''}`}>
            <Search size={14} className="gm-search-icon" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Escape') setSearch('') }}
              placeholder="搜索名称、地区、IP、CPU"
              aria-label="搜索节点"
            />
            {search && (
              <button type="button" className="gm-search-clear" aria-label="清空搜索" onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>
          <div className="gm-view-switch">
            <button
              type="button"
              className={view === 'card' ? 'active' : ''}
              aria-label="卡片视图"
              aria-pressed={view === 'card'}
              title="卡片视图"
              onClick={() => setViewMode('card')}
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              className={view === 'list' ? 'active' : ''}
              aria-label="列表视图"
              aria-pressed={view === 'list'}
              title="列表视图"
              onClick={() => setViewMode('list')}
            >
              <Table2 size={14} />
            </button>
          </div>
        </div>

        {visible.length ? (
          view === 'card' ? (
            <div className="gm-node-grid">
              {visible.map((server) => (
                <LazyCard key={server.name} className="gm-node-card" name={server.name || '未命名服务器'} estimatedHeight={531}><GmNodeCard server={server} index={servers.indexOf(server)} /></LazyCard>
              ))}
            </div>
          ) : (
            <div className="gm-table-wrap">
              <table className="gm-table">
                <thead>
                  <tr>
                    <th>节点</th>
                    <th>状态</th>
                    <th>CPU</th>
                    <th>内存</th>
                    <th>硬盘</th>
                    <th>流量</th>
                    <th>速度 ↓ / ↑</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((server) => {
                    const index = servers.indexOf(server)
                    return (
                      <tr key={server.name} onClick={() => { location.hash = `#/server/${index}` }}>
                        <td>
                          <span className={`status ${server.online ? 'online' : ''}`} />
                          <Twemoji>{server.name || `服务器 ${index + 1}`}</Twemoji>
                          <UnlockButton server={server} />
                        </td>
                        <td>{server.online ? '在线' : '离线'}</td>
                        <td className="tabular">{server.cpu_pct !== undefined ? `${server.cpu_pct.toFixed(1)}%` : '—'}</td>
                        <td className="tabular">{server.mem_total ? `${pct(server.mem_used, server.mem_total).toFixed(1)}%` : '—'}</td>
                        <td className="tabular">{server.disk_total ? `${pct(server.disk_used, server.disk_total).toFixed(1)}%` : '—'}</td>
                        <td className="tabular">{server.traffic_used !== undefined ? bytes(server.traffic_used, false, server.traffic_unit) : '—'}</td>
                        <td className="tabular">
                          <span className="gm-table-speed-down">{networkSpeed(server.download_speed)}</span>
                          {' / '}
                          <span className="gm-table-speed-up">{networkSpeed(server.upload_speed)}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="gm-empty">暂无符合条件的服务器</div>
        )}
      </main>

      <footer className="gm-footer">
        <div>
          Powered by{' '}
          <a href="https://github.com/chnnic/jiwo-probe" target="_blank" rel="noreferrer">
            <strong>Jiwo Probe</strong>
          </a>
        </div>
        <div>
          Theme by <strong>Glassmorphism</strong>
        </div>
      </footer>

      <GmVisitorBar />

      {detailIndex !== null && servers[detailIndex] && (
        <ServerDetail
          server={servers[detailIndex]}
          index={detailIndex}
          onClose={() => { location.hash = ''; setDetailIndex(null) }}
          showHealthScore={data.show_health_score === true}
        />
      )}
    </div>
  )
}
