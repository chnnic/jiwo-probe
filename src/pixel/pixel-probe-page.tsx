import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gauge,
  HardDrive,
  ListFilter,
  MemoryStick,
  Network,
  PieChart,
  Radio,
  Search,
  Server,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react'
import {
  billingTrafficUsed,
  formatNetSpeed,
  formatTrafficCompact,
  setNetSpeedUnit,
} from './format'
import { usePixelForwardChains } from './use-forward-chains'
import { markUnprobedServers } from './pixel-forward-health'
import {
  connectionTotals,
  formatCapacity,
  latencySummary,
  monthlyCost,
  quotaSummary,
  upcomingExpiries,
} from './pixel-overview'
import { displayServerName } from '../server-name'
import { quotaTrafficUnit } from '../traffic-display'
import { cn } from './utils'
import { PasskeyLogin } from '../PasskeyLogin'
import { ThemeSelect } from '../ThemePicker'
import { getThemeOverride, useProbe } from '../use-probe'
import type {
  ProbePayload as ProbeData,
  ProbeServer,
  ThemeName,
} from '../types'
import { PixelForwardView } from './pixel-forward-view'
import { getRegionTheme } from './pixel-room-art'
import {
  PixelServerRoom,
  type RegionPopupAnchor,
  type ServerPopupAnchor,
} from './pixel-server-room'
import { pixelRouteLines } from './pixel-detail-data'
import { PixelServerDetail } from './pixel-server-detail'
import { estimateDesktopCardH, serverMetrics, serverPing } from './pixel-room-state'
import './pixel-room.css'
import './pixel-jiwo.css'

function pct(used?: number, total?: number): number {
  if (!total || total <= 0 || used === undefined) return 0
  return Math.min(100, Math.max(0, (used / total) * 100))
}

function barColor(v: number): string {
  if (v >= 90) return 'bg-rose-500'
  if (v >= 75) return 'bg-amber-400'
  return 'bg-emerald-400'
}

type CardRouteLine = ReturnType<typeof pixelRouteLines>[number]

/**
 * 回程标签里的 IPv4 / IPv6 标记，与其他主题同一写法：同线只写一遍、接「4·6」；
 * IPv6 走另一条线时另写「v6 线路」（桌面卡片换行写在下面，手机卡片接在后面）；只有 IPv6 结果的标「v6」。
 */
function RouteFamilyMark({
  line,
  inline = false,
}: {
  line: CardRouteLine
  inline?: boolean
}) {
  if (line.same || line.v6Only)
    return (
      <sup className='ml-0.5 text-[7.5px] font-semibold opacity-80'>
        {line.same ? '4·6' : 'v6'}
      </sup>
    )
  if (!line.differs || !line.v6) return null
  return (
    <span
      className={cn(
        'text-[8.5px] font-medium',
        inline ? 'ml-1' : 'block truncate',
        line.v6.premium ? 'text-amber-200' : 'text-slate-400'
      )}
    >
      v6 {line.v6.routeType}
    </span>
  )
}

function ServerNetworkQuality({
  server,
  zh,
}: {
  server: ProbeServer
  zh: boolean
}) {
  const { latency, loss, timedOut, hasLoss } = serverPing(server, zh)
  return (
    <dl
      className='grid grid-cols-[1fr_1fr] divide-x divide-white/10 rounded-lg border border-white/10 bg-white/[0.04] py-1 text-[10.5px] leading-4 whitespace-nowrap'
      title={
        zh
          ? '各探测点平均值，延迟不含超时'
          : 'Target averages, excluding timeouts from latency'
      }
    >
      <div className='flex items-center justify-between gap-1 px-1.5'>
        <dt className='flex items-center gap-1 text-slate-300'>
          <Gauge className='size-3 text-cyan-400' />
          {zh ? '延迟' : 'Latency'}
        </dt>
        <dd className={timedOut ? 'text-rose-300' : 'text-slate-100'}>
          {latency}
        </dd>
      </div>
      <div className='flex items-center justify-between gap-1 px-1.5'>
        <dt className='flex items-center gap-1 text-slate-300'>
          <Activity className='size-3 text-cyan-400' />
          {zh ? '丢包' : 'Loss'}
        </dt>
        <dd className={hasLoss ? 'text-amber-300' : 'text-slate-100'}>
          {loss}
        </dd>
      </div>
    </dl>
  )
}

