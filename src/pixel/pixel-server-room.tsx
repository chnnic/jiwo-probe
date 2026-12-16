import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Eye, EyeOff, RotateCcw, Sparkles } from 'lucide-react'
import { compactNetSpeed, formatNetSpeed } from './format'
import { displayServerName } from '../server-name'
import { cn } from './utils'
import type { ProbeServer } from '../types'
import {
  drawJunctionHub,
  drawPixelCatwalkBridge,
  drawPixelServerRacks,
  drawPixelServerRoomShell,
  getIsoRoomCorners,
  getRackLoadPalette,
  getRegionGeoRank,
  getRegionTheme,
  isPointInIsoRoom,
  resolveContinent,
} from './pixel-room-art'
import {
  LABEL_HEIGHT,
  measureRoomLabel,
  placeLabelStack,
  roomObstacle,
  type LabelBox,
  type RoomLabelColumn,
} from './pixel-room-labels'
import {
  layoutRoomRows,
  overviewArea,
  planRoomRacks,
  RACK_PITCH,
  WALL_HEIGHT,
} from './pixel-room-layout'
import {
  estimateDesktopCardH,
  roomAlert,
  roomLayoutKey,
  serverMetrics,
} from './pixel-room-state'

export interface ServerPopupAnchor {
  serverIndex: number
  /** 桌面/iPad 端为外置标签锚边 X (cardSide==='left' 为卡片右缘, 'right' 为卡片左缘); 手机端为机柜中心 X */
  x: number
  /** 桌面/iPad 端为卡片顶部对齐 Y; 手机端为机柜顶部 Y */
  y: number
  wallSide: 'left' | 'right'
  regionCode: string
  roomTitle: string
  roomFlag: string
  roomServerIndices: number[]
}

export interface RegionPopupAnchor {
  observedAt: number
  roomKey: string
  code: string
  flag: string
  title: string
  servers: ProbeServer[]
  /** 机房在屏幕坐标系中的包围盒(用于避让左右外置服务器名称折线标签!) */
  roomBox: { left: number; right: number; top: number; bottom: number; cx: number }
  hasRightLabels: boolean
}

type CharacterTheme = 'mascot' | 'cat'
type AgentAction = 'walk' | 'run' | 'repair' | 'sleep' | 'happy' | 'fast'

interface RoomServerNode extends ReturnType<typeof serverMetrics> {
  server: ProbeServer
  serverIndex: number
  label: string
  wallSide: 'left' | 'right'
  wx: number
  wy: number
}

interface RegionRoom extends RoomLabelColumn {
  roomKey: string
  code: string
  flag: string
  title: string
  shortTitle: string
  rowIdx: number
  loadPct: number
  cy: number
  tilesLeft: number
  tilesRight: number
  wallH: number
  hasIslandAisle: boolean
  slabLeftText: string
  slabRightText: string
  servers: RoomServerNode[]
  onlineCount: number
  alertNode?: RoomServerNode
  totalSpeedBps: number
}

interface JunctionHubNode {
  id: number
  rowIdx: number
  x: number
  y: number
  isTeleport: boolean
  /** 连接到该中转台的机房索引列表 */
  connectedRooms: number[]
}

interface BridgeSegment {
  roomIdx: number
  hubIdx: number
  x1: number
  y1: number
  x2: number
  y2: number
  speedBps: number
  sortY: number
}

interface TeleportPair {
  hubA: number
  hubB: number
}

interface Waypoint {
  x: number
  y: number
  /** 到达该点后瞬间量子传送到的目标坐标(任意连接点之间均可量子互通传送!) */
  teleportTo?: { x: number; y: number; fromHubId: number; toHubId: number }
}

interface PatrolAgent {
  id: string
  role: 'patrol' | 'repair'
  x: number
  y: number
  vx: number
  facingLeft: boolean
  action: AgentAction
  currentRoomIdx: number
  targetRoomIdx: number
  targetRackIdx: number | null
  waypoints: Waypoint[]
  waitTimer: number
  happyTimer: number
  bubble: string
  walkPhase: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  kind: 'smoke' | 'spark' | 'heart' | 'zzz' | 'teleport'
}

const REGION_ZH: Record<string, string> = {
  HK: '香港',
  TW: '台湾',
  MO: '澳门',
  CN: '中国',
  JP: '东京',
  SG: '新加坡',
  KR: '首尔',
  US: '美国',
  DE: '法兰克福',
  GB: '伦敦',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '悉尼',
  RU: '俄罗斯',
  IN: '印度',
  VN: '越南',
  TH: '泰国',
  MY: '马来',
  PH: '菲律宾',
  TR: '土耳其',
  BR: '巴西',
  OTHER: '未知机房',
}

function codeToFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '🌐'
  return String.fromCodePoint(
    ...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  )
}

function resolveRegionCode(s: ProbeServer): string {
  const raw = (s.region_country || s.region || '').trim()
  const pts = [...raw].map((c) => c.codePointAt(0) || 0)
  if (pts.length === 2 && pts.every((p) => p >= 0x1f1e6 && p <= 0x1f1ff)) {
    return pts.map((p) => String.fromCharCode(p - 0x1f1e6 + 65)).join('')
  }
  const code = raw.split(/[·,\s]+/)[0]?.toUpperCase() || ''
  return /^[A-Z]{2}$/.test(code) ? code : 'OTHER'
}

function mobileLabelsPerRow(room: RegionRoom) {
  if (room.alertNode) return room.servers.length <= 3 ? 1 : 2
  return Math.min(3, Math.max(1, room.servers.length))
}

// 地板侧边和标签上的短网速，与卡片、明细里的网速同一单位（全站网速单位设置）
const compactSpeed = compactNetSpeed