export function PixelProbePage({
  data,
  isLoading,
  isError,
  zh,
  onThemeChange,
}: {
  data?: ProbeData
  isLoading: boolean
  isError: boolean
  zh: boolean
  /** 访客换主题（本 fork 各主题共用的主题面板） */
  onThemeChange?: (name: ThemeName | null) => void
}) {
  const [viewMode, setViewMode] = useState<'room' | 'forward'>('room')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedAnchor, setSelectedAnchor] =
    useState<ServerPopupAnchor | null>(null)
  const [selectedRegion, setSelectedRegion] =
    useState<RegionPopupAnchor | null>(null)
  const [dispatchIdx, setDispatchIdx] = useState<number | null>(null)
  const [dispatchSeq, setDispatchSeq] = useState(0)
  const triggerDispatch = (index: number) => {
    setDispatchIdx(index)
    setDispatchSeq((n) => n + 1)
  }
  const [isMobileView, setIsMobileView] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  )
  const selectedIdx = selectedAnchor?.serverIndex ?? null

  // 网速单位跟随全站设置；画布里的文字读 format.ts 里记的这一份
  const { networkSpeedUnit } = useProbe()
  setNetSpeedUnit(networkSpeedUnit)

  const rawForwardChains = usePixelForwardChains(data?.forward)
  // 转发链成员不在探针服务器列表里、又没有任何探测结果的是「未探测」，不算故障（与其他主题同一判断）
  const forwardChains = useMemo(
    () => markUnprobedServers(rawForwardChains, new Set((data?.servers ?? []).map((server) => server.name || ''))),
    [rawForwardChains, data?.servers]
  )

  useEffect(() => {
    if (viewMode === 'forward' && forwardChains.length === 0) {
      setViewMode('room')
    }
  }, [viewMode, forwardChains.length])

  const switchViewMode = (mode: 'room' | 'forward') => {
    setViewMode(mode)
    setSelectedAnchor(null)
    setSelectedRegion(null)
    setDrawerOpen(false)
  }

  useEffect(() => {
    const onResize = () => setIsMobileView(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const servers = useMemo(() => data?.servers ?? [], [data?.servers])
  const title = data?.title?.trim() || (zh ? '妙妙屋 X' : 'Miaomiaowu X')
  const logo = data?.logo?.trim() || ''

  const onlineCount = servers.filter((s) => s.online).length
  const totalDown = servers.reduce(
    (sum, s) => sum + (s.online ? (s.download_speed ?? 0) : 0),
    0
  )
  const totalUp = servers.reduce(
    (sum, s) => sum + (s.online ? (s.upload_speed ?? 0) : 0),
    0
  )
  const conns = useMemo(() => connectionTotals(servers), [servers])

  const filteredServers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return servers
      .map((server, index) => ({ server, index }))
      .filter(({ server }) => {
        if (!q) return true
        return (
          (server.name || '').toLowerCase().includes(q) ||
          (server.region || '').toLowerCase().includes(q) ||
          (server.region_country || '').toLowerCase().includes(q)
        )
      })
  }, [servers, search])

  const selectedServer: ProbeServer | undefined =
    selectedIdx !== null ? servers[selectedIdx] : undefined
  const selectedTheme = selectedAnchor
    ? getRegionTheme(selectedAnchor.regionCode)
    : null

  const cardRoutes = selectedServer ? pixelRouteLines(selectedServer) : []
  const detailButton = selectedServer && selectedTheme && selectedAnchor && (
    <PixelServerDetail
      key={`${selectedAnchor.serverIndex}:${selectedServer.name}:${selectedAnchor.regionCode}`}
      server={selectedServer}
      index={selectedAnchor.serverIndex}
      room={selectedAnchor.roomTitle}
      flag={selectedAnchor.roomFlag}
      theme={selectedTheme.card}
      zh={zh}
      historyDays={data?.history_days}
      showHealth={data?.show_health_score === true}
      showPrice={data?.show_price !== false}
    />
  )

  // 桌面/iPad 端(方案 1): 贴近机房外侧展示(绝不平移画布!), iPad 自动避让右侧地区列表
  const popupPos = useMemo(() => {
    if (!selectedAnchor || !selectedServer || typeof window === 'undefined')
      return null
    const vw = window.innerWidth
    const vh = window.innerHeight
    const isTablet = vw >= 640 && vw < 1100
    const cardW = isTablet ? 236 : 248
    const estH = estimateDesktopCardH(
      selectedServer,
      selectedAnchor.roomServerIndices.length
    )
    const rightLimit = isTablet ? vw - 92 : vw - 8
    const rawLeft =
      selectedAnchor.wallSide === 'left'
        ? selectedAnchor.x - cardW
        : selectedAnchor.x
    const left = Math.max(8, Math.min(rightLimit - cardW, rawLeft))
    const top = Math.max(56, Math.min(vh - estH - 40, selectedAnchor.y))
    return { left, top, width: cardW }
  }, [selectedAnchor, selectedServer])

  const roomServerIndices = selectedAnchor?.roomServerIndices ?? []
  const posInRoom =
    selectedIdx !== null ? roomServerIndices.indexOf(selectedIdx) : -1
  const canSwitchInRoom = roomServerIndices.length > 1 && posInRoom >= 0
  const switchRoomServer = (delta: number) => {
    if (!canSwitchInRoom) return
    const nextIdx =
      roomServerIndices[
        (posInRoom + delta + roomServerIndices.length) % roomServerIndices.length
      ]
    triggerDispatch(nextIdx)
  }

  // 地区汇总看板的实时指标聚合 + 绝不遮挡外置服务器名称标签的智能避让定位!
  const regionSummary = useMemo(() => {
    if (!selectedRegion) return null
    const list = selectedRegion.servers
    const online = list.filter((s) => s.online)
    const down = online.reduce((sum, s) => sum + (s.download_speed ?? 0), 0)
    const up = online.reduce((sum, s) => sum + (s.upload_speed ?? 0), 0)
    const conn = connectionTotals(list)
    const lat = latencySummary(list)
    const quota = quotaSummary(list, (s) => billingTrafficUsed(s as ProbeServer))
    const showPrice = data?.show_price !== false
    const cost = showPrice ? monthlyCost(list) : undefined
    const expiries = showPrice
      ? upcomingExpiries(list, selectedRegion.observedAt, 6).filter(
          (e) => e.days <= 30
        )
      : []
    const theme = getRegionTheme(selectedRegion.code)
    return {
      onlineCount: online.length,
      totalCount: list.length,
      down,
      up,
      conn,
      lat,
      quota,
      // 额度合计的进制只看设了限额的服务器（全是十进制才按 1000）
      quotaUnit: quotaTrafficUnit(list),
      cost,
      expiries,
      theme,
    }
  }, [selectedRegion, data?.show_price])

  const regionCardPos = useMemo(() => {
    if (!selectedRegion || typeof window === 'undefined') return null
    const cardW = Math.min(286, window.innerWidth - 24)
    const cardH = 268
    const vw = window.innerWidth
    const vh = window.innerHeight
    const b = selectedRegion.roomBox

    // 策略 1: 若该机房右墙无服务器名称折线标签, 直接挂在右侧外墙边(样式 3 招牌风), 绝对不挡左侧标签!
    if (!selectedRegion.hasRightLabels && b.right + 20 + cardW <= vw - 12) {
      const top = Math.max(60, Math.min(vh - cardH - 46, (b.top + b.bottom) / 2 - cardH / 2))
      return { left: b.right + 20, top, width: cardW }
    }
    // 策略 2: 双墙都有外置折线标签(如香港 5/5)时, 放在机房正下方前角外侧, 100% 避开左右两排折线标签!
    if (b.bottom + 14 + cardH <= vh - 42) {
      const left = Math.max(12, Math.min(vw - cardW - 12, b.cx - cardW / 2))
      return { left, top: b.bottom + 14, width: cardW }
    }
    // 策略 3: 底部空间不足时放在机房屋顶正上方
    const left = Math.max(12, Math.min(vw - cardW - 12, b.cx - cardW / 2))
    const top = Math.max(60, b.top - cardH - 14)
    return { left, top, width: cardW }
  }, [selectedRegion])

  if (!data && (isLoading || isError)) {
    return (
      <div className='flex min-h-svh items-center justify-center bg-[#0c111e] px-6 text-sm text-slate-400'>
        {isError
          ? zh
            ? '探针暂时无法访问'
            : 'Probe is temporarily unavailable'
          : zh
            ? '正在进入喵星工坊…'
            : 'Loading Meow Workshop…'}
      </div>
    )
  }

  // 顶栏右侧：换主题（各主题共用的主题面板）和登录；主控关了登录入口（block_login）时不显示登录
  const accountControls = (
    <>
      {onThemeChange && (
        <ThemeSelect
          value={getThemeOverride()}
          onChange={onThemeChange}
          buttonClassName='pixel-theme-trigger'
        />
      )}
      {!data?.block_login && (
        <div className='[&_button]:h-7 [&_button]:border-white/15 [&_button]:bg-white/5 [&_button]:px-2.5 [&_button]:text-xs [&_button]:text-slate-100 [&_button]:hover:bg-white/15'>
          <PasskeyLogin label={zh ? '登录' : 'Sign In'} />
        </div>
      )}
    </>
  )

  const brandBlock = (
    <div className='flex shrink-0 items-center gap-1.5'>
      {logo ? (
        <img
          src={logo}
          alt=''
          className='h-5 w-auto max-w-[100px] object-contain'
          onError={(e) => {
            e.currentTarget.style.display = 'none'
          }}
        />
      ) : (
        <Sparkles className='size-3.5 shrink-0 text-amber-400' />
      )}
      <span className='text-[13px] font-bold whitespace-nowrap tracking-tight text-white'>
        {title}
      </span>
    </div>
  )

  const modeSwitcher =
    forwardChains.length > 0 ? (
      <div
        role='tablist'
        aria-label={zh ? '切换探针视图' : 'Switch probe view'}
        className='inline-flex shrink-0 items-center rounded-lg border border-white/12 bg-white/5 p-0.5 text-[11px]'
      >
        <button
          type='button'
          role='tab'
          aria-selected={viewMode === 'room'}
          onClick={() => switchViewMode('room')}
          className={cn(
            'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium whitespace-nowrap transition-colors sm:px-2 sm:py-1',
            viewMode === 'room'
              ? 'bg-cyan-500/85 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white'
          )}
        >
          <Server className='hidden size-3 shrink-0 sm:inline' />
          <span className='hidden sm:inline'>{zh ? '机房视图' : 'Rooms'}</span>
          <span className='sm:hidden'>{zh ? '机房' : 'Rooms'}</span>
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={viewMode === 'forward'}
          onClick={() => switchViewMode('forward')}
          className={cn(
            'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium whitespace-nowrap transition-colors sm:px-2 sm:py-1',
            viewMode === 'forward'
              ? 'bg-emerald-400/90 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white'
          )}
        >
          <Radio className='hidden size-3 shrink-0 sm:inline' />
          <span>{zh ? '转发链' : 'Forward'}</span>
        </button>
      </div>
    ) : null

  if (viewMode === 'forward' && forwardChains.length > 0) {
    return (
      <PixelForwardView
        chains={forwardChains}
        zh={zh}
        topLeftHud={
          <div className='flex items-center gap-2'>
            {brandBlock}
            {modeSwitcher}
          </div>
        }
        topRightExtra={
          <div className='flex items-center gap-1.5'>{accountControls}</div>
        }
      />
    )
  }

  return (
    <div className='relative h-svh w-full overflow-hidden bg-[#0c111e] text-slate-100'>
      <PixelServerRoom
        servers={servers}
        zh={zh}
        fullScreen
        dispatchServerIndex={dispatchIdx}
        dispatchSeq={dispatchSeq}
        selectedServerIndex={selectedIdx}
        selectedRegionKey={selectedRegion?.roomKey ?? null}
        onSelectServer={(anchor) => setSelectedAnchor(anchor)}
        onSelectRegion={setSelectedRegion}
        onAnchorMove={(pos) =>
          setSelectedAnchor((prev) =>
            prev
              ? {
                  ...prev,
                  x: pos.x,
                  y: pos.y,
                  wallSide: pos.wallSide ?? prev.wallSide,
                }
              : prev
          )
        }
        onRegionAnchorMove={(box) =>
          setSelectedRegion((prev) => (prev ? { ...prev, roomBox: box } : prev))
        }
        topLeftHud={
          <div className='flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2.5'>
            <div className='flex items-center gap-2'>
              {brandBlock}
              {modeSwitcher}
            </div>

            <span className='hidden h-3.5 w-px shrink-0 bg-white/15 sm:inline-block' />

            {/* 融入左上浮岛的实时核心数值(强制 whitespace-nowrap 防 iPad 宽度折行变高!) */}
            <div className='inline-flex items-center gap-1.5 text-[10px] whitespace-nowrap tabular-nums sm:gap-2 sm:text-[11px]'>
              <span className='inline-flex items-center gap-1'>
                <Server className='size-3 text-emerald-400' />
                <strong className='text-emerald-400'>{onlineCount}</strong>
                <span className='text-slate-400'>/{servers.length}</span>
              </span>
              <span className='text-white/20'>|</span>
              <span className='inline-flex items-center gap-1 sm:gap-1.5'>
                <Activity className='hidden size-3 text-cyan-400 lg:inline' />
                <span className='text-emerald-400'>
                  ↓{formatNetSpeed(totalDown)}
                </span>
                <span className='hidden text-orange-400 xl:inline'>
                  ↑{formatNetSpeed(totalUp)}
                </span>
              </span>
              {conns && (
                <>
                  <span className='hidden text-white/20 xl:inline'>|</span>
                  <span className='hidden items-center gap-1 text-slate-300 xl:inline-flex'>
                    <Network className='size-3 text-sky-400' />
                    {conns.total.toLocaleString()}
                  </span>
                </>
              )}
            </div>
          </div>
        }
        topRightExtra={
          <div className='flex items-center gap-1.5'>
            <button
              type='button'
              onClick={() => setDrawerOpen((v) => !v)}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors sm:px-2.5',
                drawerOpen
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
              )}
            >
              <ListFilter className='size-3.5' />
              <span className='hidden sm:inline'>
                {zh ? `节点 (${servers.length})` : `Nodes (${servers.length})`}
              </span>
              <span className='sm:hidden'>{servers.length}</span>
            </button>
            {accountControls}
          </div>
        }
      />

      {/* 点击机房弹出的「赛博立式地区汇总看板」(样式 3 风格 + 智能避开所有服务器名称折线标签!) */}
      {selectedRegion && regionSummary && regionCardPos && !selectedServer && (
        <aside
          className={cn(
            'absolute z-30 overflow-hidden rounded-2xl border p-3.5 text-xs text-slate-100 backdrop-blur-xl transition-[left,top] duration-150 ease-out',
            isMobileView && 'inset-x-3 bottom-[62px] max-h-[52svh] overflow-y-auto'
          )}
          style={
            isMobileView
              ? {
                  background: regionSummary.theme.card.cardBg,
                  borderColor: regionSummary.theme.card.cardBorder,
                  boxShadow: regionSummary.theme.card.cardShadow,
                }
              : {
                  left: regionCardPos.left,
                  top: regionCardPos.top,
                  width: regionCardPos.width,
                  background: regionSummary.theme.card.cardBg,
                  borderColor: regionSummary.theme.card.cardBorder,
                  boxShadow: regionSummary.theme.card.cardShadow,
                }
          }
        >
          {isMobileView ? (
            <div className='mb-2 flex justify-center'>
              <span
                className='h-1 w-10 rounded-full opacity-90'
                style={{ background: regionSummary.theme.card.accentHex }}
              />
            </div>
          ) : (
            <div
              className='pointer-events-none absolute inset-y-0 left-0 w-[3px]'
              style={{ background: regionSummary.theme.card.accentHex }}
            />
          )}

          <div className='flex items-start justify-between gap-2 border-b border-white/10 pb-2'>
            <div className='min-w-0 flex-1'>
              <div className='flex items-center gap-1.5'>
                <span className='text-sm'>{selectedRegion.flag}</span>
                <h3 className='truncate text-sm font-bold text-white'>
                  {selectedRegion.title}
                </h3>
                <span className='rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] tabular-nums text-emerald-300'>
                  {regionSummary.onlineCount}/{regionSummary.totalCount}
                </span>
              </div>
              <div className='mt-1'>
                <span
                  className='inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium'
                  style={{
                    background: regionSummary.theme.card.badgeBg,
                    color: regionSummary.theme.card.accentHex,
                  }}
                >
                  {zh
                    ? regionSummary.theme.card.styleNameZh
                    : regionSummary.theme.card.styleNameEn}
                </span>
              </div>
            </div>
            <button
              type='button'
              onClick={() => setSelectedRegion(null)}
              className='rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white'
              aria-label={zh ? '关闭地区详情' : 'Close region details'}
            >
              <X className='size-3.5' />
            </button>
          </div>

          <div className='mt-2.5 space-y-2.5 tabular-nums'>
            {/* 网速 & 连接数 */}
            <div className='grid grid-cols-2 divide-x divide-white/10 rounded-xl border border-white/10 bg-white/[0.04] py-2'>
              <div className='px-2.5'>
                <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                  <Activity className='size-3 text-emerald-400' />
                  {zh ? '地区总网速' : 'Total Speed'}
                </div>
                <div className='mt-0.5 font-medium text-emerald-400'>
                  ↓ {formatNetSpeed(regionSummary.down)}
                </div>
                <div className='font-medium text-orange-400'>
                  ↑ {formatNetSpeed(regionSummary.up)}
                </div>
              </div>
              <div className='px-2.5'>
                <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                  <Network className='size-3 text-sky-400' />
                  {zh ? 'TCP / UDP 连接' : 'Connections'}
                </div>
                {regionSummary.conn ? (
                  <>
                    <div className='mt-0.5 text-slate-100'>
                      TCP {regionSummary.conn.tcp.toLocaleString()}
                    </div>
                    <div className='text-slate-400'>
                      UDP {regionSummary.conn.udp.toLocaleString()}
                    </div>
                  </>
                ) : (
                  <div className='mt-1 text-[11px] text-slate-500'>--</div>
                )}
              </div>
            </div>

            {/* 延迟质量 & 月均总金额 */}
            <div className='grid grid-cols-2 gap-2'>
              {regionSummary.lat && (
                <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                  <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                    <Gauge className='size-3 text-cyan-400' />
                    {zh ? '平均延迟' : 'Avg Ping'}
                  </div>
                  <div className='mt-0.5 flex items-baseline gap-1.5'>
                    <span className='font-semibold text-white'>
                      {regionSummary.lat.avgMs !== undefined
                        ? `${regionSummary.lat.avgMs} ms`
                        : '--'}
                    </span>
                    <span className='text-[10px] text-slate-400'>
                      {zh ? '丢包' : 'Loss'} {regionSummary.lat.avgLoss.toFixed(1)}%
                    </span>
                  </div>
                </div>
              )}

              {regionSummary.cost !== undefined && (
                <div className='rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5'>
                  <div className='flex items-center gap-1 text-[10px] text-slate-400'>
                    <Wallet className='size-3 text-amber-400' />
                    {zh ? '月付总金额' : 'Monthly Cost'}
                  </div>
                  <div className='mt-0.5 font-semibold text-amber-300'>
                    ¥{regionSummary.cost.toFixed(2)}
                    <span className='ml-0.5 text-[10px] font-normal text-slate-400'>
                      /{zh ? '月' : 'mo'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 本期总流量额度进度条 */}
            {regionSummary.quota && (
              <div>
                <div className='flex items-center justify-between text-[11px] text-slate-300'>
                  <span className='inline-flex items-center gap-1 text-slate-400'>
                    <PieChart className='size-3' />
                    {zh ? '地区总流量额度' : 'Region Quota'}
                  </span>
                  <span className='font-semibold text-white'>
                    {regionSummary.quota.pct.toFixed(0)}%
                    <span className='ml-1 text-[10px] font-normal text-slate-400'>
                      ({formatTrafficCompact(regionSummary.quota.used, regionSummary.quotaUnit)} /{' '}
                      {formatTrafficCompact(regionSummary.quota.limit, regionSummary.quotaUnit)})
                    </span>
                  </span>
                </div>
                <div className='mt-1 h-1.5 overflow-hidden rounded-full bg-white/10'>
                  <div
                    className={cn(
                      'h-full rounded-full',
                      barColor(regionSummary.quota.pct)
                    )}
                    style={{
                      width: `${Math.min(100, regionSummary.quota.pct)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* 本月/30天待续费提醒 */}
            {regionSummary.expiries.length > 0 && (
              <div className='rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 py-1.5 text-[11px]'>
                <div className='flex items-center justify-between font-medium text-amber-200'>
                  <span className='inline-flex items-center gap-1'>
                    <CalendarClock className='size-3.5 text-amber-400' />
                    {zh
                      ? `30天内待续费 (${regionSummary.expiries.length} 台)`
                      : `Due in 30d (${regionSummary.expiries.length})`}
                  </span>
                  <span className='text-[10px] text-amber-300'>
                    {regionSummary.expiries[0].days <= 0
                      ? zh
                        ? '已到期'
                        : 'Expired'
                      : zh
                        ? `最近 ${regionSummary.expiries[0].days} 天`
                        : `${regionSummary.expiries[0].days}d`}
                  </span>
                </div>
                <div className='mt-0.5 truncate text-[10px] text-amber-100/80'>
                  {regionSummary.expiries
                    .slice(0, 2)
                    .map((e) => `${e.name} (${e.days}d)`)
                    .join(' · ')}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* 服务器详情卡片: 手机端=方案 2(底部紧凑 RPG 属性条); 桌面/iPad 端=方案 1(贴近机房外侧展开, 其余标签紧凑居上不拉长线!) */}
      {selectedServer && selectedTheme && popupPos && selectedAnchor && (
        isMobileView ? (
          <aside
            className='absolute inset-x-2.5 bottom-[60px] z-30 max-h-[calc(100svh-122px)] overflow-y-auto rounded-2xl border px-3 py-2.5 text-xs text-slate-100 backdrop-blur-xl'
            style={{
              background: selectedTheme.card.cardBg,
              borderColor: selectedTheme.card.cardBorder,
              boxShadow: selectedTheme.card.cardShadow,
            }}
          >
            {/* 顶部地区色细高亮条 */}
            <div
              className='pointer-events-none absolute inset-x-6 top-0 h-[2.5px] rounded-full'
              style={{ background: selectedTheme.card.accentHex }}
            />

            {/* 行 1: 状态 + 名称 + 风格标签 + 同房快速切换 + 关闭 */}
            <div className='flex items-center justify-between gap-1.5'>
              <div className='flex min-w-0 flex-1 items-center gap-1.5'>
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    selectedServer.online ? 'bg-emerald-400' : 'bg-rose-500'
                  )}
                />
                <h3 className='truncate text-[12.5px] font-bold text-white'>
                  {displayServerName(
                    selectedServer.name,
                    `#${(selectedIdx ?? 0) + 1}`,
                    selectedAnchor.roomFlag
                  )}
                </h3>
                <span
                  className='hidden shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium min-[450px]:inline-flex'
                  style={{
                    background: selectedTheme.card.badgeBg,
                    color: selectedTheme.card.accentHex,
                  }}
                >
                  {zh
                    ? selectedTheme.card.styleNameZh
                    : selectedTheme.card.styleNameEn}
                </span>
              </div>

              <div className='flex shrink-0 items-center gap-1'>
                {detailButton}
                {canSwitchInRoom && (
                  <div className='inline-flex items-center rounded-md border border-white/10 bg-white/[0.06] text-[10px] tabular-nums'>
                    <button
                      type='button'
                      onClick={() => switchRoomServer(-1)}
                      className='p-1 text-slate-300 active:text-white'
                      aria-label={zh ? '上一台服务器' : 'Previous server'}
                    >
                      <ChevronLeft className='size-3' />
                    </button>
                    <span
                      className='px-1 font-medium'
                      style={{ color: selectedTheme.card.accentHex }}
                    >
                      {posInRoom + 1}/{roomServerIndices.length}
                    </span>
                    <button
                      type='button'
                      onClick={() => switchRoomServer(1)}
                      className='p-1 text-slate-300 active:text-white'
                      aria-label={zh ? '下一台服务器' : 'Next server'}
                    >
                      <ChevronRight className='size-3' />
                    </button>
                  </div>
                )}
                <button
                  type='button'
                  onClick={() => setSelectedAnchor(null)}
                  className='rounded-md p-1 text-slate-400 active:bg-white/10 active:text-white'
                  aria-label={zh ? '关闭详情' : 'Close'}
                >
                  <X className='size-3.5' />
                </button>
              </div>
            </div>

            {selectedServer.online ? (
              <div className='mt-2 space-y-2 tabular-nums'>
                {/* 行 2: 4 格单行 RPG 属性进度条 */}
                <div className='grid grid-cols-4 gap-2'>
                  <div>
                    <div className='flex items-center justify-between text-[9.5px] text-slate-400'>
                      <span>CPU</span>
                      <span className='font-semibold text-white'>
                        {(selectedServer.cpu_pct ?? 0).toFixed(0)}%
                      </span>
                    </div>
                    <div className='mt-1 h-1.5 overflow-hidden rounded-full bg-white/10'>
                      <div
                        className={cn('h-full rounded-full', barColor(selectedServer.cpu_pct ?? 0))}
                        style={{ width: `${Math.min(100, selectedServer.cpu_pct ?? 0)}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className='flex items-center justify-between text-[9.5px] text-slate-400'>
                      <span>{zh ? '内存' : 'Mem'}</span>
                      <span className='font-semibold text-white'>
                        {pct(selectedServer.mem_used, selectedServer.mem_total).toFixed(0)}%
                      </span>
                    </div>
                    <div className='mt-1 h-1.5 overflow-hidden rounded-full bg-white/10'>
                      <div
                        className={cn(
                          'h-full rounded-full',
                          barColor(pct(selectedServer.mem_used, selectedServer.mem_total))
                        )}
                        style={{
                          width: `${pct(selectedServer.mem_used, selectedServer.mem_total)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className='flex items-center justify-between text-[9.5px] text-slate-400'>
                      <span>{zh ? '硬盘' : 'Disk'}</span>
                      <span className='font-semibold text-white'>
                        {pct(selectedServer.disk_used, selectedServer.disk_total).toFixed(0)}%
                      </span>
                    </div>
                    <div className='mt-1 h-1.5 overflow-hidden rounded-full bg-white/10'>
                      <div
                        className={cn(
                          'h-full rounded-full',
                          barColor(pct(selectedServer.disk_used, selectedServer.disk_total))
                        )}
                        style={{
                          width: `${pct(selectedServer.disk_used, selectedServer.disk_total)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className='flex items-center justify-between text-[9.5px] text-slate-400'>
                      <span>{zh ? '流量' : 'Traf'}</span>
                      <span className='truncate font-semibold text-white'>
                        {formatTrafficCompact(
                          billingTrafficUsed(selectedServer),
                          selectedServer.traffic_unit
                        )}
                      </span>
                    </div>
                    <div className='mt-1 h-1.5 overflow-hidden rounded-full bg-white/10'>
                      <div
                        className={cn(
                          'h-full rounded-full',
                          barColor(
                            pct(
                              billingTrafficUsed(selectedServer),
                              selectedServer.traffic_limit
                            )
                          )
                        )}
                        style={{
                          width: `${selectedServer.traffic_limit ? pct(billingTrafficUsed(selectedServer), selectedServer.traffic_limit) : 25}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <ServerNetworkQuality server={selectedServer} zh={zh} />

                {/* 单行紧凑网速 / 连接 / 回程胶囊 */}
                <div className='flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[10.5px]'>
                  <div className='flex items-center gap-2'>
                    <span className='font-medium text-emerald-400'>
                      ↓{formatNetSpeed(selectedServer.download_speed ?? 0)}
                    </span>
                    <span className='font-medium text-orange-400'>
                      ↑{formatNetSpeed(selectedServer.upload_speed ?? 0)}
                    </span>
                  </div>
                  <div className='text-[10px] text-slate-300'>
                    T {(selectedServer.tcp_connections ?? 0).toLocaleString()} · U{' '}
                    {(selectedServer.udp_connections ?? 0).toLocaleString()}
                  </div>
                  {cardRoutes.length > 0 && (
                    <div className='flex items-center gap-1'>
                      {cardRoutes.map((r) => (
                        <span
                          key={r.carrier}
                          title={r.title}
                          className={cn(
                            'rounded px-1 py-0.5 text-[9.5px] font-medium',
                            r.gold
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-white/10 text-slate-300'
                          )}
                        >
                          {r.label[0]}:{r.text}
                          <RouteFamilyMark line={r} inline />
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className='mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300'>
                {zh ? '当前节点已离线 · 巡检员正在尝试重启' : 'Server is offline'}
              </div>
            )}
          </aside>
        ) : (
          <aside
            className='absolute z-30 max-h-[calc(100svh-96px)] overflow-y-auto rounded-xl border p-3 text-xs text-slate-100 backdrop-blur-xl'
            style={{
              left: popupPos.left,
              top: popupPos.top,
              width: popupPos.width,
              background: selectedTheme.card.cardBg,
              borderColor: selectedTheme.card.cardBorder,
              boxShadow: selectedTheme.card.cardShadow,
            }}
          >
            {/* 与外置折线接驳一侧的地区主题发光边条 */}
            <div
              className={cn(
                'pointer-events-none absolute inset-y-0 w-[3px]',
                selectedAnchor.wallSide === 'left' ? 'right-0' : 'left-0'
              )}
              style={{ background: selectedTheme.card.accentHex }}
            />

            <div className='flex items-start justify-between gap-1.5 border-b border-white/10 pb-2'>
              <div className='min-w-0 flex-1'>
                <div className='flex min-w-0 items-center gap-1.5'>
                  <span
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      selectedServer.online ? 'bg-emerald-400' : 'bg-rose-500'
                    )}
                  />
                  <h3 className='truncate text-[13px] font-bold text-white'>
                    {displayServerName(
                      selectedServer.name,
                      `#${(selectedIdx ?? 0) + 1}`,
                      selectedAnchor.roomFlag
                    )}
                  </h3>
                </div>
                <div className='mt-1 flex items-center gap-1.5'>
                  <span
                    className='inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-medium'
                    style={{
                      background: selectedTheme.card.badgeBg,
                      color: selectedTheme.card.accentHex,
                    }}
                  >
                    {zh
                      ? selectedTheme.card.styleNameZh
                      : selectedTheme.card.styleNameEn}
                  </span>
                </div>
              </div>
              <div className='flex shrink-0 items-center gap-1'>
                {detailButton}
                <button
                  type='button'
                  onClick={() => setSelectedAnchor(null)}
                  className='rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white'
                  aria-label={zh ? '关闭详情' : 'Close'}
                >
                  <X className='size-3.5' />
                </button>
              </div>
            </div>

            {selectedServer.online ? (
              <div className='mt-2 space-y-2 tabular-nums'>
                {/* 4 核心指标紧凑 2×2 进度条 */}
                <div className='grid grid-cols-2 gap-x-3 gap-y-1.5'>
                  {typeof selectedServer.cpu_pct === 'number' && (
                    <div>
                      <div className='flex items-center justify-between text-[10px] text-slate-400'>
                        <span className='inline-flex items-center gap-1'>
                          <Cpu className='size-2.5' /> CPU
                        </span>
                        <span className='font-semibold text-white'>
                          {selectedServer.cpu_pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className='mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10'>
                        <div
                          className={cn(
                            'h-full rounded-full',
                            barColor(selectedServer.cpu_pct)
                          )}
                          style={{
                            width: `${Math.min(100, selectedServer.cpu_pct)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {selectedServer.mem_total && selectedServer.mem_total > 0 && (
                    <div>
                      <div className='flex items-center justify-between text-[10px] text-slate-400'>
                        <span className='inline-flex items-center gap-1'>
                          <MemoryStick className='size-2.5' />
                          {zh ? '内存' : 'Mem'}
                        </span>
                        <span className='font-semibold text-white'>
                          {pct(
                            selectedServer.mem_used,
                            selectedServer.mem_total
                          ).toFixed(0)}
                          %
                        </span>
                      </div>
                      <div className='mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10'>
                        <div
                          className={cn(
                            'h-full rounded-full',
                            barColor(
                              pct(
                                selectedServer.mem_used,
                                selectedServer.mem_total
                              )
                            )
                          )}
                          style={{
                            width: `${pct(selectedServer.mem_used, selectedServer.mem_total)}%`,
                          }}
                        />
                      </div>
                      <div className='mt-0.5 truncate text-[9.5px] text-slate-400'>
                        {formatCapacity(
                          selectedServer.mem_used ?? 0,
                          selectedServer.mem_total
                        )}
                      </div>
                    </div>
                  )}

                  {selectedServer.disk_total && selectedServer.disk_total > 0 && (
                    <div>
                      <div className='flex items-center justify-between text-[10px] text-slate-400'>
                        <span className='inline-flex items-center gap-1'>
                          <HardDrive className='size-2.5' />
                          {zh ? '硬盘' : 'Disk'}
                        </span>
                        <span className='font-semibold text-white'>
                          {pct(
                            selectedServer.disk_used,
                            selectedServer.disk_total
                          ).toFixed(0)}
                          %
                        </span>
                      </div>
                      <div className='mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10'>
                        <div
                          className={cn(
                            'h-full rounded-full',
                            barColor(
                              pct(
                                selectedServer.disk_used,
                                selectedServer.disk_total
                              )
                            )
                          )}
                          style={{
                            width: `${pct(selectedServer.disk_used, selectedServer.disk_total)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {(selectedServer.traffic_used !== undefined ||
                    selectedServer.traffic_used_total !== undefined) && (
                    <div>
                      <div className='flex items-center justify-between text-[10px] text-slate-400'>
                        <span className='inline-flex items-center gap-1'>
                          <PieChart className='size-2.5' />
                          {zh ? '流量' : 'Traffic'}
                        </span>
                        <span className='truncate font-semibold text-white'>
                          {formatTrafficCompact(
                            billingTrafficUsed(selectedServer),
                            selectedServer.traffic_unit
                          )}
                        </span>
                      </div>
                      <div className='mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10'>
                        <div
                          className={cn(
                            'h-full rounded-full',
                            barColor(
                              pct(
                                billingTrafficUsed(selectedServer),
                                selectedServer.traffic_limit
                              )
                            )
                          )}
                          style={{
                            width: `${selectedServer.traffic_limit ? pct(billingTrafficUsed(selectedServer), selectedServer.traffic_limit) : 25}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 实时网速与连接 */}
                <div className='grid grid-cols-2 divide-x divide-white/10 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[11px]'>
                  <div className='px-2'>
                    <div className='text-[9.5px] text-slate-400'>
                      {zh ? '实时网速' : 'Speed'}
                    </div>
                    <div className='text-emerald-400'>
                      ↓ {formatNetSpeed(selectedServer.download_speed ?? 0)}
                    </div>
                    <div className='text-orange-400'>
                      ↑ {formatNetSpeed(selectedServer.upload_speed ?? 0)}
                    </div>
                  </div>
                  <div className='px-2'>
                    <div className='text-[9.5px] text-slate-400'>
                      {zh ? '连接数' : 'Conns'}
                    </div>
                    <div className='text-slate-200'>
                      T {(selectedServer.tcp_connections ?? 0).toLocaleString()}
                    </div>
                    <div className='text-slate-400'>
                      U {(selectedServer.udp_connections ?? 0).toLocaleString()}
                    </div>
                  </div>
                </div>

                <ServerNetworkQuality server={selectedServer} zh={zh} />

                {/* 三网回程徽章(单行紧凑, 绝不折成两行拉高卡片!) */}
                {cardRoutes.length > 0 && (
                  <div className='grid grid-cols-3 gap-1'>
                    {cardRoutes.map((r) => (
                      <div
                        key={r.carrier}
                        title={r.title}
                        className={cn(
                          'truncate rounded-md border px-1 py-0.5 text-center text-[9.5px] leading-tight',
                          r.gold
                            ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                            : 'border-white/10 bg-white/5 text-slate-300'
                        )}
                      >
                        <span className='opacity-75'>{r.label[0]}:</span>
                        <strong className='font-semibold'>{r.text}</strong>
                        <RouteFamilyMark line={r} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className='mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300'>
                {zh ? '当前节点已离线' : 'Server is offline'}
              </div>
            )}

            {/* 同机房多台服务器快捷手风琴切换条 */}
            {canSwitchInRoom && (
              <div className='mt-2 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.04] px-1.5 py-1 text-[10.5px] tabular-nums'>
                <button
                  type='button'
                  onClick={() => switchRoomServer(-1)}
                  className='inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-slate-300 hover:bg-white/10 hover:text-white'
                >
                  <ChevronLeft className='size-3' />
                  <span>{zh ? '上一台' : 'Prev'}</span>
                </button>
                <span
                  className='font-medium'
                  style={{ color: selectedTheme.card.accentHex }}
                >
                  {posInRoom + 1} / {roomServerIndices.length}
                </span>
                <button
                  type='button'
                  onClick={() => switchRoomServer(1)}
                  className='inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-slate-300 hover:bg-white/10 hover:text-white'
                >
                  <span>{zh ? '下一台' : 'Next'}</span>
                  <ChevronRight className='size-3' />
                </button>
              </div>
            )}
          </aside>
        )
      )}

      {/* 右侧可折叠节点抽屉(全高贴合全屏画布, 点击节点立刻派遣角色跨天桥跑去对应机房) */}
      {drawerOpen && (
        <aside className='absolute inset-y-0 right-0 z-40 flex w-[min(340px,90vw)] flex-col border-l border-white/10 bg-slate-950/92 backdrop-blur-xl'>
          <div className='flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5'>
            <label className='flex h-8 flex-1 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-300'>
              <Search className='size-3.5 shrink-0 text-slate-400' />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={zh ? '搜索节点并派遣巡检…' : 'Search & dispatch…'}
                className='w-full bg-transparent text-white outline-none placeholder:text-slate-400'
              />
            </label>
            <button
              type='button'
              onClick={() => setDrawerOpen(false)}
              className='rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white'
            >
              <X className='size-4' />
            </button>
          </div>
          <div className='flex-1 space-y-2 overflow-y-auto p-3'>
            {filteredServers.map(({ server: s, index }) => {
              const { status, statusText } = serverMetrics(s, zh)
              const active = selectedIdx === index
              return (
                <button
                  key={index}
                  type='button'
                  onClick={() => {
                    triggerDispatch(index)
                    setDrawerOpen(false)
                  }}
                  className={cn(
                    'w-full rounded-xl border p-2.5 text-left text-xs transition-colors',
                    active
                      ? 'border-cyan-400/60 bg-cyan-500/15'
                      : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                  )}
                >
                  <div className='flex items-center justify-between gap-2'>
                    <div className='flex min-w-0 items-center gap-2'>
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          s.online ? 'bg-emerald-400' : 'bg-rose-500'
                        )}
                      />
                      <span className='truncate font-semibold text-white'>
                        {displayServerName(
                          s.name,
                          `#${index + 1}`,
                          s.region || ''
                        )}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 text-[11px] tabular-nums',
                        status === 'overload' ? 'font-semibold text-rose-400' : 'text-slate-400'
                      )}
                    >
                      {statusText}
                    </span>
                  </div>
                  {s.online && (
                    <div className='mt-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums'>
                      <span className='text-emerald-400'>
                        ↓ {formatNetSpeed(s.download_speed ?? 0)}
                      </span>
                      <span className='text-orange-400'>
                        ↑ {formatNetSpeed(s.upload_speed ?? 0)}
                      </span>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </aside>
      )}
    </div>
  )
}