function compactCount(n: number): string {
  if (n >= 10000) return `${(n / 1000).toFixed(0)}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

function loadSprite(src: string): HTMLImageElement {
  const img = new Image()
  img.src = src
  return img
}

export function PixelServerRoom({
  servers,
  zh = true,
  fullScreen = false,
  dispatchServerIndex,
  dispatchSeq,
  selectedServerIndex,
  selectedRegionKey,
  topLeftHud,
  topRightExtra,
  onSelectServer,
  onSelectRegion,
  onAnchorMove,
  onRegionAnchorMove,
}: {
  servers: ProbeServer[]
  zh?: boolean
  fullScreen?: boolean
  dispatchServerIndex?: number | null
  dispatchSeq?: number
  selectedServerIndex?: number | null
  selectedRegionKey?: string | null
  topLeftHud?: ReactNode
  topRightExtra?: ReactNode
  onSelectServer?: (anchor: ServerPopupAnchor | null) => void
  onSelectRegion?: (anchor: RegionPopupAnchor | null) => void
  onAnchorMove?: (pos: { x: number; y: number; wallSide?: 'left' | 'right' }) => void
  onRegionAnchorMove?: (box: RegionPopupAnchor['roomBox']) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [showAllNames, setShowAllNames] = useState(false)
  const [focusedRoom, setFocusedRoom] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [{ width: viewportWidth, height: viewportHeight }, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 700,
  }))
  const [mobileRoomIdx, setMobileRoomIdx] = useState<number>(0)

  const isMobile = viewportWidth < 640
  const isTablet = viewportWidth >= 640 && viewportWidth < 1100
  const isMobileRef = useRef(isMobile)
  const isTabletRef = useRef(isTablet)
  const mobileRoomIdxRef = useRef(mobileRoomIdx)
  const selectedServerRef = useRef(selectedServerIndex)
  const selectedRegionRef = useRef(selectedRegionKey)
  useEffect(() => {
    isMobileRef.current = isMobile
  }, [isMobile])
  useEffect(() => {
    isTabletRef.current = isTablet
  }, [isTablet])
  useEffect(() => {
    mobileRoomIdxRef.current = mobileRoomIdx
  }, [mobileRoomIdx])
  useEffect(() => {
    selectedServerRef.current = selectedServerIndex
    if (selectedServerIndex === null || selectedServerIndex === undefined) {
      selectedCardSideRef.current = null
    }
  }, [selectedServerIndex])
  useEffect(() => {
    selectedRegionRef.current = selectedRegionKey
  }, [selectedRegionKey])

  const charRef = useRef<CharacterTheme>('cat')
  const showAllRef = useRef(showAllNames)
  useEffect(() => {
    showAllRef.current = showAllNames
  }, [showAllNames])

  const camRef = useRef({
    x: 0,
    y: 0,
    zoom: 1,
    minZoom: 0.52,
    initialized: false,
  })
  // 用全景的可视区域排版。拖拽和缩放时标签应跟随机房，不吸附到窗口边缘。
  const overviewRef = useRef<LabelBox>({ x1: -Infinity, y1: -Infinity, x2: Infinity, y2: Infinity })
  const dragRef = useRef<{
    startX: number
    startY: number
    camX: number
    camY: number
    moved: boolean
  } | null>(null)
  const hoverRoomRef = useRef<number>(-1)
  const hoverLabelRef = useRef<number>(-1)
  const selectedCardSideRef = useRef<'left' | 'right' | null>(null)
  const labelHitboxesRef = useRef<
    Array<{ serverIndex: number; roomIdx: number; x1: number; y1: number; x2: number; y2: number }>
  >([])
  const [pointerHovering, setPointerHovering] = useState(false)

  const sprites = useMemo(() => {
    if (typeof window === 'undefined') return null
    const cat = {
      walkFrames: [
        loadSprite('/pixel-probe/cat_walk_0.png'),
        loadSprite('/pixel-probe/cat_walk_1.png'),
        loadSprite('/pixel-probe/cat_walk_2.png'),
        loadSprite('/pixel-probe/cat_walk_3.png'),
      ],
      repair: loadSprite('/pixel-probe/cat_repair.png?v=2'),
      sleep: loadSprite('/pixel-probe/cat_sleep.png?v=2'),
      happy: loadSprite('/pixel-probe/cat_happy.png?v=2'),
      fast: loadSprite('/pixel-probe/cat_fast.png?v=2'),
    }
    return { cat, mascot: cat }
  }, [])

  // 构建「方案 A：全图 0 墙门 + 每行独立 V 型中转连廊 + 紫色量子传送光环 + 双墙紧挨并排机柜」世界图!
  const worldGraph = useMemo(() => {
    const groups = new Map<
      string,
      Array<{ server: ProbeServer; index: number }>
    >()
    servers.forEach((server, index) => {
      const code = resolveRegionCode(server)
      const list = groups.get(code) ?? []
      list.push({ server, index })
      groups.set(code, list)
    })

    // 按「大洲分类 + 洲内地理就近顺序」排序地区(距离近的机房紧挨排到一起!)
    const sortedEntries = [...groups.entries()].sort(
      (a, b) => getRegionGeoRank(a[0]) - getRegionGeoRank(b[0])
    )

    // 同地区超过 18 台时均分成多个机房。
    const chunks: Array<
      ReturnType<typeof planRoomRacks> & {
        roomKey: string
        code: string
        partLabel: string
        continent: ReturnType<typeof resolveContinent>
        items: Array<{ server: ProbeServer; index: number }>
      }
    > = []

    for (const [code, allItems] of sortedEntries) {
      const continent = resolveContinent(code)
      const maxPerRoom = 18
      const parts = Math.max(1, Math.ceil(allItems.length / maxPerRoom))
      const chunkSize = Math.ceil(allItems.length / parts)
      for (let p = 0; p < parts; p++) {
        const items = allItems.slice(p * chunkSize, (p + 1) * chunkSize)
        chunks.push({
          ...planRoomRacks(items.length),
          roomKey: `${code}-${p}`,
          code,
          partLabel: parts > 1 ? ` #${p + 1}` : '',
          continent,
          items,
        })
      }
    }

    const { rows, spanW, spanH } = layoutRoomRows(
      chunks,
      viewportWidth,
      viewportHeight
    )
    const totalRows = rows.length
    const orderedChunks = rows.flatMap(({ items, cy }, row) =>
      items.map(({ room: ch, column }) => ({ ch, row, column, cy }))
    )

    const rooms: RegionRoom[] = orderedChunks.map(({ ch, row, column, cy }) => {
      const { cx } = column
      const wallH = WALL_HEIGHT
      const c = getIsoRoomCorners(cx, cy, ch.tilesLeft, ch.tilesRight)
      const nodes: RoomServerNode[] = ch.items.map(({ server, index }) => {
        const cleanName = displayServerName(server.name, `#${index + 1}`, '')
        return {
          server,
          serverIndex: index,
          label: cleanName,
          ...serverMetrics(server, zh),
          wallSide: 'left',
          wx: cx,
          wy: cy,
        }
      })

      const n = nodes.length
      const wallLeftLen = Math.hypot(c.dL.x, c.dL.y)
      const wallRightLen = Math.hypot(c.dR.x, c.dR.y)
      const { leftCount, rightCount } = ch

      const ulx = c.dL.x / wallLeftLen
      const uly = c.dL.y / wallLeftLen
      const urx = c.dR.x / wallRightLen
      const ury = c.dR.y / wallRightLen

      nodes.forEach((node, si) => {
        if (si < leftCount) {
          const dist = 24 + si * RACK_PITCH
          node.wallSide = 'left'
          node.wx = c.B.x + ulx * dist + 7
          node.wy = c.B.y + uly * dist + 3.5
        } else if (si < leftCount + rightCount) {
          const ri = si - leftCount
          const dist = 24 + ri * RACK_PITCH
          node.wallSide = 'right'
          node.wx = c.B.x + urx * dist - 7
          node.wy = c.B.y + ury * dist + 3.5
        } else {
          const ii = si - leftCount - rightCount
          const fracL = (ii + 1) / (n - leftCount - rightCount + 1)
          node.wallSide = 'left'
          node.wx = c.B.x + c.dL.x * fracL + c.dR.x * 0.54
          node.wy = c.B.y + c.dL.y * fracL + c.dR.y * 0.54
        }
      })

      nodes.sort((a, b) => a.wy - b.wy)

      const onlineNodes = nodes.filter((nd) => nd.server.online)
      const onlineCount = onlineNodes.length
      const loadPct =
        onlineCount > 0
          ? onlineNodes.reduce((acc, nd) => acc + nd.roomLoad, 0) / onlineCount
          : 0
      const alertNode = roomAlert(nodes)
      const downBps = onlineNodes.reduce((a, nd) => a + (nd.server.download_speed ?? 0), 0)
      const upBps = onlineNodes.reduce((a, nd) => a + (nd.server.upload_speed ?? 0), 0)
      const tcpSum = onlineNodes.reduce((a, nd) => a + (nd.server.tcp_connections ?? 0), 0)
      const udpSum = onlineNodes.reduce((a, nd) => a + (nd.server.udp_connections ?? 0), 0)
      const hasConns = onlineNodes.some(
        (nd) =>
          typeof nd.server.tcp_connections === 'number' ||
          typeof nd.server.udp_connections === 'number'
      )

      const slabLeftText =
        onlineCount === 0
          ? 'OFFLINE'
          : `↓${compactSpeed(downBps)} ↑${compactSpeed(upBps)}`
      const slabRightText =
        onlineCount === 0
          ? `0/${nodes.length} OFF`
          : hasConns
            ? `T ${compactCount(tcpSum)} · U ${compactCount(udpSum)}`
            : `${onlineCount}/${nodes.length} ON`

      const totalSpeedBps = downBps + upBps
      const flag = codeToFlag(ch.code)
      const baseName = REGION_ZH[ch.code] ?? ch.code
      const title =
        (REGION_ZH[ch.code] ? `${baseName}${zh ? '机房' : ''}` : ch.code) +
        ch.partLabel
      const shortTitle = baseName + ch.partLabel

      return {
        roomKey: ch.roomKey,
        code: ch.code,
        flag,
        title,
        shortTitle,
        rowIdx: row,
        ...column,
        loadPct,
        cy,
        tilesLeft: ch.tilesLeft,
        tilesRight: ch.tilesRight,
        wallH,
        hasIslandAisle: ch.hasIslandAisle,
        slabLeftText,
        slabRightText,
        servers: nodes,
        onlineCount,
        alertNode,
        totalSpeedBps,
      }
    })

    // 构建每行独立的 2:1 V 型前置中转连廊(100% 只接无墙开放边 SW / SE!)
    const hubs: JunctionHubNode[] = []
    const bridges: BridgeSegment[] = []
    const teleportPairs: TeleportPair[] = []
    const rowHubIndices = new Map<number, number[]>()

    for (let r = 0; r < totalRows; r++) {
      const rowRoomIds = rooms
        .map((rm, idx) => ({ rm, idx }))
        .filter((x) => x.rm.rowIdx === r)
      const myHubs: number[] = []

      if (rowRoomIds.length >= 2) {
        for (let k = 0; k < rowRoomIds.length - 1; k++) {
          const leftId = rowRoomIds[k].idx
          const rightId = rowRoomIds[k + 1].idx
          const ra = rooms[leftId]
          const rb = rooms[rightId]
          const ca = getIsoRoomCorners(ra.cx, ra.cy, ra.tilesLeft, ra.tilesRight)
          const cb = getIsoRoomCorners(rb.cx, rb.cy, rb.tilesLeft, rb.tilesRight)
          // 天桥居于底板图层之下, 从开放前缘正中平顺伸出, 绝不遮挡全宽地板侧边 LED 信息!
          const aSE = { x: (ca.R.x + ca.F.x) / 2, y: (ca.R.y + ca.F.y) / 2 }
          const bSW = { x: (cb.L.x + cb.F.x) / 2, y: (cb.L.y + cb.F.y) / 2 }
          // 严格求 SE(+2,+1) 与 SW(-2,+1) 射线交点 -> 精确 90° 等距中转台!
          const t1 = ((bSW.x - aSE.x) / 2 + (bSW.y - aSE.y)) / 2
          const jx = aSE.x + 2 * Math.max(24, t1)
          const jy = aSE.y + Math.max(24, t1)

          const hubIdx = hubs.length
          hubs.push({
            id: hubIdx,
            rowIdx: r,
            x: jx,
            y: jy,
            isTeleport: true,
            connectedRooms: [leftId, rightId],
          })
          myHubs.push(hubIdx)

          const avgSpeed = (ra.totalSpeedBps + rb.totalSpeedBps) / 2
          bridges.push({
            roomIdx: leftId,
            hubIdx,
            x1: aSE.x,
            y1: aSE.y,
            x2: jx,
            y2: jy,
            speedBps: avgSpeed,
            sortY: Math.max(ra.cy, jy),
          })
          bridges.push({
            roomIdx: rightId,
            hubIdx,
            x1: jx,
            y1: jy,
            x2: bSW.x,
            y2: bSW.y,
            speedBps: avgSpeed,
            sortY: Math.max(rb.cy, jy),
          })
        }
      } else if (rowRoomIds.length === 1 && totalRows > 1) {
        // 单机房行: 在其无墙 SE 前缘外接一颗专属量子传送中转台
        const id = rowRoomIds[0].idx
        const ra = rooms[id]
        const ca = getIsoRoomCorners(ra.cx, ra.cy, ra.tilesLeft, ra.tilesRight)
        const aSE = { x: (ca.R.x + ca.F.x) / 2, y: (ca.R.y + ca.F.y) / 2 }
        const jx = aSE.x + 56
        const jy = aSE.y + 28
        const hubIdx = hubs.length
        hubs.push({
          id: hubIdx,
          rowIdx: r,
          x: jx,
          y: jy,
          isTeleport: true,
          connectedRooms: [id],
        })
        myHubs.push(hubIdx)
        bridges.push({
          roomIdx: id,
          hubIdx,
          x1: aSE.x,
          y1: aSE.y,
          x2: jx,
          y2: jy,
          speedBps: ra.totalSpeedBps,
          sortY: Math.max(ra.cy, jy),
        })
      }

      rowHubIndices.set(r, myHubs)
    }

    // 方案 A 升级: 每个连接点都是「量子传送点 ✨」(跨行按水平就近一一配对展示双向微光粒子,全图任意连接点均可互通瞬移!)
    const seenPairs = new Set<string>()
    const addVisualPair = (a: number, b: number) => {
      const key = a < b ? `${a}-${b}` : `${b}-${a}`
      if (seenPairs.has(key)) return
      seenPairs.add(key)
      teleportPairs.push({ hubA: a, hubB: b })
    }
    for (let r = 0; r < totalRows - 1; r++) {
      const upperHubs = rowHubIndices.get(r) ?? []
      const lowerHubs = rowHubIndices.get(r + 1) ?? []
      if (upperHubs.length === 0 || lowerHubs.length === 0) continue

      for (const ha of upperHubs) {
        let bestB = lowerHubs[0]
        let bestDx = Math.abs(hubs[ha].x - hubs[bestB].x)
        for (const hb of lowerHubs) {
          const dx = Math.abs(hubs[ha].x - hubs[hb].x)
          if (dx < bestDx) {
            bestDx = dx
            bestB = hb
          }
        }
        addVisualPair(ha, bestB)
      }
      for (const hb of lowerHubs) {
        let bestA = upperHubs[0]
        let bestDx = Math.abs(hubs[hb].x - hubs[bestA].x)
        for (const ha of upperHubs) {
          const dx = Math.abs(hubs[hb].x - hubs[ha].x)
          if (dx < bestDx) {
            bestDx = dx
            bestA = ha
          }
        }
        addVisualPair(bestA, hb)
      }
    }

    return {
      rooms,
      hubs,
      bridges,
      teleportPairs,
      spanW,
      spanH,
      layoutKey: roomLayoutKey(rooms),
    }
  }, [servers, zh, viewportWidth, viewportHeight])

  const graphRef = useRef(worldGraph)
  useEffect(() => {
    graphRef.current = worldGraph
    if (mobileRoomIdx >= worldGraph.rooms.length && worldGraph.rooms.length > 0) {
      setMobileRoomIdx(0)
    }
  }, [worldGraph, mobileRoomIdx])

  const agentsRef = useRef<PatrolAgent[]>([])
  const particlesRef = useRef<Particle[]>([])
  const hubFlashRef = useRef<Map<number, number>>(new Map())

  // 寻路算法(Dijkstra 加权最短路: 若角色当前正站在连接点/连桥上则直接从该连接点出发, 绝不折返回左侧旧机房!)
  const buildPath = (
    fromIdx: number,
    toIdx: number,
    graph: typeof worldGraph,
    finalSpot?: { x: number; y: number },
    agentPos?: { x: number; y: number }
  ): Waypoint[] => {
    const { rooms, hubs, bridges } = graph
    if (!rooms[toIdx]) return []

    const R = rooms.length
    let startNode = fromIdx
    let startOnHub: JunctionHubNode | null = null
    if (agentPos && hubs.length > 0) {
      const nearHub = hubs.find(
        (h) => Math.hypot(agentPos.x - h.x, agentPos.y - h.y) < 24
      )
      if (nearHub) {
        startOnHub = nearHub
        startNode = R + nearHub.id
      } else {
        const insideAnyRoom = rooms.some((rm) =>
          isPointInIsoRoom(
            agentPos.x,
            agentPos.y,
            rm.cx,
            rm.cy,
            rm.tilesLeft,
            rm.tilesRight,
            0.1
          )
        )
        if (!insideAnyRoom) {
          let bestHub = hubs[0]
          let bestD = Math.hypot(agentPos.x - bestHub.x, agentPos.y - bestHub.y)
          for (const h of hubs) {
            const d = Math.hypot(agentPos.x - h.x, agentPos.y - h.y)
            if (d < bestD) {
              bestD = d
              bestHub = h
            }
          }
          if (bestD < 120) {
            startOnHub = bestHub
            startNode = R + bestHub.id
          }
        }
      }
    }

    if (!startOnHub && (fromIdx === toIdx || !rooms[fromIdx])) {
      return finalSpot
        ? [finalSpot]
        : [{ x: rooms[toIdx].cx, y: rooms[toIdx].cy + 14 }]
    }

    // 构造混合加权节点图: 0..R-1 为机房, R..R+H-1 为量子传送连接点
    const totalNodes = R + hubs.length
    const adj: Array<Array<{ to: number; w: number }>> = Array.from(
      { length: totalNodes },
      () => []
    )
    const link = (a: number, b: number, w: number) => {
      adj[a].push({ to: b, w })
      adj[b].push({ to: a, w })
    }

    for (const h of hubs) {
      for (const rIdx of h.connectedRooms) {
        link(rIdx, R + h.id, 10)
      }
    }

    // 所有量子传送连接点全网互通(轻微距离惩罚让中间机房优先选择离目标更近的连接点)
    for (let i = 0; i < hubs.length; i++) {
      if (!hubs[i].isTeleport) continue
      for (let j = i + 1; j < hubs.length; j++) {
        if (!hubs[j].isTeleport) continue
        const euclid = Math.hypot(hubs[j].x - hubs[i].x, hubs[j].y - hubs[i].y)
        link(R + hubs[i].id, R + hubs[j].id, 12 + euclid * 0.002)
      }
    }

    // Dijkstra 最短路(从实际所在机房或连接点出发)
    const dist = new Array<number>(totalNodes).fill(Infinity)
    const prev = new Array<number>(totalNodes).fill(-1)
    const visited = new Array<boolean>(totalNodes).fill(false)
    dist[startNode] = 0

    for (let step = 0; step < totalNodes; step++) {
      let u = -1
      let best = Infinity
      for (let i = 0; i < totalNodes; i++) {
        if (!visited[i] && dist[i] < best) {
          best = dist[i]
          u = i
        }
      }
      if (u === -1 || u === toIdx) break
      visited[u] = true
      for (const edge of adj[u]) {
        const nd = dist[u] + edge.w
        if (nd < dist[edge.to]) {
          dist[edge.to] = nd
          prev[edge.to] = u
        }
      }
    }

    const chain: number[] = []
    if (dist[toIdx] < Infinity) {
      let cur = toIdx
      while (cur !== -1) {
        chain.push(cur)
        cur = prev[cur]
      }
      chain.reverse()
    } else {
      chain.push(startNode, toIdx)
    }

    const pts: Waypoint[] = []
    // 若角色正处于连桥半路且目标在连接点的另一侧, 先顺连桥走到连接点再拐入目标机房
    if (
      startOnHub &&
      agentPos &&
      Math.hypot(agentPos.x - startOnHub.x, agentPos.y - startOnHub.y) > 10 &&
      chain.length >= 2 &&
      chain[1] < R
    ) {
      const nextRoomIdx = chain[1]
      const br = bridges.find(
        (b) => b.roomIdx === nextRoomIdx && b.hubIdx === startOnHub.id
      )
      if (br) {
        const isStartRoom =
          Math.hypot(br.x1 - startOnHub.x, br.y1 - startOnHub.y) > 4
        const port = isStartRoom
          ? { x: br.x1, y: br.y1 }
          : { x: br.x2, y: br.y2 }
        const dAgentToPort = Math.hypot(agentPos.x - port.x, agentPos.y - port.y)
        const dHubToPort = Math.hypot(startOnHub.x - port.x, startOnHub.y - port.y)
        if (dAgentToPort > dHubToPort + 6) {
          pts.push({ x: startOnHub.x, y: startOnHub.y })
        }
      }
    }
    for (let k = 0; k < chain.length - 1; k++) {
      const u = chain[k]
      const v = chain[k + 1]
      if (u < R && v >= R) {
        // 机房 -> 开放前缘端口 -> 连接点
        const hubId = v - R
        const br = bridges.find((b) => b.roomIdx === u && b.hubIdx === hubId)
        if (br) {
          const isStartRoom = Math.hypot(br.x1 - hubs[hubId].x, br.y1 - hubs[hubId].y) > 4
          const port = isStartRoom ? { x: br.x1, y: br.y1 } : { x: br.x2, y: br.y2 }
          pts.push(port)
        }
        pts.push({ x: hubs[hubId].x, y: hubs[hubId].y })
      } else if (u >= R && v >= R) {
        // 连接点 -> 量子传送光环瞬移至目标连接点!
        const hubFrom = hubs[u - R]
        const hubTo = hubs[v - R]
        const tpInfo = {
          x: hubTo.x,
          y: hubTo.y,
          fromHubId: hubFrom.id,
          toHubId: hubTo.id,
        }
        if (pts.length > 0) {
          pts[pts.length - 1].teleportTo = tpInfo
        } else {
          pts.push({
            x: hubFrom.x,
            y: hubFrom.y,
            teleportTo: tpInfo,
          })
        }
      } else if (u >= R && v < R) {
        // 连接点 -> 目标机房开放前缘端口 -> 目标机房中央
        const hubId = u - R
        const br = bridges.find((b) => b.roomIdx === v && b.hubIdx === hubId)
        if (br) {
          const isStartRoom = Math.hypot(br.x1 - hubs[hubId].x, br.y1 - hubs[hubId].y) > 4
          const port = isStartRoom ? { x: br.x1, y: br.y1 } : { x: br.x2, y: br.y2 }
          pts.push(port)
        }
        pts.push({ x: rooms[v].cx, y: rooms[v].cy + 14 })
      }
    }

    if (finalSpot) pts.push(finalSpot)
    return pts
  }

  // graphRef 每次刷新都会更新。仅在布局改变时重新放置角色，保留途中坐标与剩余路线。
  useEffect(() => {
    const { rooms } = graphRef.current
    if (!rooms.length) {
      agentsRef.current = []
      return
    }
    if (agentsRef.current.length !== Math.min(2, rooms.length)) {
      const list: PatrolAgent[] = [
        {
          id: 'main',
          role: 'patrol',
          x: rooms[0].cx,
          y: rooms[0].cy + 14,
          vx: 0,
          facingLeft: false,
          action: 'walk',
          currentRoomIdx: 0,
          targetRoomIdx: 0,
          targetRackIdx: 0,
          waypoints: [],
          waitTimer: 1.0,
          happyTimer: 0,
          bubble: zh ? '巡检中~' : 'Patrolling~',
          walkPhase: 0,
        },
      ]
      if (rooms.length >= 2) {
        const alertIdx = rooms.findIndex((r) => r.alertNode)
        const startIdx = alertIdx >= 0 ? alertIdx : rooms.length - 1
        list.push({
          id: 'helper',
          role: 'repair',
          x: rooms[startIdx].cx + 14,
          y: rooms[startIdx].cy + 14,
          vx: 0,
          facingLeft: true,
          action: alertIdx >= 0 ? 'repair' : 'sleep',
          currentRoomIdx: startIdx,
          targetRoomIdx: startIdx,
          targetRackIdx: 0,
          waypoints: [],
          waitTimer: 3.5,
          happyTimer: 0,
          bubble: alertIdx >= 0 ? (zh ? '🔧 抢修中!' : '🔧 Fixing!') : 'Zzz',
          walkPhase: 1.5,
        })
      }
      agentsRef.current = list
    } else {
      for (const a of agentsRef.current) {
        if (a.currentRoomIdx >= rooms.length) a.currentRoomIdx = 0
        if (isMobile && a.role === 'patrol') {
          a.currentRoomIdx = Math.min(mobileRoomIdxRef.current, rooms.length - 1)
        }
        a.targetRoomIdx = a.currentRoomIdx
        const curRoom = rooms[a.currentRoomIdx]
        if (curRoom) {
          a.x = curRoom.cx + (a.role === 'repair' ? 14 : -10)
          a.y = curRoom.cy + 14
          a.waypoints = []
        }
      }
    }
  }, [worldGraph.layoutKey, isMobile, zh])

  // 居中相机(桌面端框选全图,手机端大视野居中当前选中单机房!)
  const resetCamera = useCallback(() => {
    const { rooms, spanW, spanH } = graphRef.current
    if (!rooms.length) return
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    const vw = rect?.width || viewportWidth
    const vh = rect?.height || viewportHeight

    if (isMobileRef.current) {
      const idx = Math.min(mobileRoomIdxRef.current, rooms.length - 1)
      const r = rooms[idx]
      const c = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
      const labelRows = Math.max(1, Math.ceil(r.servers.length / mobileLabelsPerRow(r)))
      const topExtra = 44 + labelRows * 24
      const spanW = c.R.x - c.L.x + 106
      const spanH = c.F.y + 24 - (c.B.y - r.wallH - topExtra) + 28
      const topSafe = 64
      const bottomSafe =
        selectedServerRef.current != null
          ? 216
          : selectedRegionRef.current
            ? 186
            : 74
      const usableH = Math.max(240, vh - topSafe - bottomSafe)
      const usableW = Math.max(240, vw - 74)
      const zoom = Math.max(
        0.74,
        Math.min(1.16, Math.min(usableW / spanW, usableH / spanH))
      )
      camRef.current.zoom = zoom
      camRef.current.minZoom = 0.52
      const boxMidY = (c.B.y - r.wallH - topExtra + (c.F.y + 24)) / 2
      const safeCenterOffsetY = (topSafe - bottomSafe) / 2
      camRef.current.x = -r.cx - 24 / zoom
      camRef.current.y = -boxMidY + safeCenterOffsetY / zoom
      camRef.current.initialized = true
      return
    }

    const area = overviewArea(vw, vh)
    const {
      top: topSafe,
      bottom: bottomSafe,
      left: leftSafe,
      right: rightSafe,
    } = area
    const zoom = Math.min(1.2, area.width / spanW, area.height / spanH)
    camRef.current.zoom = zoom
    camRef.current.minZoom = Math.min(0.52, zoom)
    camRef.current.x = (leftSafe - rightSafe) / (2 * zoom)
    camRef.current.y = (topSafe - bottomSafe) / (2 * zoom)
    overviewRef.current = {
      x1: (leftSafe - vw / 2) / zoom - camRef.current.x,
      x2: (vw / 2 - rightSafe) / zoom - camRef.current.x,
      y1: (topSafe - vh / 2) / zoom - camRef.current.y,
      y2: (vh / 2 - bottomSafe) / zoom - camRef.current.y,
    }
    camRef.current.initialized = true
  }, [viewportWidth, viewportHeight])

  useEffect(() => {
    resetCamera()
  }, [worldGraph.layoutKey, isMobile, isTablet, resetCamera])

  useEffect(() => {
    if (isMobileRef.current) resetCamera()
  }, [mobileRoomIdx, selectedServerIndex, selectedRegionKey, resetCamera])

  // 计算某一侧外置服务器名称标签布局: 所有未展开的同侧服务器标签始终紧凑排列在上方, 绝不被展开卡片挤到下方拉出丑陋长线!
  const computeSideCalloutLayout = (
    r: RegionRoom,
    side: 'left' | 'right',
    expandedServerIdx: number | null | undefined,
    expandedCardSide: 'left' | 'right' | null,
    zoom: number
  ) => {
    const c = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
    const sideNodes = r.servers
      .filter((n) => (r.labelSide ?? n.wallSide) === side)
      .sort((a, b) => {
        // 合并为一列时，让离标签最远的机柜用最上方的引线。
        if (!r.labelSide) return a.wy - b.wy
        return side === 'left' ? b.wx - a.wx : a.wx - b.wx
      })
    // 详情卡受屏幕边缘限制，可能翻转到名称列的另一侧。
    const expandedNode =
      expandedServerIdx !== null &&
      expandedServerIdx !== undefined &&
      expandedCardSide === side
        ? r.servers.find((n) => n.serverIndex === expandedServerIdx)
        : undefined
    const siblingNodes = sideNodes.filter(
      (n) => n.serverIndex !== expandedServerIdx
    )

    const rowGap = 22
    const anchorEdgeX = side === 'left' ? c.L.x - 16 : c.R.x + 16
    const pillCount = siblingNodes.length + (expandedNode ? 1 : 0)
    const totalH = Math.max(0, pillCount - 1) * rowGap
    const startY = c.B.y - r.wallH + 10 - Math.max(0, totalH * 0.25)

    const items: Array<{
      node: RoomServerNode
      isExpanded: boolean
      anchorEdgeX: number
      elbowX: number
      ty: number
      cardTopY: number
      cardH: number
      side: 'left' | 'right'
    }> = []

    // 1) 所有未展开的同侧标签紧凑排在最上方(保持极短整齐折线, 永不跨过下方机房!)
    let curY = startY
    siblingNodes.forEach((node, i) => {
      const elbowX =
        side === 'left'
          ? anchorEdgeX + 12 + (siblingNodes.length - 1 - i) * 5
          : anchorEdgeX - 12 - (siblingNodes.length - 1 - i) * 5
      items.push({
        node,
        isExpanded: false,
        anchorEdgeX,
        elbowX,
        ty: curY,
        cardTopY: curY - 10,
        cardH: 20,
        side,
      })
      curY += rowGap
    })

    // 2) 当前展开的详情卡片紧接在同侧紧凑标签组的下方顺畅展开!
    if (expandedNode) {
      const cardH = estimateDesktopCardH(expandedNode.server, r.servers.length)
      const cardTopY = siblingNodes.length > 0 ? curY - 4 : startY - 12
      const attachY = cardTopY + 22 / zoom
      const elbowX = side === 'left' ? anchorEdgeX + 14 : anchorEdgeX - 14
      items.push({
        node: expandedNode,
        isExpanded: true,
        anchorEdgeX,
        elbowX,
        ty: attachY,
        cardTopY,
        cardH,
        side,
      })
    }

    return { items, anchorEdgeX }
  }

  // 根据当前画布位置自动选择「不挡机房且不出屏」的最佳侧边(绝不晃动画布!)
  const resolveCardSide = (
    r: RegionRoom,
    preferred: 'left' | 'right',
    vw: number
  ): 'left' | 'right' => {
    const c = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
    const cardW = vw < 1100 ? 228 : 248
    const rightLimit = isTabletRef.current ? vw - 94 : vw - 8
    const leftEdgeX = worldToScreen(c.L.x - 16, r.cy).x
    const rightEdgeX = worldToScreen(c.R.x + 16, r.cy).x
    const leftFits = leftEdgeX - cardW >= 8
    const rightFits = rightEdgeX + cardW <= rightLimit
    if (preferred === 'left') {
      if (leftFits) return 'left'
      if (rightFits) return 'right'
      return leftEdgeX >= rightLimit - rightEdgeX ? 'left' : 'right'
    }
    if (rightFits) return 'right'
    if (leftFits) return 'left'
    return rightLimit - rightEdgeX >= leftEdgeX ? 'right' : 'left'
  }

  // 机房内巡检落脚点: 位于机房前中开放地板区, 避开后墙机柜本体且便于气泡居中落在脚下地板内(不挡机柜也不挡底板 LED!)
  const getRackInspectSpot = (r: RegionRoom, node: RoomServerNode) => ({
    x: r.cx + (node.wallSide === 'left' ? -6 : 6),
    y: r.cy + 10,
  })

  // 统一选中某台服务器: 桌面端按方案 1 在外置名称标签处原地手风琴展开(超界时轻柔微移相机), 手机端按方案 2 底部展开 RPG 属性条!
  const selectServerNode = (
    ri: number,
    node: RoomServerNode,
    opts?: { panToRoom?: boolean }
  ) => {
    const graph = graphRef.current
    const r = graph.rooms[ri]
    if (!r) return
    const main = agentsRef.current[0]
    const mobile = isMobileRef.current

    if (mobile || isTabletRef.current) {
      setMobileRoomIdx(ri)
    }
    if (main) {
      main.targetRoomIdx = ri
      main.action = 'run'
      main.bubble = zh ? `💡 检查 ${node.label}` : `💡 Check ${node.label}`
      const spot = getRackInspectSpot(r, node)
      if (mobile) {
        main.currentRoomIdx = ri
        main.x = r.cx
        main.y = r.cy + 16
        main.waypoints = [spot]
      } else {
        main.waypoints = buildPath(main.currentRoomIdx, ri, graph, spot, {
          x: main.x,
          y: main.y,
        })
      }
      main.facingLeft = node.wallSide === 'left'
      main.waitTimer = 6.5
    }

    setToastMsg(
      `${r.flag} ${node.label} · ${node.statusText} · ${formatNetSpeed(node.speedBps)}`
    )
    onSelectRegion?.(null)

    const canvas = canvasRef.current
    if (!canvas || !onSelectServer) return
    const rect = canvas.getBoundingClientRect()
    const vw = rect.width || viewportWidth
    const vh = rect.height || 700

    if (mobile) {
      const pt = worldToScreen(node.wx, node.wy - 42)
      onSelectServer({
        serverIndex: node.serverIndex,
        x: pt.x,
        y: pt.y,
        wallSide: node.wallSide,
        regionCode: r.code,
        roomTitle: r.title,
        roomFlag: r.flag,
        roomServerIndices: r.servers.map((n) => n.serverIndex),
      })
      return
    }

    if (opts?.panToRoom) {
      const roomScreen = worldToScreen(r.cx, r.cy)
      if (
        roomScreen.x < 160 ||
        roomScreen.x > vw - 160 ||
        roomScreen.y < 120 ||
        roomScreen.y > vh - 120
      ) {
        camRef.current.x = -r.cx
        camRef.current.y = -r.cy
      }
    }

    const cardSide = resolveCardSide(r, r.labelSide ?? node.wallSide, vw)
    selectedCardSideRef.current = cardSide
    const layout = computeSideCalloutLayout(
      r,
      cardSide,
      node.serverIndex,
      cardSide,
      camRef.current.zoom
    )
    const entry = layout.items.find((it) => it.node.serverIndex === node.serverIndex)
    const anchorWX = entry ? entry.anchorEdgeX : node.wx
    const anchorWY = entry ? entry.cardTopY : node.wy - 42

    // 绝不晃动/平移整体画面: 卡片始终贴近本机房空旷外侧展示, 同侧其余标签保持紧凑居于卡片上方!
    const pt = worldToScreen(anchorWX, anchorWY)

    onSelectServer({
      serverIndex: node.serverIndex,
      x: pt.x,
      y: pt.y,
      wallSide: cardSide,
      regionCode: r.code,
      roomTitle: r.title,
      roomFlag: r.flag,
      roomServerIndices: r.servers.map((n) => n.serverIndex),
    })
  }

  // 外部列表或卡片内 < 上一台 / 下一台 > 切换某台服务器 -> 派遣角色并原地展开详情
  useEffect(() => {
    if (dispatchServerIndex === null || dispatchServerIndex === undefined) return
    const { rooms } = graphRef.current
    for (let ri = 0; ri < rooms.length; ri++) {
      const node = rooms[ri].servers.find(
        (n) => n.serverIndex === dispatchServerIndex
      )
      if (node) {
        const sameRoom =
          selectedServerRef.current !== null &&
          selectedServerRef.current !== undefined &&
          rooms[ri].servers.some((n) => n.serverIndex === selectedServerRef.current)
        selectServerNode(ri, node, { panToRoom: !sameRoom })
        return
      }
    }
  }, [dispatchServerIndex, dispatchSeq, zh])

  // 手机端 & iPad 端点击右侧地区小窗快速定位/切换机房
  const handleSelectMobileRoom = (ri: number) => {
    setMobileRoomIdx(ri)
    onSelectServer?.(null)
    onSelectRegion?.(null)
    const graph = graphRef.current
    const r = graph.rooms[ri]
    const main = agentsRef.current[0]
    if (!r) return
    if (isMobileRef.current) {
      if (main) {
        main.currentRoomIdx = ri
        main.targetRoomIdx = ri
        main.x = r.cx
        main.y = r.cy + 16
        main.waypoints = []
        main.waitTimer = 3.2
        main.bubble = zh ? `巡检 ${r.shortTitle}~` : `Inspect ${r.code}~`
      }
      return
    }
    // iPad 端: 定位相机至目标机房(避开右侧地区列表)并派遣巡检角色走连桥/量子传送前往!
    camRef.current.x = -r.cx - 42 / camRef.current.zoom
    camRef.current.y = -r.cy + 18 / camRef.current.zoom
    if (main) {
      main.targetRoomIdx = ri
      main.action = 'run'
      main.bubble = zh ? `💡 前往 ${r.shortTitle}!` : `💡 Go ${r.code}!`
      main.waypoints = buildPath(
        main.currentRoomIdx,
        ri,
        graph,
        {
          x: r.cx,
          y: r.cy + 14,
        },
        { x: main.x, y: main.y }
      )
      main.waitTimer = 5.5
    }
    setToastMsg(zh ? `定位至 ${r.flag} ${r.title}` : `Focused ${r.flag} ${r.title}`)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 900
    let height = 400
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(320, Math.round(rect.width))
      height = Math.max(280, Math.round(rect.height))
      setViewport((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      )
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!camRef.current.initialized) resetCamera()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    let raf = 0
    let last = performance.now()
    let t = 0
    let focusSyncTick = 0

    const drawPixelBubble = (
      x: number,
      y: number,
      text: string,
      tone: 'normal' | 'alert' | 'warm',
      placement: 'top' | 'bottom' = 'top'
    ) => {
      ctx.save()
      ctx.font =
        placement === 'bottom'
          ? '600 10px ui-monospace, SFMono-Regular, Menlo, sans-serif'
          : '600 11px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      const tw = ctx.measureText(text).width
      const bw = tw + (placement === 'bottom' ? 12 : 14)
      const bh = placement === 'bottom' ? 18 : 22
      const bx = x - bw / 2
      const by = placement === 'bottom' ? y + 4 : y - bh

      ctx.fillStyle =
        tone === 'alert'
          ? 'rgba(127, 29, 29, 0.94)'
          : tone === 'warm'
            ? 'rgba(30, 41, 59, 0.95)'
            : 'rgba(15, 23, 42, 0.92)'
      ctx.strokeStyle =
        tone === 'alert'
          ? '#f87171'
          : tone === 'warm'
            ? '#f472b6'
            : '#38bdf8'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.roundRect(bx, by, bw, bh, 5)
      ctx.fill()
      ctx.stroke()

      ctx.beginPath()
      if (placement === 'bottom') {
        ctx.moveTo(x - 4, by)
        ctx.lineTo(x + 4, by)
        ctx.lineTo(x, by - 5)
      } else {
        ctx.moveTo(x - 4, by + bh)
        ctx.lineTo(x + 4, by + bh)
        ctx.lineTo(x, by + bh + 5)
      }
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = '#f8fafc'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, x, by + bh / 2 + 0.5)
      ctx.restore()
    }

    // 手机端只显示当前机房，标签排在屋顶上方。
    const mobileLabels = new WeakMap<RoomServerNode, string>()
    const drawMobileCalloutLabels = (r: RegionRoom, ri: number) => {
      const c = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
      const theme = getRegionTheme(r.code)
      ctx.save()
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'

      const maxPerRow = mobileLabelsPerRow(r)
      const topBaseY = c.B.y - r.wallH - 28
      r.servers.forEach((node, idx) => {
        const row = Math.floor(idx / maxPerRow)
        const col = idx % maxPerRow
        const countInRow =
          row === Math.floor((r.servers.length - 1) / maxPerRow)
            ? r.servers.length - row * maxPerRow
            : maxPerRow
        // 整行等宽分配，长名称只截名字，保留完整告警。
        const spacing = 264 / countInRow
        let labelText = mobileLabels.get(node)
        if (!labelText) {
          const suffix = node.labelStatus ? ` · ${node.labelStatus}` : ''
          const name = Array.from(node.label.replace(/^[\u{1F1E6}-\u{1F1FF}]{2}\s*/u, ''))
          let n = Math.min(32, name.length)
          do {
            const short = n < name.length ? '…' + name.slice(-n).join('') : name.join('')
            labelText = short + suffix
            n--
          } while (n > 0 && ctx.measureText(labelText).width > spacing - 17)
          mobileLabels.set(node, labelText)
        }
        const lw = ctx.measureText(labelText).width + 12
        const lh = 19
        const tx = r.cx - 10 + (col - (countInRow - 1) / 2) * spacing
        const ty = topBaseY - (Math.ceil(r.servers.length / maxPerRow) - 1 - row) * 24

        const isSelected = selectedServerRef.current === node.serverIndex
        const pal = getRackLoadPalette(node.loadPct, node.status)
        const lineCol = isSelected ? theme.card.accentHex : pal.on
        const ancX = node.wx
        const ancY = node.wy - 48

        ctx.strokeStyle = lineCol
        ctx.lineWidth = isSelected ? 2 : 1.4
        ctx.beginPath()
        ctx.moveTo(ancX, ancY)
        ctx.lineTo(ancX, ty + lh / 2 + 10)
        ctx.lineTo(tx, ty + lh / 2)
        ctx.stroke()

        ctx.fillStyle = lineCol
        ctx.beginPath()
        ctx.arc(ancX, ancY, isSelected ? 3.5 : 2.8, 0, Math.PI * 2)
        ctx.fill()

        const bx = tx - lw / 2
        const by = ty - lh / 2
        ctx.fillStyle = isSelected ? theme.card.cardBg : 'rgba(15, 23, 42, 0.94)'
        ctx.strokeStyle = lineCol
        ctx.lineWidth = isSelected ? 2 : 1.3
        ctx.beginPath()
        ctx.roundRect(bx, by, lw, lh, 4)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = isSelected ? '#ffffff' : '#f8fafc'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(labelText, tx, ty + 0.5)

        labelHitboxesRef.current.push({
          serverIndex: node.serverIndex,
          roomIdx: ri,
          x1: bx - 4,
          y1: by - 4,
          x2: bx + lw + 4,
          y2: by + lh + 4,
        })
      })
      ctx.restore()
    }

    // 静态画面复用排版结果，猫咪移动、灯光闪烁不触发逐帧避让计算。
    let lastRooms: RegionRoom[] | undefined
    let lastLayoutKey = ''
    const slots = new Map<number, { x: number; y: number; text: string; width: number }>()
    const drawDesktopCalloutLabelsAll = (
      revealedRoomIndices: number[],
      rooms: RegionRoom[],
      signBoxes: LabelBox[]
    ) => {
      ctx.save()
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      const cam = camRef.current
      const view = overviewRef.current
      const layoutKey = [
        view.x1,
        view.y1,
        view.x2,
        view.y2,
        selectedServerRef.current == null ? 0 : cam.zoom,
        selectedServerRef.current,
        selectedCardSideRef.current,
        ...revealedRoomIndices,
      ].join(',')
      const needLayout = rooms !== lastRooms || layoutKey !== lastLayoutKey
      if (needLayout) {
        slots.clear()
        lastRooms = rooms
        lastLayoutKey = layoutKey
      }

      const pendingLines: Array<{
        ancX: number
        ancY: number
        elbowX: number
        anchorEdgeX: number
        ty: number
        lineCol: string
        lineWidth: number
        isExpanded: boolean
        accentHex: string
      }> = []

      const pendingPills: Array<{
        bx: number
        by: number
        lw: number
        lh: number
        ty: number
        labelText: string
        lineCol: string
        fillStyle: string
        lineWidth: number
        textColor: string
        serverIndex: number
        roomIdx: number
      }> = []

      // 所有机房都要让出位置，即使那一间当前没有展开名称。
      const placedBoxes = needLayout ? [...signBoxes] : []
      if (needLayout) {
        for (const r of rooms) {
          const corners = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
          placedBoxes.push(roomObstacle(corners, r.wallH))
        }
        for (const h of graphRef.current.hubs) {
          placedBoxes.push({ x1: h.x - 24, x2: h.x + 24, y1: h.y - 12, y2: h.y + 20 })
        }
        const selected = selectedServerRef.current
        const side = selectedCardSideRef.current
        if (selected != null && side) {
          const r = rooms.find((room) =>
            room.servers.some((n) => n.serverIndex === selected)
          )
          const card = r && computeSideCalloutLayout(r, side, selected, side, cam.zoom)
            .items.find((item) => item.isExpanded)
          if (card) {
            const zoom = cam.zoom
            const cardW = (isTabletRef.current ? 236 : 248) / zoom
            const x = side === 'left' ? card.anchorEdgeX - cardW : card.anchorEdgeX
            placedBoxes.push({
              x1: x,
              x2: x + cardW,
              y1: card.cardTopY,
              y2: card.cardTopY + card.cardH / zoom,
            })
          }
        }
      }

      // 按从上到下、从左到右稳定顺序分配标签槽位,确保每帧结果确定无抖动
      const sortedRevealed = [...revealedRoomIndices].sort((a, b) => {
        const ra = rooms[a]
        const rb = rooms[b]
        if (ra.rowIdx !== rb.rowIdx) return ra.rowIdx - rb.rowIdx
        return ra.cx - rb.cx
      })

      for (const ri of sortedRevealed) {
        const r = rooms[ri]
        const theme = getRegionTheme(r.code)

        for (const side of ['left', 'right'] as const) {
          const { items } = computeSideCalloutLayout(
            r,
            side,
            selectedServerRef.current,
            selectedCardSideRef.current,
            camRef.current.zoom
          )
          if (!items.length) continue
          if (needLayout) {
            const column = {
              ...view,
              x1: Math.max(view.x1, r.labelMinX),
              x2: Math.min(view.x2, r.labelMaxX),
            }
            // 名称留在墙外的可用列内，避免长名字把整列挤到相邻机房上方。
            const available =
              side === 'left'
                ? items[0].anchorEdgeX - column.x1
                : column.x2 - items[0].anchorEdgeX
            const labels = items.filter((item) => !item.isExpanded)
            const requests = labels.map(({ node, anchorEdgeX, ty }) => ({
              side,
              edge: anchorEdgeX,
              y: ty,
              ...measureRoomLabel(
                node.label,
                node.labelStatus,
                available,
                (text) => ctx.measureText(text).width
              ),
            }))
            const points = placeLabelStack(requests, placedBoxes, column)
            labels.forEach(({ node }, i) => {
              const { text, width } = requests[i]
              slots.set(node.serverIndex, { ...points[i], text, width })
            })
          }

          for (const { node, isExpanded, anchorEdgeX, elbowX, ty } of items) {
            const pal = getRackLoadPalette(node.loadPct, node.status)
            const isHovered = hoverLabelRef.current === node.serverIndex
            const lineCol = isExpanded
              ? theme.card.accentHex
              : isHovered
                ? '#e0f2fe'
                : pal.on

            const ancX = node.wx
            const ancY = node.wy - 48

            if (isExpanded) {
              pendingLines.push({
                ancX,
                ancY,
                elbowX,
                anchorEdgeX,
                ty,
                lineCol,
                lineWidth: 2.2,
                isExpanded: true,
                accentHex: theme.card.accentHex,
              })
              continue
            }

            const { x: bx, y: resolvedTy, text: labelText, width: lw } = slots.get(node.serverIndex)!
            const lh = LABEL_HEIGHT
            const by = resolvedTy - lh / 2
            const edge = side === 'left' ? bx + lw : bx
            pendingLines.push({
              ancX,
              ancY,
              elbowX: edge + (elbowX - anchorEdgeX),
              anchorEdgeX: edge,
              ty: resolvedTy,
              lineCol,
              lineWidth: isHovered ? 1.9 : 1.5,
              isExpanded: false,
              accentHex: theme.card.accentHex,
            })

            pendingPills.push({
              bx,
              by,
              lw,
              lh,
              ty: resolvedTy,
              labelText,
              lineCol,
              fillStyle:
                node.status === 'overload'
                  ? 'rgba(127, 29, 29, 0.94)'
                  : isHovered
                    ? 'rgba(30, 41, 59, 0.98)'
                    : 'rgba(15, 23, 42, 0.94)',
              lineWidth: isHovered ? 1.8 : 1.4,
              textColor: isHovered ? '#ffffff' : '#f8fafc',
              serverIndex: node.serverIndex,
              roomIdx: ri,
            })
          }
        }
      }

      // 引线从门牌下方穿过，避免压到地区名或旗帜。
      ctx.save()
      ctx.beginPath()
      const vw = width / cam.zoom
      const vh = height / cam.zoom
      ctx.rect(-vw / 2 - cam.x, -vh / 2 - cam.y, vw, vh)
      for (const box of signBoxes) {
        ctx.rect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1)
      }
      ctx.clip('evenodd')
      for (const ln of pendingLines) {
        ctx.strokeStyle = ln.lineCol
        ctx.lineWidth = ln.lineWidth
        ctx.beginPath()
        ctx.moveTo(ln.ancX, ln.ancY)
        ctx.lineTo(ln.elbowX, ln.ty)
        ctx.lineTo(ln.anchorEdgeX, ln.ty)
        ctx.stroke()

        ctx.fillStyle = ln.lineCol
        ctx.strokeStyle = '#0b1020'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(ln.ancX, ln.ancY, ln.isExpanded ? 3.8 : 3, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()

        if (ln.isExpanded) {
          ctx.fillStyle = ln.accentHex
          ctx.strokeStyle = '#0b1020'
          ctx.lineWidth = 1.2
          ctx.beginPath()
          ctx.arc(ln.anchorEdgeX, ln.ty, 4, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
        }
      }

      ctx.restore()

      // 最后绘制名称，文字始终在引线上方。
      for (const pl of pendingPills) {
        ctx.fillStyle = pl.fillStyle
        ctx.strokeStyle = pl.lineCol
        ctx.lineWidth = pl.lineWidth
        ctx.beginPath()
        ctx.roundRect(pl.bx, pl.by, pl.lw, pl.lh, 4)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = pl.textColor
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(pl.labelText, pl.bx + pl.lw / 2, pl.ty + 0.5)

        labelHitboxesRef.current.push({
          serverIndex: pl.serverIndex,
          roomIdx: pl.roomIdx,
          x1: pl.bx - 2,
          y1: pl.by - 2,
          x2: pl.bx + pl.lw + 2,
          y2: pl.by + pl.lh + 2,
        })
      }

      ctx.restore()
    }

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      t += dt

      const graph = graphRef.current
      const { rooms, hubs, bridges, teleportPairs } = graph
      const agents = agentsRef.current
      const particles = particlesRef.current
      const mobile = isMobileRef.current
      const activeMobileRoom = Math.min(mobileRoomIdxRef.current, Math.max(0, rooms.length - 1))

      // 1. 更新角色 AI 移动与跨层量子传送
      const occupiedRooms = new Set<number>()
      for (const a of agents) {
        if (mobile && a.role === 'repair') continue // 手机端聚焦单机房只显示主角色以免拥挤

        if (a.happyTimer > 0) {
          a.happyTimer -= dt
          a.action = 'happy'
          a.bubble = zh ? '❤️ 呼噜~' : '❤️ Purr~'
          if (Math.random() < 0.14) {
            particles.push({
              x: a.x + (Math.random() - 0.5) * 18,
              y: a.y - 46,
              vx: (Math.random() - 0.5) * 12,
              vy: -22 - Math.random() * 14,
              life: 0,
              maxLife: 1.1,
              kind: 'heart',
            })
          }
          occupiedRooms.add(a.currentRoomIdx)
          continue
        }

        if (a.waypoints.length > 0) {
          const wp = a.waypoints[0]
          const dx = wp.x - a.x
          const dy = wp.y - a.y
          const dist = Math.hypot(dx, dy)
          const moveSpeed = a.action === 'run' ? 260 : 155
          // 低帧率时单步可能超过 12px，避免跑过目标后在连接点两侧来回折返。
          if (dist <= moveSpeed * dt) {
            a.x = wp.x
            a.y = wp.y
            // 抵达量子传送连接点 -> 点亮起止连接点脉冲波纹并释放紫青光粒瞬移至目标连接点!
            if (wp.teleportTo) {
              hubFlashRef.current.set(wp.teleportTo.fromHubId, 0.75)
              hubFlashRef.current.set(wp.teleportTo.toHubId, 0.75)
              for (let k = 0; k < 12; k++) {
                particles.push({
                  x: a.x + (Math.random() - 0.5) * 18,
                  y: a.y - 12 - Math.random() * 24,
                  vx: (Math.random() - 0.5) * 40,
                  vy: -24 - Math.random() * 28,
                  life: 0,
                  maxLife: 0.65,
                  kind: 'teleport',
                })
              }
              a.x = wp.teleportTo.x
              a.y = wp.teleportTo.y
              const destHub = hubs[wp.teleportTo.toHubId]
              if (destHub && destHub.connectedRooms[0] !== undefined) {
                a.currentRoomIdx = destHub.connectedRooms[0]
              }
              for (let k = 0; k < 12; k++) {
                particles.push({
                  x: a.x + (Math.random() - 0.5) * 18,
                  y: a.y - 12 - Math.random() * 24,
                  vx: (Math.random() - 0.5) * 40,
                  vy: -24 - Math.random() * 28,
                  life: 0,
                  maxLife: 0.65,
                  kind: 'teleport',
                })
              }
            }
            a.waypoints.shift()
          } else {
            a.vx = (dx / dist) * moveSpeed
            if (Math.abs(dx) > 1.5) a.facingLeft = dx < 0
            a.x += (dx / dist) * moveSpeed * dt
            a.y += (dy / dist) * moveSpeed * dt
            a.walkPhase += dt * (a.action === 'run' ? 15 : 10)
          }
        } else {
          a.waitTimer -= dt
          const room = rooms[a.currentRoomIdx]
          if (room) {
            const { alertNode } = room
            const isFastRoom =
              room.servers.some((s) => s.status === 'fast') ||
              room.totalSpeedBps >= 20 * 1024 * 1024
            const highTrafficNodes = room.servers.filter((s) => s.trafficPct >= 85)
            const highTraffic =
              highTrafficNodes.length > 0
                ? highTrafficNodes.reduce((a1, b1) =>
                    b1.trafficPct > a1.trafficPct ? b1 : a1
                  )
                : undefined

            if (alertNode && alertNode.status === 'overload') {
              a.action = 'repair'
              a.bubble = `${zh ? '🔧 抢修!' : '🔧 Fix!'} ${alertNode.statusText}`
              if (Math.random() < 0.12) {
                particles.push({
                  x: alertNode.wx + (Math.random() - 0.5) * 14,
                  y: alertNode.wy - 22,
                  vx: (Math.random() - 0.5) * 32,
                  vy: -28 - Math.random() * 20,
                  life: 0,
                  maxLife: 0.6,
                  kind: 'spark',
                })
              }
            } else if (alertNode && alertNode.status === 'offline') {
              a.action = 'repair'
              a.bubble = zh ? '⚡ 服务器离线' : '⚡ Offline'
            } else if (isFastRoom && room.totalSpeedBps > 0) {
              a.action = 'fast'
              a.bubble = zh
                ? `⚡ 满速 ${formatNetSpeed(room.totalSpeedBps)}`
                : `⚡ ${formatNetSpeed(room.totalSpeedBps)}`
            } else if (highTraffic) {
              a.action = 'walk'
              a.bubble = zh
                ? `📦 流量 ${highTraffic.trafficPct.toFixed(0)}%`
                : `📦 Quota ${highTraffic.trafficPct.toFixed(0)}%`
            } else if (a.role === 'repair' && !rooms.some((r) => r.alertNode)) {
              a.action = 'sleep'
              a.bubble = 'Zzz'
              if (Math.random() < 0.04) {
                particles.push({
                  x: a.x + 12,
                  y: a.y - 42,
                  vx: 6,
                  vy: -14,
                  life: 0,
                  maxLife: 1.5,
                  kind: 'zzz',
                })
              }
            } else {
              a.action = 'walk'
              a.bubble = zh ? '巡检中~' : 'Inspecting~'
            }
          }

          if (a.waitTimer <= 0 && rooms.length > 0) {
            if (mobile) {
              // 手机端单机房内巡检各台机柜
              const curR = rooms[activeMobileRoom]
              if (curR && curR.servers.length > 0) {
                const pick =
                  curR.alertNode ?? curR.servers[Math.floor(Math.random() * curR.servers.length)]
                a.currentRoomIdx = activeMobileRoom
                a.targetRoomIdx = activeMobileRoom
                a.action = 'walk'
                a.bubble = zh ? `检查 ${pick.label}` : `Check ${pick.label}`
                a.waypoints = [getRackInspectSpot(curR, pick)]
                a.waitTimer = 3.2
              }
            } else if (rooms.length > 1) {
              let nextIdx = (a.currentRoomIdx + 1) % rooms.length
              let urgent = false
              if (a.role === 'repair') {
                const alertRoomIdx = rooms.findIndex((r) => r.alertNode)
                if (alertRoomIdx >= 0) {
                  nextIdx = alertRoomIdx
                  urgent = alertRoomIdx !== a.currentRoomIdx
                } else {
                  nextIdx = Math.floor(Math.random() * rooms.length)
                }
              }
              const nextRoom = rooms[nextIdx]
              const targetRack = nextRoom.alertNode ?? nextRoom.servers[0]
              const spot = targetRack
                ? getRackInspectSpot(nextRoom, targetRack)
                : { x: nextRoom.cx, y: nextRoom.cy + 14 }

              a.targetRoomIdx = nextIdx
              a.action = urgent ? 'run' : 'walk'
              a.bubble = urgent
                ? zh
                  ? '🔧 紧急抢修!'
                  : '🔧 Alert!'
                : zh
                  ? `前往 ${nextRoom.title}`
                  : `To ${nextRoom.code}`
              a.waypoints = buildPath(a.currentRoomIdx, nextIdx, graph, spot, {
                x: a.x,
                y: a.y,
              })
              a.waitTimer = urgent ? 5.2 : 3.6 + Math.random() * 1.8
            }
          }
        }

        let insideIdx = -1
        for (let ri = 0; ri < rooms.length; ri++) {
          const r = rooms[ri]
          if (isPointInIsoRoom(a.x, a.y, r.cx, r.cy, r.tilesLeft, r.tilesRight, 0.1)) {
            insideIdx = ri
            break
          }
        }
        if (insideIdx >= 0) {
          a.currentRoomIdx = insideIdx
          occupiedRooms.add(insideIdx)
        }
      }

      if (mobile) {
        occupiedRooms.add(activeMobileRoom)
      }

      focusSyncTick++
      if (focusSyncTick % 15 === 0) {
        const focusIdx = mobile
          ? activeMobileRoom
          : (agents[0]?.currentRoomIdx ?? 0)
        if (rooms[focusIdx]) {
          setFocusedRoom(`${rooms[focusIdx].flag} ${rooms[focusIdx].title}`)
        }
      }

      // 过载机柜冒烟
      for (let ri = 0; ri < rooms.length; ri++) {
        if (mobile && ri !== activeMobileRoom) continue
        for (const s of rooms[ri].servers) {
          if (s.status === 'overload' && Math.random() < 0.08) {
            particles.push({
              x: s.wx + (Math.random() - 0.5) * 14,
              y: s.wy - 34,
              vx: (Math.random() - 0.5) * 10,
              vy: -18 - Math.random() * 12,
              life: 0,
              maxLife: 1.4,
              kind: 'smoke',
            })
          }
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.life += dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        if (p.life >= p.maxLife) particles.splice(i, 1)
      }

      // 衰减连接点传送脉冲波纹
      for (const [hId, rem] of hubFlashRef.current.entries()) {
        const nextRem = rem - dt
        if (nextRem <= 0) hubFlashRef.current.delete(hId)
        else hubFlashRef.current.set(hId, nextRem)
      }

      // 2. 清屏绘制深空像素网格 + 闪烁星点
      ctx.clearRect(0, 0, width, height)
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        20,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      )
      bgGrad.addColorStop(0, '#162036')
      bgGrad.addColorStop(1, '#0c111e')
      ctx.fillStyle = bgGrad
      ctx.fillRect(0, 0, width, height)

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.055)'
      ctx.lineWidth = 1
      const gridStep = 36
      for (let x = (camRef.current.x * 0.4) % gridStep; x < width; x += gridStep) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
      for (let y = (camRef.current.y * 0.4) % gridStep; y < height; y += gridStep) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
      for (let si = 0; si < 28; si++) {
        const sx = (((si * 197 + 53) % 997) / 997) * width
        const sy = (((si * 311 + 89) % 991) / 991) * height
        const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + si * 1.3))
        ctx.fillStyle =
          si % 3 === 0
            ? `rgba(125, 211, 252, ${tw})`
            : `rgba(226, 232, 240, ${tw * 0.7})`
        ctx.fillRect(
          Math.round(sx),
          Math.round(sy),
          si % 5 === 0 ? 3 : 2,
          si % 5 === 0 ? 3 : 2
        )
      }

      // 3. 世界相机坐标系
      ctx.save()
      ctx.translate(width / 2, height / 2)
      ctx.scale(camRef.current.zoom, camRef.current.zoom)
      ctx.translate(camRef.current.x, camRef.current.y)

      const roomSignBoxes: LabelBox[] = []
      // 桌面端跨行传送粒子
      if (!mobile) {
        for (const tp of teleportPairs) {
          const ha = hubs[tp.hubA]
          const hb = hubs[tp.hubB]
          if (!ha || !hb) continue
          ctx.save()
          // 双向跨层量子传送微光粒子(下行紫红 + 上行青蓝)
          for (let k = 0; k < 4; k++) {
            const fDown = (t * 0.34 + k / 4) % 1
            const px1 = ha.x + (hb.x - ha.x) * fDown - 3
            const py1 = ha.y + (hb.y - ha.y) * fDown
            ctx.fillStyle = `rgba(232, 121, 249, ${(Math.sin(fDown * Math.PI) * 0.7).toFixed(2)})`
            ctx.fillRect(px1 - 2, py1 - 2, 4, 4)

            const fUp = 1 - ((t * 0.34 + (k + 0.5) / 4) % 1)
            const px2 = ha.x + (hb.x - ha.x) * fUp + 3
            const py2 = ha.y + (hb.y - ha.y) * fUp
            ctx.fillStyle = `rgba(56, 189, 248, ${(Math.sin(fUp * Math.PI) * 0.7).toFixed(2)})`
            ctx.fillRect(px2 - 2, py2 - 2, 4, 4)
          }
          ctx.restore()
        }
      }

      // 3.1 按深度绘制机房(手机端仅绘制当前选中单机房,零跨房连线!)
      const visibleRoomIndices = mobile
        ? rooms[activeMobileRoom]
          ? [activeMobileRoom]
          : []
        : rooms.map((_, i) => i).sort((a, b) => rooms[a].cy - rooms[b].cy)

      // 先画每一行机房,再画紧贴该行开放前缘(SW/SE)的 V 型天桥与菱形中转台(保证天桥平齐盖在开放地板边缘上!)
      const rowNumbers = [...new Set(visibleRoomIndices.map((i) => rooms[i].rowIdx))].sort(
        (a, b) => a - b
      )

      for (const rowNum of rowNumbers) {
        // 图层 1: 先绘制本行的 V 型连廊与菱形中转台(图层位于机房地板底板之下,绝不遮挡全宽地板侧边 LED 信息!)
        if (!mobile) {
          const rowHubs = hubs.filter((h) => h.rowIdx === rowNum)
          const rowHubSet = new Set(rowHubs.map((h) => h.id))
          bridges.forEach((b, bi) => {
            if (!rowHubSet.has(b.hubIdx)) return
            drawPixelCatwalkBridge(ctx, {
              x1: b.x1,
              y1: b.y1,
              x2: b.x2,
              y2: b.y2,
              speedBps: b.speedBps,
              index: bi,
              t,
            })
          })
          for (const h of rowHubs) {
            const flash = Math.min(1, (hubFlashRef.current.get(h.id) ?? 0) / 0.75)
            drawJunctionHub(ctx, { x: h.x, y: h.y, isTeleport: h.isTeleport, t, flash })
          }
        }

        // 图层 2: 再绘制本行所有机房(含完整宽幅地板侧边 LED 屏)与紧挨并排的服务器机柜
        const rowRooms = visibleRoomIndices.filter((i) => rooms[i].rowIdx === rowNum)
        for (const ri of rowRooms) {
          const r = rooms[ri]
          const isLit = occupiedRooms.has(ri) || hoverRoomRef.current === ri
          const isAllOffline = r.onlineCount === 0

          drawPixelServerRoomShell(ctx, {
            cx: r.cx,
            cy: r.cy,
            tilesLeft: r.tilesLeft,
            tilesRight: r.tilesRight,
            wallH: r.wallH,
            regionCode: r.code,
            loadPct: r.loadPct,
            slabLeftText: r.slabLeftText,
            slabRightText: r.slabRightText,
            hasIslandAisle: r.hasIslandAisle,
            isLit: isLit || selectedRegionRef.current === r.roomKey,
            hasAlert: Boolean(r.alertNode),
            isAllOffline,
            t,
          })

          // 屋顶尖角地区门牌(手机端冠顶于服务器标签组最上方, 彻底避免牵引线穿过机房名称!)
          const rc = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
          const signText = `${r.flag} ${r.title} (${r.onlineCount}/${r.servers.length})`
          ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, sans-serif'
          const sw = ctx.measureText(signText).width + 18
          const mobileMaxPerRow = mobileLabelsPerRow(r)
          const mobileLabelRows = Math.max(1, Math.ceil(r.servers.length / mobileMaxPerRow))
          const signCenterX = mobile ? rc.B.x - 10 : rc.B.x
          const sx = signCenterX - sw / 2
          const sy = mobile
            ? rc.B.y - r.wallH - 28 - (mobileLabelRows - 1) * 24 - 36
            : rc.B.y - r.wallH - 30
          const theme = getRegionTheme(r.code)
          ctx.fillStyle = isLit ? 'rgba(30, 41, 59, 0.96)' : 'rgba(15, 23, 42, 0.94)'
          ctx.strokeStyle = isLit
            ? theme.card.accentHex
            : r.alertNode
              ? '#f87171'
              : '#475569'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.roundRect(sx, sy, sw, 21, 4)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle = '#f8fafc'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(signText, signCenterX, sy + 11)
          roomSignBoxes.push({ x1: sx - 4, y1: sy - 3, x2: sx + sw + 4, y2: sy + 24 })

          drawPixelServerRacks(
            ctx,
            r.servers,
            selectedServerRef.current,
            theme.card.accentHex,
            t
          )
        }
      }

      // 图层 3: 外置折线牵引服务器标签(全局跨机房防碰撞排布, 点击「全部名称」时相邻机房标签绝不重叠!)
      labelHitboxesRef.current = []
      const revealedRoomIndices: number[] = []
      for (const ri of visibleRoomIndices) {
        const r = rooms[ri]
        const hasSelected = r.servers.some(
          (n) => n.serverIndex === selectedServerRef.current
        )
        const reveal =
          mobile ||
          showAllRef.current ||
          occupiedRooms.has(ri) ||
          hoverRoomRef.current === ri ||
          hasSelected
        if (reveal) revealedRoomIndices.push(ri)
      }
      if (mobile) {
        for (const ri of revealedRoomIndices) {
          drawMobileCalloutLabels(rooms[ri], ri)
        }
      } else if (revealedRoomIndices.length > 0) {
        drawDesktopCalloutLabelsAll(revealedRoomIndices, rooms, roomSignBoxes)
      }

      // 图层 4: 绘制角色与头顶互动气泡(位于最顶层,确保猫咪/看板娘气泡永不被标签牵引线遮挡!)
      const activeSet = sprites?.[charRef.current]
      const visibleAgents = agents
        .filter((a) => !mobile || a.role === 'patrol')
        .sort((a, b) => a.y - b.y)
      for (const a of visibleAgents) {
        const isMoving = a.waypoints.length > 0
        const frameIdx = Math.floor(a.walkPhase) % 4
        let img: HTMLImageElement | undefined
        if (isMoving) {
          img = activeSet?.walkFrames[frameIdx]
        } else if (a.action === 'walk' || a.action === 'run') {
          img = activeSet?.walkFrames[1]
        } else {
          img = activeSet?.[a.action] ?? activeSet?.walkFrames[1]
        }

        const bob = isMoving ? (frameIdx % 2 === 0 ? 2.5 : 0) : 0
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)'
        ctx.beginPath()
        ctx.ellipse(a.x, a.y + 2, 14, 5.5, 0, 0, Math.PI * 2)
        ctx.fill()

        const drawSize = charRef.current === 'mascot' ? 62 : 52
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.save()
          ctx.translate(a.x, a.y - bob)
          if (a.facingLeft) ctx.scale(-1, 1)
          ctx.imageSmoothingEnabled = false
          ctx.drawImage(img, -drawSize / 2, -drawSize + 6, drawSize, drawSize)
          ctx.restore()
        }

        if (a.bubble) {
          const tone =
            a.action === 'repair'
              ? 'alert'
              : a.action === 'happy'
                ? 'warm'
                : 'normal'
          // 位于机房内部时将气泡移至角色脚下居中地板区, 绝不遮挡后墙服务器机柜与地板侧边 LED!
          let bubbleRoom: RegionRoom | null = null
          for (let ri = 0; ri < rooms.length; ri++) {
            const rm = rooms[ri]
            if (
              isPointInIsoRoom(a.x, a.y, rm.cx, rm.cy, rm.tilesLeft, rm.tilesRight, 0.14) &&
              a.y <= rm.cy + 24
            ) {
              bubbleRoom = rm
              break
            }
          }
          if (bubbleRoom) {
            const bxCenter = bubbleRoom.cx + (a.x - bubbleRoom.cx) * 0.25
            drawPixelBubble(bxCenter, Math.min(a.y + 2, bubbleRoom.cy + 14), a.bubble, tone, 'bottom')
          } else {
            drawPixelBubble(a.x, a.y - drawSize + 2 - bob, a.bubble, tone, 'top')
          }
        }
      }

      // 图层 5: 动态像素粒子(烟雾 / 火花 / 爱心 / Zzz / 量子传送紫青光粒)
      for (const p of particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife)
        ctx.save()
        ctx.globalAlpha = alpha
        if (p.kind === 'smoke') {
          ctx.fillStyle = '#cbd5e1'
          const sz = 4 + (p.life / p.maxLife) * 6
          ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz)
        } else if (p.kind === 'spark') {
          ctx.fillStyle = '#fbbf24'
          ctx.fillRect(p.x - 2, p.y - 2, 4, 4)
        } else if (p.kind === 'teleport') {
          ctx.fillStyle = Math.random() > 0.5 ? '#e879f9' : '#38bdf8'
          ctx.fillRect(p.x - 2.5, p.y - 2.5, 5, 5)
        } else if (p.kind === 'heart') {
          ctx.font = '12px sans-serif'
          ctx.fillText('❤️', p.x, p.y)
        } else if (p.kind === 'zzz') {
          ctx.font = '700 10px ui-monospace, monospace'
          ctx.fillStyle = '#93c5fd'
          ctx.fillText('Z', p.x, p.y)
        }
        ctx.restore()
      }

      ctx.restore()
      raf = requestAnimationFrame(frame)
    }

    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [sprites, zh])

  const worldToScreen = useCallback((wx: number, wy: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: rect.width / 2 + (wx + camRef.current.x) * camRef.current.zoom,
      y: rect.height / 2 + (wy + camRef.current.y) * camRef.current.zoom,
    }
  }, [])

  const getRoomScreenBox = useCallback(
    (r: RegionRoom): RegionPopupAnchor['roomBox'] => {
      const c = getIsoRoomCorners(r.cx, r.cy, r.tilesLeft, r.tilesRight)
      const pL = worldToScreen(c.L.x, c.B.y - r.wallH - 30)
      const pR = worldToScreen(c.R.x, c.F.y + 30)
      const pC = worldToScreen(r.cx, r.cy)
      return {
        left: pL.x,
        right: pR.x,
        top: pL.y,
        bottom: pR.y,
        cx: pC.x,
      }
    },
    [worldToScreen]
  )

  const regionAnchor = useCallback(
    (room: RegionRoom): RegionPopupAnchor => ({
      observedAt: Date.now(),
      roomKey: room.roomKey,
      code: room.code,
      flag: room.flag,
      title: room.title,
      servers: room.servers.map((node) => node.server),
      roomBox: getRoomScreenBox(room),
      hasRightLabels: room.servers.some(
        (node) => (room.labelSide ?? node.wallSide) === 'right'
      ),
    }),
    [getRoomScreenBox]
  )

  // 保持打开的详情跟随实时快照。地区被撤下时关闭卡片，避免继续展示旧数据。
  useEffect(() => {
    if (!selectedRegionKey || !onSelectRegion) return
    const room = worldGraph.rooms.find((item) => item.roomKey === selectedRegionKey)
    onSelectRegion(room ? regionAnchor(room) : null)
  }, [worldGraph, selectedRegionKey, onSelectRegion, regionAnchor])

  const syncSelectedAnchor = () => {
    const { rooms } = graphRef.current
    if (
      selectedServerIndex !== null &&
      selectedServerIndex !== undefined &&
      onAnchorMove
    ) {
      for (const r of rooms) {
        const node = r.servers.find((n) => n.serverIndex === selectedServerIndex)
        if (node) {
          if (isMobileRef.current) {
            onAnchorMove(worldToScreen(node.wx, node.wy - 42))
          } else {
            const side = selectedCardSideRef.current ?? r.labelSide ?? node.wallSide
            const layout = computeSideCalloutLayout(
              r,
              side,
              node.serverIndex,
              side,
              camRef.current.zoom
            )
            const entry = layout.items.find(
              (it) => it.node.serverIndex === node.serverIndex
            )
            const pt = worldToScreen(
              entry ? entry.anchorEdgeX : node.wx,
              entry ? entry.cardTopY : node.wy - 42
            )
            onAnchorMove({ x: pt.x, y: pt.y, wallSide: side })
          }
          break
        }
      }
    }
    if (selectedRegionKey && onRegionAnchorMove) {
      const r = rooms.find((rm) => rm.roomKey === selectedRegionKey)
      if (r) onRegionAnchorMove(getRoomScreenBox(r))
    }
  }

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { wx: 0, wy: 0 }
    const rect = canvas.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    const wx = (sx - rect.width / 2) / camRef.current.zoom - camRef.current.x
    const wy = (sy - rect.height / 2) / camRef.current.zoom - camRef.current.y
    return { wx, wy }
  }

  const handleTapWorld = (clientX: number, clientY: number) => {
    const { wx, wy } = screenToWorld(clientX, clientY)
    const graph = graphRef.current
    const { rooms } = graph
    const agents = agentsRef.current
    const mobile = isMobileRef.current
    const searchRooms = mobile
      ? rooms[mobileRoomIdxRef.current]
        ? [mobileRoomIdxRef.current]
        : []
      : rooms.map((_, i) => i)

    // 1. 点击角色 -> 摸摸头冒爱心
    for (const a of agents) {
      if (mobile && a.role === 'repair') continue
      if (Math.hypot(wx - a.x, wy - (a.y - 26)) < 30) {
        a.happyTimer = 2.6
        setToastMsg(
          charRef.current === 'mascot'
            ? zh
              ? '🌸 摸了摸妙妙屋看板娘的猫耳，心情 +100！'
              : '🌸 Petted Miaomiaowu mascot!'
            : zh
              ? '🐾 摸了摸像素猫工程师，呼噜呼噜~'
              : '🐾 Petted the pixel cat engineer!'
        )
        return
      }
    }

    // 1.5 点击任意外置服务器名称标签 -> 原地展开详情卡(桌面端方案 1) 或切换底部 RPG 属性条(手机端方案 2)!
    for (const hb of labelHitboxesRef.current) {
      if (wx >= hb.x1 && wx <= hb.x2 && wy >= hb.y1 && wy <= hb.y2) {
        const r = rooms[hb.roomIdx]
        const node = r?.servers.find((n) => n.serverIndex === hb.serverIndex)
        if (node) {
          selectServerNode(hb.roomIdx, node)
          return
        }
      }
    }

    // 2. 点击机柜(优先命中距离最近的一台紧挨并排机柜!) -> 在外置名称标签处原地展开卡片(桌面端) / 底部 RPG 条(手机端)
    let bestHit: { ri: number; node: RoomServerNode; dist: number } | null = null
    for (const ri of searchRooms) {
      for (const node of rooms[ri].servers) {
        const d = Math.hypot(wx - node.wx, wy - (node.wy - 20))
        if (d < 24 && (!bestHit || d < bestHit.dist)) {
          bestHit = { ri, node, dist: d }
        }
      }
    }
    if (bestHit) {
      selectServerNode(bestHit.ri, bestHit.node)
      return
    }

    // 3. 点击任意机房 -> 派遣主角色巡检 + 在不遮挡服务器名称标签的合适位置弹出地区汇总详情看板!
    for (const ri of searchRooms) {
      const r = rooms[ri]
      if (isPointInIsoRoom(wx, wy, r.cx, r.cy, r.tilesLeft, r.tilesRight, 0.12)) {
        const main = agents[0]
        if (main) {
          main.targetRoomIdx = ri
          main.action = 'run'
          main.bubble = zh ? `💡 去 ${r.title}!` : `💡 Go ${r.code}!`
          main.waypoints = buildPath(
            main.currentRoomIdx,
            ri,
            graph,
            {
              x: r.cx,
              y: r.cy + 14,
            },
            { x: main.x, y: main.y }
          )
          main.waitTimer = 6
        }
        setToastMsg(
          zh
            ? `已派遣巡检员前往 ${r.flag} ${r.title}`
            : `Dispatched to ${r.flag} ${r.title}`
        )
        onSelectServer?.(null)
        onSelectRegion?.(regionAnchor(r))
        return
      }
    }

    // 3.5 点击任意量子连接点 -> 触发主角色直接量子传送至该连接点!
    if (!mobile) {
      for (const h of graph.hubs) {
        if (Math.hypot(wx - h.x, wy - h.y) < 28) {
          const main = agents[0]
          if (main) {
            const standingHub = graph.hubs.find(
              (hb) => Math.hypot(main.x - hb.x, main.y - hb.y) < 18
            )
            const curRoomHub =
              standingHub ??
              graph.hubs.find((hb) => hb.connectedRooms.includes(main.currentRoomIdx)) ??
              h
            main.action = 'run'
            main.bubble = zh ? '✨ 量子传送!' : '✨ Warp!'
            if (curRoomHub.id === h.id) {
              const br = standingHub
                ? undefined
                : graph.bridges.find(
                    (b) => b.roomIdx === main.currentRoomIdx && b.hubIdx === h.id
                  )
              const port = br
                ? Math.hypot(br.x1 - h.x, br.y1 - h.y) > 4
                  ? { x: br.x1, y: br.y1 }
                  : { x: br.x2, y: br.y2 }
                : null
              main.waypoints = [...(port ? [port] : []), { x: h.x, y: h.y }]
            } else {
              const br = standingHub
                ? undefined
                : graph.bridges.find(
                    (b) => b.roomIdx === main.currentRoomIdx && b.hubIdx === curRoomHub.id
                  )
              const port = br
                ? Math.hypot(br.x1 - curRoomHub.x, br.y1 - curRoomHub.y) > 4
                  ? { x: br.x1, y: br.y1 }
                  : { x: br.x2, y: br.y2 }
                : null
              main.waypoints = [
                ...(port ? [port] : []),
                {
                  x: curRoomHub.x,
                  y: curRoomHub.y,
                  teleportTo: {
                    x: h.x,
                    y: h.y,
                    fromHubId: curRoomHub.id,
                    toHubId: h.id,
                  },
                },
              ]
            }
            if (h.connectedRooms[0] !== undefined) {
              main.targetRoomIdx = h.connectedRooms[0]
            }
            main.waitTimer = 2.6
          }
          hubFlashRef.current.set(h.id, 0.75)
          const linkedNames = h.connectedRooms
            .map((ri) => rooms[ri]?.shortTitle)
            .filter(Boolean)
            .join(' ↔ ')
          setToastMsg(
            zh
              ? `✨ 传送点 #${h.id + 1}（${linkedNames}）· 全图连接点均可互通传送`
              : `✨ Warp Hub #${h.id + 1} (${linkedNames})`
          )
          onSelectServer?.(null)
          onSelectRegion?.(null)
          return
        }
      }
    }

    // 4. 点击空白背景关闭所有浮窗
    onSelectServer?.(null)
    onSelectRegion?.(null)
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-[#0c111e] text-slate-100',
        fullScreen
          ? 'h-svh w-full'
          : 'rounded-2xl border border-slate-700/70 shadow-lg'
      )}
    >
      {/* 交互式 2D 等距像素机房全屏画布(无顶部横栏, 所有按钮以悬浮微件融入画布四角!) */}
      <div
        className={cn(
          'relative w-full',
          fullScreen ? 'h-full' : 'h-[380px] sm:h-[430px]'
        )}
      >
        <canvas
          ref={canvasRef}
          className={cn(
            'block h-full w-full touch-none select-none',
            pointerHovering
              ? 'cursor-pointer'
              : 'cursor-grab active:cursor-grabbing'
          )}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              camX: camRef.current.x,
              camY: camRef.current.y,
              moved: false,
            }
          }}
          onPointerMove={(e) => {
            if (dragRef.current) {
              const dx = e.clientX - dragRef.current.startX
              const dy = e.clientY - dragRef.current.startY
              if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true
              camRef.current.x = dragRef.current.camX + dx / camRef.current.zoom
              camRef.current.y = dragRef.current.camY + dy / camRef.current.zoom
              syncSelectedAnchor()
              return
            }
            if (isMobileRef.current) return
            const { wx, wy } = screenToWorld(e.clientX, e.clientY)
            // 检测是否悬停在外置服务器名称标签上
            let hitLbl = -1
            for (const hb of labelHitboxesRef.current) {
              if (wx >= hb.x1 && wx <= hb.x2 && wy >= hb.y1 && wy <= hb.y2) {
                hitLbl = hb.serverIndex
                break
              }
            }
            hoverLabelRef.current = hitLbl
            const { rooms, hubs } = graphRef.current
            let found = -1
            for (let ri = 0; ri < rooms.length; ri++) {
              const r = rooms[ri]
              if (isPointInIsoRoom(wx, wy, r.cx, r.cy, r.tilesLeft, r.tilesRight, 0.08)) {
                found = ri
                break
              }
            }
            hoverRoomRef.current = found
            const overHub = hubs.some((h) => Math.hypot(wx - h.x, wy - h.y) < 28)
            setPointerHovering(hitLbl >= 0 || found >= 0 || overHub)
          }}
          onPointerUp={(e) => {
            if (dragRef.current && !dragRef.current.moved) {
              handleTapWorld(e.clientX, e.clientY)
            }
            dragRef.current = null
          }}
          onPointerCancel={() => {
            dragRef.current = null
          }}
          onPointerLeave={() => {
            hoverRoomRef.current = -1
            hoverLabelRef.current = -1
            setPointerHovering(false)
          }}
          onWheel={(e) => {
            // React 的滚轮监听是 passive 的，preventDefault 不生效还会每次报错；页面本身不滚动，不需要拦
            const factor = e.deltaY < 0 ? 1.08 : 0.92
            camRef.current.zoom = Math.max(
              camRef.current.minZoom,
              Math.min(1.65, camRef.current.zoom * factor)
            )
            syncSelectedAnchor()
          }}
        />

        {/* 画布内左上角悬浮游戏 HUD 浮岛(iPad/桌面强制单行防折行碰撞, 中间天空 100% 敞开!) */}
        <div className='pointer-events-none absolute top-2.5 left-2.5 z-20 flex max-w-[calc(100vw-165px)] flex-col items-start gap-1.5 sm:top-3 sm:left-3 sm:max-w-[calc(100vw-340px)] xl:max-w-[calc(100vw-470px)]'>
          <div className='pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-xl border border-white/12 bg-slate-950/65 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md'>
            {topLeftHud ?? (
              <span className='inline-flex items-center gap-1.5 font-bold whitespace-nowrap tracking-wide text-cyan-300'>
                <Sparkles className='size-3.5 text-amber-400' />
                {zh ? '喵星工坊' : 'Meow Workshop'}
              </span>
            )}
          </div>
          {(focusedRoom || toastMsg) && (
            <div className='hidden flex-wrap items-center gap-1.5 lg:flex'>
              {focusedRoom && (
                <span className='inline-flex rounded-full border border-white/10 bg-slate-950/55 px-2.5 py-0.5 text-[10.5px] whitespace-nowrap text-slate-300 backdrop-blur-sm'>
                  {zh ? `巡检：${focusedRoom}` : `Inspecting: ${focusedRoom}`}
                </span>
              )}
              {toastMsg && (
                <span className='inline-flex rounded-full border border-emerald-400/30 bg-slate-950/65 px-2.5 py-0.5 text-[10.5px] whitespace-nowrap text-emerald-300 backdrop-blur-sm'>
                  {toastMsg}
                </span>
              )}
            </div>
          )}
        </div>

        {/* 画布内右上角悬浮控制浮岛(iPad 宽度自动切换紧凑图标态, 桌面端展开完整文字!) */}
        <div className='pointer-events-auto absolute top-2.5 right-2.5 z-20 flex items-center gap-1 rounded-xl border border-white/12 bg-slate-950/65 p-1 text-xs shadow-lg backdrop-blur-md sm:top-3 sm:right-3 sm:gap-1.5 sm:p-1.5'>
          {!isMobile && (
            <>
              <button
                type='button'
                onClick={() => setShowAllNames((v) => !v)}
                title={zh ? '切换显示全部服务器名称' : 'Toggle all server names'}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] whitespace-nowrap transition-colors',
                  showAllNames
                    ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                )}
              >
                {showAllNames ? <Eye className='size-3.5' /> : <EyeOff className='size-3.5' />}
                <span className='hidden xl:inline'>{zh ? '全部名称' : 'All names'}</span>
              </button>

              <button
                type='button'
                onClick={resetCamera}
                className='inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] text-slate-300 transition-colors hover:text-white'
                title={zh ? '重置机房视角' : 'Reset camera'}
              >
                <RotateCcw className='size-3' />
              </button>
            </>
          )}

          {topRightExtra}
        </div>

        {/* 手机端 & iPad 端右侧悬浮「地区切换小窗」(一键定位/切换任意地区机房!) */}
        {(isMobile || isTablet) && worldGraph.rooms.length > 0 && (
          <nav
            aria-label={zh ? '切换地区机房' : 'Switch region room'}
            className='pointer-events-auto absolute top-[54px] right-2.5 z-20 flex max-h-[calc(100svh-146px)] w-[76px] flex-col gap-1.5 overflow-y-auto rounded-2xl border border-white/12 bg-slate-950/78 p-1.5 shadow-xl backdrop-blur-md'
          >
            <div className='text-center text-[9px] font-medium tracking-wide text-slate-400'>
              {zh ? '地区切换' : 'Regions'}
            </div>
            {worldGraph.rooms.map((r, ri) => {
              const active = ri === mobileRoomIdx
              const theme = getRegionTheme(r.code)
              const dotClass =
                r.onlineCount === 0
                  ? 'bg-slate-500'
                  : r.alertNode
                    ? 'bg-rose-500'
                    : 'bg-emerald-400'
              return (
                <button
                  key={`${r.code}-${ri}`}
                  type='button'
                  onClick={() => handleSelectMobileRoom(ri)}
                  className={cn(
                    'flex flex-col items-center rounded-xl border px-1 py-1.5 text-center transition-all',
                    active
                      ? 'bg-white/12 text-white shadow-sm'
                      : 'border-white/5 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  )}
                  style={
                    active
                      ? {
                          borderColor: theme.card.accentHex,
                          boxShadow: `0 0 12px ${theme.card.badgeBg}`,
                        }
                      : undefined
                  }
                >
                  <div className='flex items-center gap-1 text-[11px] font-semibold'>
                    <span className={cn('size-1.5 shrink-0 rounded-full', dotClass)} />
                    <span className='max-w-[48px] truncate'>{r.shortTitle}</span>
                  </div>
                  <span
                    className='mt-0.5 text-[10px] tabular-nums'
                    style={{ color: active ? theme.card.accentHex : '#94a3b8' }}
                  >
                    {r.onlineCount}/{r.servers.length}
                  </span>
                </button>
              )
            })}
          </nav>
        )}

        {/* 底部控制条: 手机端为精简重置视角胶囊, 桌面端为操作提示条 */}
        {isMobile ? (
          <div className='pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center'>
            <button
              type='button'
              onClick={resetCamera}
              className='pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/88 px-3.5 py-1.5 text-[11px] font-medium text-sky-300 shadow-2xl backdrop-blur-md active:bg-white/10'
            >
              <RotateCcw className='size-3' />
              <span>{zh ? '重置视角' : 'Reset View'}</span>
            </button>
          </div>
        ) : (
          <div className='pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-3'>
            <div className='rounded-full border border-white/10 bg-slate-950/75 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-sm'>
              {zh
                ? '点击机柜弹出地区详情卡 · 点击机房派遣巡检 · 点击紫色连接点可全图量子互通传送 · 点击小猫摸摸头 · 拖拽平移 / 滚轮缩放'
                : 'Click rack for details · Click room to dispatch · Click any purple hub to warp · Click cat to pet · Drag/Scroll'}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
