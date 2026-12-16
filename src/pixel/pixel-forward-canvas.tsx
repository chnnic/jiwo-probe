import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  ForwardChainData,
  ForwardChainGroupData,
  ForwardChainRoute,
  ForwardChainServerData,
} from '../types'
import { cn } from './utils'
import {
  getServerRackState,
  isUnprobed,
  type RackHealthState,
} from './pixel-forward-health'

export type PixelForwardChain = ForwardChainData & {
  availability_24h?: number | null
  jitter_ms?: number | null
  cells?: string
  speed_up?: number | null
  speed_down?: number | null
}

export type ForwardInspectSelection =
  | {
      kind: 'group'
      groupName: string
      role: 'entry' | 'mid' | 'exit'
      toNextMs: number
      lossPct?: number
      servers: ForwardChainServerData[]
      isInferredMid?: boolean
      x: number
      y: number
    }
  | {
      kind: 'splitter'
      policy: string
      failoverMs?: number
      routes: ForwardChainRoute[]
      x: number
      y: number
    }

type CharacterTheme = 'mascot' | 'cat'

interface WorkshopBox {
  id: string
  name: string
  role: 'entry' | 'mid' | 'exit'
  accent: string
  bg: string
  innerBg: string
  x: number
  y: number
  w: number
  h: number
  toNextMs: number
  lossPct?: number
  servers: ForwardChainServerData[]
  isActiveRoute: boolean
  isEntryWithArms?: boolean
  isInferredMid?: boolean
  routeColors?: Record<string, string>
  assignedServers?: string[]
}

const ROUTE_PALETTE = [
  '#34d399', // 翡翠绿
  '#fbbf24', // 琥珀金
  '#38bdf8', // 天空蓝
  '#c084fc', // 霓虹紫
  '#fb7185', // 珊瑚粉
  '#2dd4bf', // 湖水青
]

interface SplitterBox {
  x: number
  y: number
  w: number
  h: number
  policy: string
  failoverMs?: number
  inputServers: ForwardChainServerData[]
  routes: ForwardChainRoute[]
  routeColors: Record<string, string>
}

interface BeltPath {
  id: string
  pts: Array<{ x: number; y: number }>
  active: boolean
  color: string
  latencyMs: number
  lossPct: number
  label?: string
  speedFactor: number
  /** 在某条垂直传送带下方穿过时的黄黑地下穿层隧道信息 */
  tunnel?: {
    x1: number
    x2: number
    y: number
  }
}

interface SmokeParticle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  kind: 'smoke' | 'spark' | 'heart'
}

const ROLE_COLORS: Record<
  'entry' | 'mid' | 'exit',
  { accent: string; bg: string; innerBg: string; labelZh: string; labelEn: string }
> = {
  entry: {
    accent: '#34d399',
    bg: '#122926',
    innerBg: '#0c1b1d',
    labelZh: '入口车间',
    labelEn: 'ENTRY BAY',
  },
  mid: {
    accent: '#fbbf24',
    bg: '#2b2012',
    innerBg: '#1b140c',
    labelZh: '中转车间',
    labelEn: 'RELAY BAY',
  },
  exit: {
    accent: '#f472b6',
    bg: '#2b1525',
    innerBg: '#1a0e1a',
    labelZh: '出口车间',
    labelEn: 'EXIT BAY',
  },
}

const MID_ALT_PALETTE = {
  accent: '#38bdf8',
  bg: '#122236',
  innerBg: '#0c1626',
}

function loadSprite(src: string): HTMLImageElement {
  const img = new Image()
  img.src = src
  return img
}

function drawHazardStripeRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.fillStyle = '#f59e0b'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#111827'
  const step = 8
  for (let sx = x - h; sx < x + w + h; sx += step * 2) {
    ctx.beginPath()
    ctx.moveTo(sx, y + h)
    ctx.lineTo(sx + step, y + h)
    ctx.lineTo(sx + step + h, y)
    ctx.lineTo(sx + h, y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  ctx.strokeStyle = '#0b1020'
  ctx.lineWidth = 1.4
  ctx.strokeRect(x, y, w, h)
}

function drawFrontPixelRack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  state: RackHealthState,
  seed: number,
  t: number
) {
  const isFault = state === 'fault'
  const isOk = state === 'ok'
  ctx.save()
  // 阴影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
  ctx.fillRect(x + 3, y + 4, w, h)

  // 机柜外壳
  ctx.fillStyle = isFault ? '#4a1d24' : '#273449'
  ctx.strokeStyle = '#0b1020'
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 4)
  ctx.fill()
  ctx.stroke()

  // 顶部高光金属边
  ctx.fillStyle = isFault ? '#7f1d1d' : '#475569'
  ctx.fillRect(x + 2, y + 2, w - 4, 5)

  // 4 层刀片槽位 + 闪烁 LED
  const slots = 4
  const slotGap = 3
  const padX = 5
  const topY = y + 10
  const slotH = Math.max(6, Math.floor((h - 16 - (slots - 1) * slotGap) / slots))
  for (let i = 0; i < slots; i++) {
    const sy = topY + i * (slotH + slotGap)
    ctx.fillStyle = isFault ? '#2a0f14' : '#111827'
    ctx.fillRect(x + padX, sy, w - padX * 2, slotH)
    for (let l = 0; l < 3; l++) {
      const blink = Math.sin(t * (isFault ? 9 : 4.2) + seed * 1.9 + i * 1.4 + l) > -0.35
      ctx.fillStyle = isFault
        ? blink
          ? '#f87171'
          : '#450a0a'
        : isOk
          ? blink
            ? l === 2
              ? '#38bdf8'
              : '#34d399'
            : '#0f3d2e'
          : blink
            ? '#38bdf8'
            : '#1e293b'
      ctx.fillRect(x + padX + 3 + l * 6, sy + Math.floor(slotH / 2) - 1, 4, 2.5)
    }
  }

  // 顶置状态像素牌 (绿 √ / 青圆点=无出向探测 / 红 !)
  const badgeSz = 16
  const bx = x + w / 2 - badgeSz / 2
  const by = y - badgeSz - 4
  ctx.fillStyle = isFault
    ? 'rgba(127, 29, 29, 0.96)'
    : isOk
      ? 'rgba(6, 78, 59, 0.94)'
      : 'rgba(15, 38, 62, 0.94)'
  ctx.strokeStyle = isFault ? '#f87171' : isOk ? '#34d399' : '#38bdf8'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.roundRect(bx, by, badgeSz, badgeSz, 3)
  ctx.fill()
  ctx.stroke()

  if (isOk) {
    ctx.strokeStyle = '#6ee7b7'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(bx + 3.5, by + 8.5)
    ctx.lineTo(bx + 6.8, by + 11.8)
    ctx.lineTo(bx + 12.5, by + 4.5)
    ctx.stroke()
  } else if (isFault) {
    const pulse = 0.6 + 0.4 * Math.sin(t * 7)
    ctx.fillStyle = `rgba(254, 202, 202, ${pulse.toFixed(2)})`
    ctx.fillRect(bx + 7, by + 3, 2.2, 6.5)
    ctx.fillRect(bx + 7, by + 11, 2.2, 2.2)
  } else {
    ctx.fillStyle = '#7dd3fc'
    ctx.beginPath()
    ctx.arc(bx + badgeSz / 2, by + badgeSz / 2, 3.2, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

function drawPacketCube(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  gold: boolean,
  customColor?: string
) {
  const s = 6.2
  const fillCol = customColor ?? (gold ? '#fbbf24' : '#38bdf8')
  ctx.save()
  ctx.fillStyle = customColor
    ? `${customColor}55`
    : gold
      ? 'rgba(251, 191, 36, 0.35)'
      : 'rgba(56, 189, 248, 0.35)'
  ctx.beginPath()
  ctx.arc(x, y, s + 3.8, 0, Math.PI * 2)
  ctx.fill()

  // 3D 像素发光数据包小方块
  ctx.fillStyle = fillCol
  ctx.strokeStyle = '#0b1020'
  ctx.lineWidth = 1.3
  ctx.beginPath()
  ctx.roundRect(x - s, y - s, s * 2, s * 2, 2.5)
  ctx.fill()
  ctx.stroke()

  // 顶部亮面高光
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.fillRect(x - s + 2, y - s + 2, s * 2 - 4, 3.2)
  ctx.restore()
}

function drawTunnelHood(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facingRight: boolean
) {
  ctx.save()
  const w = 22
  const h = 24
  const bx = facingRight ? x - w + 4 : x - 4
  const by = y - h / 2

  ctx.fillStyle = '#1e293b'
  ctx.strokeStyle = '#0b1020'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.roundRect(bx, by, w, h, 3)
  ctx.fill()
  ctx.stroke()

  // 顶沿黄黑警示条
  drawHazardStripeRect(ctx, bx + 2, by + 2, w - 4, 6)

  // 黑暗洞口
  ctx.fillStyle = '#070b14'
  ctx.fillRect(facingRight ? bx + w - 7 : bx + 2, by + 9, 5, h - 12)
  ctx.restore()
}

function buildFactoryLayout(chain: PixelForwardChain) {
  const workshops: WorkshopBox[] = []
  const belts: BeltPath[] = []
  let splitter: SplitterBox | null = null

  const groups = chain.groups ?? []
  if (groups.length === 0) {
    return { workshops, belts, splitter, bounds: { minX: -400, maxX: 400, minY: -220, maxY: 220 } }
  }

  const hasRoutes =
    Boolean(chain.routes && chain.routes.length > 0) &&
    chain.route_hop !== undefined &&
    chain.route_hop >= 0 &&
    chain.route_hop < groups.length - 1

  const groupByName = new Map<string, ForwardChainGroupData>()
  for (const g of groups) groupByName.set(g.name, g)

  const speedBoost =
    chain.speed_down || chain.speed_up
      ? Math.min(1.8, 0.75 + ((chain.speed_down ?? 0) + (chain.speed_up ?? 0)) / 180_000_000)
      : 1

  if (hasRoutes && chain.routes && chain.route_hop !== undefined) {
    const hopIdx = chain.route_hop
    const forkGroup = groups[hopIdx]
    const routes = chain.routes
    // 过滤掉已出现在 routes[].via 中的中转组, 避免后端同时把主路中转组放进 groups[] 时被重复渲染!
    const viaGroupNames = new Set(routes.flatMap((r) => r.via))
    const prefixGroups = groups.slice(0, hopIdx).filter((g) => !viaGroupNames.has(g.name))
    const afterGroups = groups.slice(hopIdx + 1).filter((g) => !viaGroupNames.has(g.name))
    const mergeGroup = afterGroups[0] ?? groups[groups.length - 1]
    const suffixGroups = afterGroups.slice(1)

    const policy = chain.route_policy ?? 'lowest_latency'
    const isRouteFlowing = (rt: ForwardChainRoute) =>
      policy === 'weighted'
        ? rt.selected || rt.latency_ms > 0 || Boolean(rt.selected_by?.length)
        : rt.selected || Boolean(rt.selected_by?.length)

    // 为每条选路分配贯穿全链路的专属霓虹识别色(入口胶囊 -> 进线带 -> 分流器点对点曲线 -> 中转车间 -> 汇合轨!)
    const routeColors: Record<string, string> = {}
    routes.forEach((rt, ri) => {
      routeColors[rt.name] = ROUTE_PALETTE[ri % ROUTE_PALETTE.length]
    })
    const resolveServerRoute = (srv?: ForwardChainServerData): ForwardChainRoute | undefined => {
      if (!srv) return undefined
      if (srv.route) {
        const direct = routes.find((r) => r.name === srv.route)
        if (direct) return direct
      }
      return routes.find((r) => r.selected_by?.includes(srv.name))
    }

    const formatAssignTag = (rt: ForwardChainRoute) => {
      const members = rt.selected_by ?? []
      if (members.length === 0) return ''
      if (members.length === 1) return ` · ${members[0]}`
      return ` · ${members[0]}等${members.length}机`
    }

    const formatRouteBeltLabel = (rt: ForwardChainRoute) => {
      const msTxt = rt.latency_ms > 0 ? `${rt.latency_ms}ms` : '—'
      const who = formatAssignTag(rt)
      if (who) return `${rt.name} · ${msTxt}${who}`
      if (policy === 'weighted') {
        return `${rt.name} · ${msTxt}${isRouteFlowing(rt) ? ' · 分流' : ' · 离线'}`
      }
      if (policy === 'failover') {
        return `${rt.name} · ${msTxt}${rt.selected ? ' · 主用' : rt.latency_ms > 0 ? ' · 备选' : ' · 故障'}`
      }
      if (rt.selected) return `${rt.name} · ${msTxt} · 最优`
      return `${rt.name} · ${msTxt}${rt.latency_ms > 0 ? ' · 测速' : ' · 不可达'}`
    }

    // 1. 分叉源车间(加宽以在每台机柜旁完整展示「[→ 走哪条路]」彩色标签!)
    const forkShownCount = Math.min(6, Math.max(1, forkGroup.servers.length))
    const forkW = 286
    const forkH = Math.max(248, 72 + forkShownCount * (forkShownCount > 3 ? 52 : 68))
    const forkX = -575
    const forkY = -forkH / 2

    // 若 route_hop > 0, 在分叉源车间左侧补全所有前置主干组!
    if (prefixGroups.length > 0) {
      let px = forkX
      for (let pi = prefixGroups.length - 1; pi >= 0; pi--) {
        const pg = prefixGroups[pi]
        const pw = 248
        const ph = pg.servers.length > 3 ? 268 : 236
        const prevRight = px
        px -= pw + 96
        const pal =
          pg.role === 'mid' && pi % 2 === 1 ? MID_ALT_PALETTE : ROLE_COLORS[pg.role]
        workshops.push({
          id: `g-pre-${pi}-${pg.name}`,
          name: pg.name,
          role: pg.role,
          accent: pal.accent,
          bg: pal.bg,
          innerBg: pal.innerBg,
          x: px,
          y: -ph / 2,
          w: pw,
          h: ph,
          toNextMs: pg.to_next_ms,
          lossPct: pg.loss_pct,
          servers: pg.servers,
          isActiveRoute: true,
          isEntryWithArms: pi === 0,
        })
        belts.push({
          id: `pre-belt-${pi}`,
          pts: [
            { x: px + pw, y: 0 },
            { x: prevRight, y: 0 },
          ],
          active: pg.servers.some((s) => s.healthy),
          color: '#34d399',
          latencyMs: pg.to_next_ms,
          lossPct: pg.loss_pct ?? 0,
          label: `${pg.to_next_ms}ms`,
          speedFactor: speedBoost,
        })
      }
    }

    const forkPal = ROLE_COLORS[forkGroup.role]
    workshops.push({
      id: `g-fork-${forkGroup.name}`,
      name: forkGroup.name,
      role: forkGroup.role,
      accent: forkPal.accent,
      bg: forkPal.bg,
      innerBg: forkPal.innerBg,
      x: forkX,
      y: forkY,
      w: forkW,
      h: forkH,
      toNextMs: forkGroup.to_next_ms,
      lossPct: forkGroup.loss_pct,
      servers: forkGroup.servers,
      isActiveRoute: true,
      isEntryWithArms: true,
      routeColors,
    })

    // 2. 去掉虚拟「智能分流器」大盒子! 改为挂在配线走廊顶部的紧凑可点击「选路策略胶囊」,
    //    让分叉源车间内的每台机柜直接按自身行高 cy 拉出同色传送带连向它所走的中转车间或汇合组!
    const forkRightX = forkX + forkW
    const forkAvailH = forkH - 56
    const forkRowH = forkAvailH / forkShownCount
    const getForkServerY = (li: number) =>
      forkY + 34 + li * forkRowH + forkRowH / 2

    // 3. 严格按 routes[] 真实顺序从上到下排布每条候选路线!
    //    - via: [] (直连路线) -> 在该行绘制干净水平直连通道, 零绕底、直接从源机柜通往汇合组!
    //    - via: [G1, G2...] -> 每个 via 组均画成独立串联中转车间([G1] -> [G2]), 不拼接名称、不捏造延迟/假节点!
    const midX = forkRightX + 116
    const midW = 248
    const hopGapX = 76
    const laneGapY = 24

    const resolveViaGroup = (
      viaName: string
    ): {
      servers: ForwardChainServerData[]
      toNextMs: number
      lossPct?: number
      inferred: boolean
    } => {
      const realGroup = groupByName.get(viaName)
      if (realGroup) {
        return {
          servers: realGroup.servers,
          toNextMs: realGroup.to_next_ms,
          lossPct: realGroup.loss_pct,
          inferred: false,
        }
      }
      const trafficMidServers: ForwardChainServerData[] =
        chain.traffic?.servers
          ?.filter((s) => s.group === viaName)
          .map((s) => ({
            name: s.name,
            to_next_ms: 0,
            healthy: false,
            loss_pct: 0,
          })) ?? []
      return {
        servers: trafficMidServers,
        toNextMs: 0,
        lossPct: undefined,
        inferred: true,
      }
    }

    const maxViaDepth = Math.max(0, ...routes.map((r) => r.via.length))
    const routeLanes = routes.map((rt, rIdx) => {
      const viaNodes = rt.via.map((vn) => ({
        name: vn,
        ...resolveViaGroup(vn),
      }))
      const maxSrv = Math.max(0, ...viaNodes.map((v) => v.servers.length))
      const h = rt.via.length === 0 ? 48 : maxSrv > 3 ? 252 : 162
      return { rt, rIdx, viaNodes, h }
    })

    const totalLanesH =
      routeLanes.reduce((acc, l) => acc + l.h, 0) +
      Math.max(0, routeLanes.length - 1) * laneGapY
    const laneStartY = -totalLanesH / 2

    const midSectionW =
      maxViaDepth > 0
        ? maxViaDepth * midW + (maxViaDepth - 1) * hopGapX
        : 0

    // 4. 右侧汇合车间(groups[route_hop + 1], 若全是直连路线则紧贴配线走廊右侧!)
    const mergeW = mergeGroup.servers.length > 4 ? 296 : 264
    const mergeH = Math.max(
      mergeGroup.servers.length > 3 ? 296 : 256,
      Math.min(340, forkH)
    )
    const mergeX = maxViaDepth > 0 ? midX + midSectionW + 196 : forkRightX + 240
    const mergeY = -mergeH / 2

    // 紧凑「选路策略悬浮胶囊」停靠在分叉组与路由区之间的上方, 点击仍可打开全部候选路对比卡!
    const badgeW = 148
    const badgeH = 26
    const badgeX = forkRightX + Math.max(8, (midX - forkRightX - badgeW) / 2)
    const badgeY = Math.min(forkY, laneStartY) - 40
    splitter = {
      x: badgeX,
      y: badgeY,
      w: badgeW,
      h: badgeH,
      policy,
      failoverMs: chain.failover_ms,
      inputServers: forkGroup.servers,
      routes,
      routeColors,
    }

    const mergePal = ROLE_COLORS[mergeGroup.role]
    workshops.push({
      id: `g-merge-${mergeGroup.name}`,
      name: mergeGroup.name,
      role: mergeGroup.role,
      accent: mergePal.accent,
      bg: mergePal.bg,
      innerBg: mergePal.innerBg,
      x: mergeX,
      y: mergeY,
      w: mergeW,
      h: mergeH,
      toNextMs: mergeGroup.to_next_ms,
      lossPct: mergeGroup.loss_pct,
      servers: mergeGroup.servers,
      isActiveRoute: true,
    })

    // 若 route_hop + 1 后还有后续主干组, 继续向右线性铺开!
    let tailX = mergeX + mergeW
    suffixGroups.forEach((sg, si) => {
      const sw = sg.servers.length > 4 ? 292 : 256
      const sh = sg.servers.length > 3 ? 276 : 244
      const nextX = tailX + 104
      const pal =
        sg.role === 'mid' && si % 2 === 1 ? MID_ALT_PALETTE : ROLE_COLORS[sg.role]
      workshops.push({
        id: `g-suf-${si}-${sg.name}`,
        name: sg.name,
        role: sg.role,
        accent: pal.accent,
        bg: pal.bg,
        innerBg: pal.innerBg,
        x: nextX,
        y: -sh / 2,
        w: sw,
        h: sh,
        toNextMs: sg.to_next_ms,
        lossPct: sg.loss_pct,
        servers: sg.servers,
        isActiveRoute: true,
      })
      const prevG = si === 0 ? mergeGroup : suffixGroups[si - 1]
      belts.push({
        id: `suf-belt-${si}`,
        pts: [
          { x: tailX, y: 0 },
          { x: nextX, y: 0 },
        ],
        active: prevG.servers.some(
          (s) => getServerRackState(s, prevG.role) !== 'fault'
        ),
        color: '#38bdf8',
        latencyMs: prevG.to_next_ms,
        lossPct: prevG.loss_pct ?? 0,
        label: prevG.to_next_ms > 0 ? `${prevG.to_next_ms}ms` : undefined,
        speedFactor: speedBoost,
      })
      tailX = nextX + sw
    })

    // 汇合落点计算: 若汇合组明确只有 1 台机器, 传送带精准落向该单机中心高度; 多台则均匀接入汇合组左侧端口!
    const singleMergeTargetY = mergeY + mergeH / 2
    const verticalDropX = midX + midSectionW + 96
    let curLaneY = laneStartY
    let firstMergeDropY: number | null = null

    // 预先按每台入口机器的实际选路归属分组, 让每台源机柜直接拉出同色传送带!
    const routeServerIndices = new Map<string, number[]>()
    for (let li = 0; li < forkShownCount; li++) {
      const srv = forkGroup.servers[li]
      const rt = resolveServerRoute(srv)
      if (rt) {
        const arr = routeServerIndices.get(rt.name) ?? []
        arr.push(li)
        routeServerIndices.set(rt.name, arr)
      }
    }

    routeLanes.forEach(({ rt, rIdx, viaNodes, h: laneH }) => {
      const ly = curLaneY
      curLaneY += laneH + laneGapY
      const laneCenterY = ly + laneH / 2
      const routeCol = routeColors[rt.name] ?? ROLE_COLORS.mid.accent
      const flowing = isRouteFlowing(rt)

      const assignedIdxList = routeServerIndices.get(rt.name) ?? []
      const fallbackForkY =
        routeLanes.length === 1
          ? 0
          : forkY +
            56 +
            (rIdx / Math.max(1, routeLanes.length - 1)) * Math.max(40, forkH - 112)

      // 汇合组接入点
      const mergePortY =
        mergeGroup.servers.length === 1
          ? singleMergeTargetY
          : mergeY +
            44 +
            (routeLanes.length === 1
              ? (mergeH - 88) / 2
              : (rIdx / Math.max(1, routeLanes.length - 1)) * (mergeH - 88))

      if (viaNodes.length === 0) {
        // 直连路线(via: []): 直接从走这条路的源机柜水平跨越中转区汇入汇合组!
        if (assignedIdxList.length > 0) {
          assignedIdxList.forEach((li, ai) => {
            const srcY = getForkServerY(li)
            const srv = forkGroup.servers[li]
            const bendX = forkRightX + 26 + ((rIdx * 2 + ai) % 5) * 16
            belts.push({
              id: `route-direct-${rIdx}-m${li}`,
              pts: [
                { x: forkRightX, y: srcY },
                { x: bendX, y: srcY },
                { x: bendX, y: laneCenterY },
                { x: mergeX - 36, y: laneCenterY },
                { x: mergeX - 36, y: mergePortY },
                { x: mergeX, y: mergePortY },
              ],
              active: flowing && (srv ? srv.healthy : true),
              color: flowing ? routeCol : '#64748b',
              latencyMs: rt.latency_ms,
              lossPct: rt.loss_pct,
              label: ai === 0 ? formatRouteBeltLabel(rt) : undefined,
              speedFactor: speedBoost * 0.88,
            })
          })
        } else {
          const bendX = forkRightX + 28 + (rIdx % 4) * 18
          belts.push({
            id: `route-direct-${rIdx}`,
            pts: [
              { x: forkRightX, y: fallbackForkY },
              { x: bendX, y: fallbackForkY },
              { x: bendX, y: laneCenterY },
              { x: mergeX - 36, y: laneCenterY },
              { x: mergeX - 36, y: mergePortY },
              { x: mergeX, y: mergePortY },
            ],
            active: flowing,
            color: flowing ? routeCol : '#64748b',
            latencyMs: rt.latency_ms,
            lossPct: rt.loss_pct,
            label: formatRouteBeltLabel(rt),
            speedFactor: speedBoost * 0.88,
          })
        }
        return
      }

      // 1~K 跳中转路线: 每个 via 组渲染为独立串联车间([中转一] -> [中转二])!
      viaNodes.forEach((vn, vi) => {
        const vx = midX + vi * (midW + hopGapX)
        const pal = (rIdx + vi) % 2 === 0 ? ROLE_COLORS.mid : MID_ALT_PALETTE
        workshops.push({
          id: `g-mid-${rIdx}-${vi}-${vn.name}`,
          name: vn.name,
          role: 'mid',
          accent: routeCol,
          bg: pal.bg,
          innerBg: pal.innerBg,
          x: vx,
          y: ly,
          w: midW,
          h: laneH,
          toNextMs: vn.toNextMs,
          lossPct: vn.lossPct,
          servers: vn.servers,
          isActiveRoute: flowing,
          isInferredMid: vn.inferred,
          assignedServers: vi === 0 ? rt.selected_by : undefined,
        })

        if (vi === 0) {
          // 源机柜直连本路第一个中转车间(多台走同一路时各自从机柜行高出发干净汇入!)
          if (assignedIdxList.length > 0) {
            assignedIdxList.forEach((li, ai) => {
              const srcY = getForkServerY(li)
              const srv = forkGroup.servers[li]
              const bendX = forkRightX + 26 + ((rIdx * 2 + ai) % 5) * 16
              belts.push({
                id: `fork-to-mid-${rIdx}-m${li}`,
                pts: [
                  { x: forkRightX, y: srcY },
                  { x: bendX, y: srcY },
                  { x: bendX, y: laneCenterY },
                  { x: vx, y: laneCenterY },
                ],
                active: flowing && (srv ? srv.healthy : true),
                color: routeCol,
                latencyMs: srv?.to_next_ms ?? rt.latency_ms,
                lossPct: srv?.loss_pct ?? rt.loss_pct,
                speedFactor: speedBoost,
              })
            })
          } else {
            const bendX = forkRightX + 28 + (rIdx % 4) * 18
            belts.push({
              id: `fork-to-mid-${rIdx}`,
              pts: [
                { x: forkRightX, y: fallbackForkY },
                { x: bendX, y: fallbackForkY },
                { x: bendX, y: laneCenterY },
                { x: vx, y: laneCenterY },
              ],
              active: flowing,
              color: routeCol,
              latencyMs: rt.latency_ms,
              lossPct: rt.loss_pct,
              speedFactor: speedBoost,
            })
          }
        } else {
          // 多级 via 车间之间串联传送带([中转一] -> [中转二])
          const prevRight = midX + (vi - 1) * (midW + hopGapX) + midW
          belts.push({
            id: `via-hop-${rIdx}-${vi}`,
            pts: [
              { x: prevRight, y: laneCenterY },
              { x: vx, y: laneCenterY },
            ],
            active: flowing,
            color: routeCol,
            latencyMs: viaNodes[vi - 1].toNextMs,
            lossPct: viaNodes[vi - 1].lossPct ?? 0,
            label:
              viaNodes[vi - 1].toNextMs > 0
                ? `${viaNodes[vi - 1].toNextMs}ms`
                : undefined,
            speedFactor: speedBoost,
          })
        }
      })

      // 本路最后一个中转车间 -> 右侧汇合车间(若穿过上方垂直下沉轨则自动生成黄黑地下穿层隧道!)
      const lastRightX = midX + (viaNodes.length - 1) * (midW + hopGapX) + midW
      const needDrop = Math.abs(laneCenterY - mergePortY) > 22
      if (firstMergeDropY === null && needDrop) {
        firstMergeDropY = laneCenterY
        belts.push({
          id: `mid-to-merge-${rIdx}`,
          pts: [
            { x: lastRightX, y: laneCenterY },
            { x: verticalDropX, y: laneCenterY },
            { x: verticalDropX, y: mergePortY },
            { x: mergeX, y: mergePortY },
          ],
          active: flowing,
          color: routeCol,
          latencyMs: rt.latency_ms,
          lossPct: rt.loss_pct,
          label: formatRouteBeltLabel(rt),
          speedFactor: speedBoost,
        })
      } else {
        const crossesDrop =
          firstMergeDropY !== null &&
          laneCenterY > firstMergeDropY &&
          lastRightX < verticalDropX - 48
        belts.push({
          id: `mid-to-merge-${rIdx}`,
          pts: [
            { x: lastRightX, y: laneCenterY },
            { x: mergeX, y: mergePortY },
          ],
          active: flowing,
          color: routeCol,
          latencyMs: rt.latency_ms,
          lossPct: rt.loss_pct,
          label: formatRouteBeltLabel(rt),
          speedFactor: speedBoost * 0.88,
          tunnel: crossesDrop
            ? {
                x1: verticalDropX - 42,
                x2: verticalDropX + 42,
                y: laneCenterY,
              }
            : undefined,
        })
      }
    })
  } else {
    // 线性多跳转发链(2~5 跳): 入口车间 -> 中转车间 -> 出口车间横向一字排开, 多台机器自动扩展尺寸!
    const count = groups.length
    const gap = 112
    const widths = groups.map((g, idx) =>
      idx === 0 ? 256 : g.servers.length > 4 ? 292 : 260
    )
    const totalW = widths.reduce((a, b) => a + b, 0) + (count - 1) * gap
    let curX = -totalW / 2

    groups.forEach((g, idx) => {
      const w = widths[idx]
      const shownN = Math.min(6, Math.max(1, g.servers.length))
      const h =
        idx === 0
          ? Math.max(252, 72 + shownN * (shownN > 3 ? 52 : 68))
          : g.servers.length > 3
            ? 272
            : 244
      const y = -h / 2
      const pal =
        g.role === 'mid' && idx % 2 === 0 ? MID_ALT_PALETTE : ROLE_COLORS[g.role]
      workshops.push({
        id: `g-lin-${idx}-${g.name}`,
        name: g.name,
        role: g.role,
        accent: pal.accent,
        bg: pal.bg,
        innerBg: pal.innerBg,
        x: curX,
        y,
        w,
        h,
        toNextMs: g.to_next_ms,
        lossPct: g.loss_pct,
        servers: g.servers,
        isActiveRoute: true,
        isEntryWithArms: idx === 0,
      })

      if (idx < count - 1) {
        const nextX = curX + w + gap
        const laneN = Math.max(1, Math.min(3, g.servers.length))
        if (laneN === 1) {
          belts.push({
            id: `lin-belt-${idx}`,
            pts: [
              { x: curX + w, y: 0 },
              { x: nextX, y: 0 },
            ],
            active: g.servers.some((s) => s.healthy),
            color: '#38bdf8',
            latencyMs: g.to_next_ms,
            lossPct: g.loss_pct ?? 0,
            label: `${g.to_next_ms} ms${(g.loss_pct ?? 0) > 0 ? ` · 丢 ${g.loss_pct}%` : ''}`,
            speedFactor: speedBoost,
          })
        } else {
          // 多台机器组间传送带展示双轨并流(中间一条带聚合延迟标签!)
          const offsets = laneN === 2 ? [-22, 22] : [-32, 0, 32]
          offsets.forEach((oy, oi) => {
            const s = g.servers[oi]
            belts.push({
              id: `lin-belt-${idx}-${oi}`,
              pts: [
                { x: curX + w, y: oy },
                { x: nextX, y: oy },
              ],
              active: s ? s.healthy : g.servers.some((sv) => sv.healthy),
              color: '#38bdf8',
              latencyMs: g.to_next_ms,
              lossPct: g.loss_pct ?? 0,
              label:
                oi === Math.floor(offsets.length / 2)
                  ? `${g.to_next_ms} ms${(g.loss_pct ?? 0) > 0 ? ` · 丢 ${g.loss_pct}%` : ''}`
                  : undefined,
              speedFactor: speedBoost,
            })
          })
        }
      }
      curX += w + gap
    })
  }

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const w of workshops) {
    const hasFault = w.servers.some(
      (s) => getServerRackState(s, w.role, w.isInferredMid) === 'fault'
    )
    minX = Math.min(minX, w.x - 24)
    maxX = Math.max(maxX, w.x + w.w + (hasFault ? 84 : 24))
    minY = Math.min(minY, w.y - 44)
    maxY = Math.max(maxY, w.y + w.h + 44)
  }
  if (splitter) {
    minY = Math.min(minY, splitter.y - 16)
    minX = Math.min(minX, splitter.x - 16)
    maxX = Math.max(maxX, splitter.x + splitter.w + 16)
  }
  for (const b of belts) {
    for (const p of b.pts) {
      minX = Math.min(minX, p.x - 16)
      maxX = Math.max(maxX, p.x + 16)
      minY = Math.min(minY, p.y - 16)
      maxY = Math.max(maxY, p.y + 24)
    }
  }
  return { workshops, belts, splitter, bounds: { minX, maxX, minY, maxY } }
}

export function PixelForwardCanvas({
  chain,
  character,
  zh = true,
  dockCollapsed = false,
  resetSignal = 0,
  onSelectInspect,
}: {
  chain: PixelForwardChain
  character: CharacterTheme
  zh?: boolean
  dockCollapsed?: boolean
  resetSignal?: number
  onSelectInspect?: (sel: ForwardInspectSelection | null) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const camRef = useRef({ x: 0, y: 0, zoom: 1, initialized: false })
  const dragRef = useRef<{
    startX: number
    startY: number
    camX: number
    camY: number
    moved: boolean
  } | null>(null)
  const hoverIdRef = useRef<string | null>(null)
  const happyTimerRef = useRef(0)
  const [pointerHover, setPointerHover] = useState(false)

  const layout = useMemo(() => buildFactoryLayout(chain), [chain])
  const layoutRef = useRef(layout)
  useEffect(() => {
    layoutRef.current = layout
  }, [layout])

  const charRef = useRef(character)
  useEffect(() => {
    charRef.current = character
  }, [character])

  const dockCollapsedRef = useRef(dockCollapsed)
  useEffect(() => {
    dockCollapsedRef.current = dockCollapsed
  }, [dockCollapsed])

  const sprites = useMemo(() => {
    if (typeof window === 'undefined') return null
    const cat = {
      walk: loadSprite('/pixel-probe/cat_walk_0.png'),
      repair: loadSprite('/pixel-probe/cat_repair.png?v=2'),
      happy: loadSprite('/pixel-probe/cat_happy.png?v=2'),
      fast: loadSprite('/pixel-probe/cat_fast.png?v=2'),
    }
    return { cat, mascot: cat }
  }, [])

  const resetCamera = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const vw = Math.max(320, rect.width)
    const vh = Math.max(280, rect.height)
    const { bounds } = layoutRef.current
    const spanW = Math.max(420, bounds.maxX - bounds.minX)
    const spanH = Math.max(280, bounds.maxY - bounds.minY)
    const topSafe = 74
    const bottomSafe = dockCollapsedRef.current ? 56 : 216
    const usableW = Math.max(300, vw - 36)
    const usableH = Math.max(180, vh - topSafe - bottomSafe)
    const zoom = Math.max(0.42, Math.min(1.12, Math.min(usableW / spanW, usableH / spanH)))
    camRef.current.zoom = zoom
    camRef.current.x = -(bounds.minX + bounds.maxX) / 2
    const safeOffsetY = (topSafe - bottomSafe) / 2
    camRef.current.y = -(bounds.minY + bounds.maxY) / 2 + safeOffsetY / zoom
    camRef.current.initialized = true
  }

  useEffect(() => {
    camRef.current.initialized = false
    resetCamera()
  }, [layout, dockCollapsed, resetSignal])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 960
    let height = 560
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(320, Math.round(rect.width))
      height = Math.max(280, Math.round(rect.height))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!camRef.current.initialized) resetCamera()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const particles: SmokeParticle[] = []
    let raf = 0
    let last = performance.now()
    let t = 0

    const drawBeltPolyline = (b: BeltPath) => {
      const pts = b.pts
      if (pts.length < 2) return
      ctx.save()

      // 若包含地下穿层隧道(如 SG BGP 穿过 HK IEPL 垂直传送带下方), 分段绘制地上轨 + 黄黑洞口 + 地下发光虚线!
      if (b.tunnel) {
        const { x1, x2, y } = b.tunnel
        const leftStart = pts[0]
        const rightEnd = pts[pts.length - 1]

        // 左侧地上段
        drawSimpleBeltSegment(leftStart.x, leftStart.y, x1, y, b)
        // 右侧地上段
        drawSimpleBeltSegment(x2, y, rightEnd.x, rightEnd.y, b)

        // 地下穿层发光虚线光束(采用该路由专属识别色!)
        ctx.save()
        ctx.strokeStyle = b.active ? `${b.color}dd` : 'rgba(148, 163, 184, 0.5)'
        ctx.lineWidth = 3.2
        ctx.setLineDash([6, 6])
        ctx.lineDashOffset = -t * 34
        ctx.beginPath()
        ctx.moveTo(x1, y + 6)
        ctx.lineTo(x2, y + 6)
        ctx.stroke()
        ctx.restore()

        // 两侧黄黑警示地下洞口罩
        drawTunnelHood(ctx, x1, y, true)
        drawTunnelHood(ctx, x2, y, false)

        if (b.label) {
          drawBeltTag((x1 + x2) / 2, y + 22, b.label, b.active, b.color)
        }
        ctx.restore()
        return
      }

      // 普通连续多段传送带
      ctx.lineJoin = 'round'
      ctx.lineCap = 'butt'
      if (b.active) {
        // 外钢轨
        ctx.strokeStyle = '#0b1020'
        ctx.lineWidth = 22
        tracePts(pts)
        ctx.stroke()
        ctx.strokeStyle = '#475569'
        ctx.lineWidth = 18
        tracePts(pts)
        ctx.stroke()
        ctx.strokeStyle = '#1e293b'
        ctx.lineWidth = 13
        tracePts(pts)
        ctx.stroke()

        // 滚动青色像素箭头 + 发光数据包方块
        drawAnimatedBeltItems(pts, b)
      } else {
        // 备用待机传送带
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)'
        ctx.lineWidth = 14
        tracePts(pts)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)'
        ctx.lineWidth = 2
        ctx.setLineDash([6, 6])
        ctx.lineDashOffset = -t * 14
        tracePts(pts)
        ctx.stroke()
        ctx.setLineDash([])
      }

      if (b.label) {
        const midSeg = pts[Math.floor(pts.length / 2)]
        const prevSeg = pts[Math.max(0, Math.floor(pts.length / 2) - 1)]
        const lx = (midSeg.x + prevSeg.x) / 2
        const ly = (midSeg.y + prevSeg.y) / 2 - 20
        drawBeltTag(lx, ly, b.label, b.active, b.color)
      }
      ctx.restore()
    }

    const tracePts = (pts: Array<{ x: number; y: number }>) => {
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    }

    const drawSimpleBeltSegment = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      b: BeltPath
    ) => {
      const seg = [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ]
      ctx.strokeStyle = '#0b1020'
      ctx.lineWidth = 20
      tracePts(seg)
      ctx.stroke()
      ctx.strokeStyle = '#475569'
      ctx.lineWidth = 16
      tracePts(seg)
      ctx.stroke()
      ctx.strokeStyle = '#1e293b'
      ctx.lineWidth = 11
      tracePts(seg)
      ctx.stroke()
      if (b.active) {
        drawAnimatedBeltItems(seg, b)
      }
    }

    const drawAnimatedBeltItems = (
      pts: Array<{ x: number; y: number }>,
      b: BeltPath
    ) => {
      let totalLen = 0
      const segLens: number[] = []
      for (let i = 0; i < pts.length - 1; i++) {
        const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
        segLens.push(d)
        totalLen += d
      }
      if (totalLen < 12) return

      const sampleAt = (distAlong: number) => {
        let acc = 0
        for (let i = 0; i < segLens.length; i++) {
          const sl = segLens[i]
          if (distAlong <= acc + sl || i === segLens.length - 1) {
            const f = sl > 0 ? Math.max(0, Math.min(1, (distAlong - acc) / sl)) : 0
            const dx = pts[i + 1].x - pts[i].x
            const dy = pts[i + 1].y - pts[i].y
            const len = Math.hypot(dx, dy) || 1
            return {
              x: pts[i].x + dx * f,
              y: pts[i].y + dy * f,
              ux: dx / len,
              uy: dy / len,
            }
          }
          acc += sl
        }
        return { x: pts[0].x, y: pts[0].y, ux: 1, uy: 0 }
      }

      // 滚动专属路线色指示箭头 (>>>)
      const chevStep = 26
      const chevOffset = (t * 36 * b.speedFactor) % chevStep
      ctx.strokeStyle = b.color ? `${b.color}cc` : 'rgba(103, 232, 249, 0.8)'
      ctx.lineWidth = 1.8
      ctx.lineCap = 'round'
      for (let d = chevOffset; d < totalLen - 6; d += chevStep) {
        const p = sampleAt(d)
        const nx = -p.uy
        const ny = p.ux
        ctx.beginPath()
        ctx.moveTo(p.x - p.ux * 3 + nx * 3.5, p.y - p.uy * 3 + ny * 3.5)
        ctx.lineTo(p.x + p.ux * 3, p.y + p.uy * 3)
        ctx.lineTo(p.x - p.ux * 3 - nx * 3.5, p.y - p.uy * 3 - ny * 3.5)
        ctx.stroke()
      }

      // 发光专属色像素数据包方块
      const cubeStep = 78
      const cubeOffset = (t * 48 * b.speedFactor) % cubeStep
      let ci = 0
      for (let d = cubeOffset; d < totalLen - 10; d += cubeStep) {
        const p = sampleAt(d)
        drawPacketCube(ctx, p.x, p.y, ci % 2 === 1, b.color)
        if (b.lossPct > 0.2 && Math.random() < 0.015) {
          particles.push({
            x: p.x,
            y: p.y - 4,
            vx: (Math.random() - 0.5) * 32,
            vy: -22 - Math.random() * 18,
            life: 0,
            maxLife: 0.45,
            kind: 'spark',
          })
        }
        ci++
      }
    }

    const drawBeltTag = (
      x: number,
      y: number,
      text: string,
      active: boolean,
      color: string
    ) => {
      ctx.save()
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      let shown = text
      const maxTextW = 158
      if (ctx.measureText(shown).width > maxTextW) {
        while (shown.length > 4 && ctx.measureText(`${shown}…`).width > maxTextW) {
          shown = shown.slice(0, -1)
        }
        shown = `${shown}…`
      }
      const tw = ctx.measureText(shown).width + 14
      const th = 19
      ctx.fillStyle = active ? 'rgba(10, 22, 36, 0.94)' : 'rgba(15, 23, 42, 0.88)'
      ctx.strokeStyle = active ? color : 'rgba(100, 116, 139, 0.65)'
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.roundRect(x - tw / 2, y - th / 2, tw, th, 5)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = active ? '#f8fafc' : '#94a3b8'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(shown, x, y + 0.5)
      ctx.restore()
    }

    const drawWorkshop = (w: WorkshopBox) => {
      const hovered = hoverIdRef.current === w.id
      ctx.save()

      // 底部阴影
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)'
      ctx.beginPath()
      ctx.roundRect(w.x + 6, w.y + 8, w.w, w.h, 12)
      ctx.fill()

      // 外壳金属装甲框架(工业切角感 + 角色霓虹包边)
      ctx.fillStyle = w.bg
      ctx.strokeStyle = hovered ? '#ffffff' : w.accent
      ctx.lineWidth = hovered ? 2.6 : w.isActiveRoute ? 2.2 : 1.5
      ctx.beginPath()
      ctx.roundRect(w.x, w.y, w.w, w.h, 10)
      ctx.fill()
      ctx.stroke()

      // 内部深色工厂地板槽
      ctx.fillStyle = w.innerBg
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect(w.x + 8, w.y + 24, w.w - 16, w.h - 32, 6)
      ctx.fill()
      ctx.stroke()

      // 顶置霓虹照明灯带
      ctx.fillStyle = `${w.accent}44`
      ctx.fillRect(w.x + 16, w.y + 25, w.w - 32, 4)

      // 四角工业铆钉 + 底部黄黑警示饰条
      ctx.fillStyle = '#64748b'
      for (const [rx, ry] of [
        [w.x + 6, w.y + 6],
        [w.x + w.w - 9, w.y + 6],
        [w.x + 6, w.y + w.h - 9],
        [w.x + w.w - 9, w.y + w.h - 9],
      ]) {
        ctx.fillRect(rx, ry, 3, 3)
      }
      drawHazardStripeRect(ctx, w.x + w.w - 48, w.y + w.h - 14, 34, 7)

      // 顶部居中车间门牌(发光角色标题)
      const roleMeta = ROLE_COLORS[w.role]
      const signText = `${w.name}`
      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      const sw = Math.min(w.w - 16, ctx.measureText(signText).width + 22)
      const sx = w.x + w.w / 2 - sw / 2
      const sy = w.y - 11
      ctx.fillStyle = '#0f172a'
      ctx.strokeStyle = w.accent
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.roundRect(sx, sy, sw, 22, 5)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(signText, w.x + w.w / 2, sy + 11.5)

      // 角色小徽标(若该中转车间由特定入口机器单独走这一跳, 一并标出入口归属!) + 下一跳延迟
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      ctx.fillStyle = w.accent
      ctx.textAlign = 'left'
      const leftFooter =
        w.assignedServers && w.assignedServers.length > 0
          ? `← ${
              w.assignedServers.length === 1
                ? w.assignedServers[0]
                : `${w.assignedServers[0]}等${w.assignedServers.length}机`
            }`
          : zh
            ? roleMeta.labelZh
            : roleMeta.labelEn
      ctx.fillText(leftFooter, w.x + 14, w.y + w.h - 10)
      ctx.textAlign = 'right'
      ctx.fillStyle = '#cbd5e1'
      ctx.fillText(
        w.toNextMs > 0 ? `→ ${w.toNextMs}ms` : '—',
        w.x + w.w - 54,
        w.y + w.h - 10
      )

      // 绘制车间内的服务器机柜(支持多台机器: 入口最多直展 6 台, 中转/出口 4~6 台自动双排网格!)
      const maxShown = 6
      const shownServers = w.servers.slice(0, maxShown)
      if (shownServers.length === 0) {
        ctx.save()
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)'
        ctx.lineWidth = 1.2
        ctx.setLineDash([4, 4])
        ctx.beginPath()
        ctx.roundRect(w.x + 28, w.y + 52, w.w - 56, w.h - 90, 6)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
        ctx.fillStyle = '#64748b'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(
          w.isInferredMid
            ? zh
              ? '中转转发组'
              : 'Transit group'
            : zh
              ? '暂无成员节点'
              : 'No member servers',
          w.x + w.w / 2,
          w.y + w.h / 2
        )
        ctx.restore()
      } else if (w.isEntryWithArms) {
        // 入口/分叉源车间: 左侧竖排 1~6 台机柜, 机柜右侧端口直连迷你传送带发送发光方块!
        const rowCount = Math.max(1, shownServers.length)
        const availH = w.h - 56
        const rowH = availH / rowCount
        shownServers.forEach((srv, idx) => {
          const cy = w.y + 34 + idx * rowH + rowH / 2
          const rx = w.x + 16
          const rw = rowCount > 4 ? 36 : 42
          const rh = Math.min(48, Math.max(30, rowH - 12))
          const rackState = getServerRackState(srv, w.role, w.isInferredMid)
          drawFrontPixelRack(ctx, rx, cy - rh / 2 + 3, rw, rh, rackState, idx + 1, t)

          // 迷你内部传送带(直接衔接机柜右侧出料口)
          const beltStartX = rx + rw + 2
          const beltEndX = w.x + w.w - 10
          const beltW = Math.max(24, beltEndX - beltStartX)

          // 双轨金属迷你带
          ctx.fillStyle = '#0b1020'
          ctx.fillRect(beltStartX, cy - 6, beltW, 12)
          ctx.fillStyle = '#475569'
          ctx.fillRect(beltStartX, cy - 4.5, beltW, 9)
          ctx.fillStyle = '#1e293b'
          ctx.fillRect(beltStartX, cy - 3, beltW, 6)

          // 机柜侧出料法兰接口(若有独立选路则按该路由专属色亮边!)
          const srvRouteCol = srv.route ? w.routeColors?.[srv.route] : undefined
          ctx.fillStyle = srvRouteCol ?? '#64748b'
          ctx.strokeStyle = '#0b1020'
          ctx.lineWidth = 1.2
          ctx.fillRect(rx + rw - 1, cy - 6, 5, 12)
          ctx.strokeRect(rx + rw - 1, cy - 6, 5, 12)

          // 滚动微箭头 + 直接滑出的发光数据方块(与该机所走路由同色!)
          if (srv.healthy) {
            const chevStep = 18
            const chevOff = (t * 28) % chevStep
            ctx.strokeStyle = srvRouteCol ? `${srvRouteCol}aa` : 'rgba(103, 232, 249, 0.55)'
            ctx.lineWidth = 1.3
            ctx.lineCap = 'round'
            for (let dx = 10 + chevOff; dx < beltW - 6; dx += chevStep) {
              const cx = beltStartX + dx
              ctx.beginPath()
              ctx.moveTo(cx - 2.5, cy - 2.5)
              ctx.lineTo(cx + 1.5, cy)
              ctx.lineTo(cx - 2.5, cy + 2.5)
              ctx.stroke()
            }

            const travelLen = Math.max(24, beltW - 18)
            for (let k = 0; k < 2; k++) {
              const f = (t * 0.44 + idx * 0.27 + k * 0.5) % 1
              drawPacketCube(
                ctx,
                beltStartX + 10 + f * travelLen,
                cy,
                (k + idx) % 2 === 0,
                srvRouteCol
              )
            }
          }

          // 服务器名称 + 延迟小标签(左侧) + 专属选路胶囊(右侧, 一眼看出这台机器走哪一条单独的路!)
          ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, sans-serif'
          // 未探测的机器不是故障，名称不标红
          ctx.fillStyle = rackState === 'fault' ? '#fca5a5' : '#e2e8f0'
          ctx.textAlign = 'left'
          ctx.fillText(
            `${srv.name} · ${srv.to_next_ms > 0 ? `${srv.to_next_ms}ms` : rackState !== 'fault' ? '—' : zh ? '故障' : 'DOWN'}`,
            beltStartX + 7,
            cy - 12
          )

          if (srv.route && srvRouteCol) {
            const pillTxt = `→ ${srv.route}`
            ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, sans-serif'
            const maxPillW = 92
            let shownPill = pillTxt
            while (
              shownPill.length > 3 &&
              ctx.measureText(`${shownPill}…`).width > maxPillW
            ) {
              shownPill = shownPill.slice(0, -1)
            }
            if (shownPill !== pillTxt) shownPill = `${shownPill}…`
            const pw = ctx.measureText(shownPill).width + 8
            const ph = 13
            const px = beltEndX - pw
            const py = cy - 12 - ph / 2
            ctx.fillStyle = `${srvRouteCol}24`
            ctx.strokeStyle = `${srvRouteCol}bb`
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.roundRect(px, py, pw, ph, 3.5)
            ctx.fill()
            ctx.stroke()
            ctx.fillStyle = srvRouteCol
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(shownPill, px + pw / 2, py + ph / 2 + 0.5)
          }
        })
      } else {
        // 中转 / 出口车间: 1~3 台单排, 4~6 台自动双排网格, 杜绝文字互压!
        const count = Math.max(1, shownServers.length)
        const rows = count > 3 ? 2 : 1
        const cols = Math.ceil(count / rows)
        const innerTop = w.y + 32
        const footerTop = w.y + w.h - 22
        const availH = footerTop - innerTop
        const rowSlotH = availH / rows
        const badgeTop = 18
        const captionH = rows > 1 ? 24 : 28
        const rackW = cols >= 3 ? 42 : 50
        const rackH = Math.min(
          rows > 1 ? 46 : 78,
          Math.max(30, rowSlotH - badgeTop - captionH - 4)
        )
        const gapX = cols >= 3 ? 28 : 56
        const maxLabelW = Math.min(
          Math.floor((w.w - 20) / cols) - 4,
          cols > 1 ? rackW + gapX - 8 : w.w - 28
        )

        const fitLabel = (raw: string) => {
          if (ctx.measureText(raw).width <= maxLabelW) return raw
          let s = raw
          while (s.length > 2 && ctx.measureText(`${s}…`).width > maxLabelW) {
            s = s.slice(0, -1)
          }
          return `${s}…`
        }

        for (let rIdx = 0; rIdx < rows; rIdx++) {
          const rowItems = shownServers.slice(rIdx * cols, (rIdx + 1) * cols)
          const rCols = rowItems.length
          const totalRW = rCols * rackW + (rCols - 1) * gapX
          const startRX = w.x + w.w / 2 - totalRW / 2
          const slotTop = innerTop + rIdx * rowSlotH
          const rackY =
            slotTop +
            badgeTop +
            Math.max(0, (rowSlotH - badgeTop - captionH - rackH) / 2)

          rowItems.forEach((srv, cIdx) => {
            const rx = startRX + cIdx * (rackW + gapX)
            const rackState = getServerRackState(srv, w.role, w.isInferredMid)
            drawFrontPixelRack(
              ctx,
              rx,
              rackY,
              rackW,
              rackH,
              rackState,
              rIdx * cols + cIdx + 7,
              t
            )

            // 仅真正故障机柜冒烟(正常无出向探测的落地出口/中转节点绝不误判冒烟!)
            if (rackState === 'fault' && Math.random() < 0.14) {
              particles.push({
                x: rx + rackW * 0.65 + (Math.random() - 0.5) * 10,
                y: rackY - 4,
                vx: 4 + (Math.random() - 0.5) * 10,
                vy: -18 - Math.random() * 14,
                life: 0,
                maxLife: 1.4,
                kind: 'smoke',
              })
            }

            ctx.font =
              rows > 1
                ? '600 8.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
                : '600 9.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
            ctx.fillStyle = rackState === 'fault' ? '#fca5a5' : '#e2e8f0'
            ctx.textAlign = 'center'
            ctx.fillText(fitLabel(srv.name), rx + rackW / 2, rackY + rackH + 10)
            ctx.fillStyle =
              rackState === 'ok'
                ? '#6ee7b7'
                : rackState === 'fault'
                  ? '#f87171'
                  : '#7dd3fc'
            const statusText =
              rackState === 'ok'
                ? `${srv.to_next_ms}ms`
                : rackState === 'fault'
                  ? zh
                    ? '故障'
                    : 'DOWN'
                  : isUnprobed(srv)
                    ? zh
                      ? '未探测'
                      : 'No probe'
                    : w.role === 'exit'
                      ? zh
                        ? '落地出口'
                        : 'Exit'
                      : zh
                        ? '中转'
                        : 'Transit'
            ctx.fillText(
              statusText,
              rx + rackW / 2,
              rackY + rackH + (rows > 1 ? 19 : 21)
            )
          })
        }
      }

      if (w.servers.length > maxShown) {
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
        ctx.fillStyle = w.accent
        ctx.textAlign = 'right'
        ctx.fillText(`+${w.servers.length - maxShown}`, w.x + w.w - 14, w.y + 38)
      }

      ctx.restore()
    }

    // 轻量悬浮「选路策略胶囊」(去掉虚拟物理分流器盒子, 忠实体现真实转发链拓扑, 点击照样弹出全部候选路对比卡!)
    const drawSplitter = (sp: SplitterBox) => {
      const hovered = hoverIdRef.current === 'splitter'
      const isWeighted = sp.policy === 'weighted'
      const isFailover = sp.policy === 'failover'
      const activeCount = sp.routes.filter((rt) =>
        isWeighted
          ? rt.selected || rt.latency_ms > 0 || Boolean(rt.selected_by?.length)
          : rt.selected || Boolean(rt.selected_by?.length)
      ).length
      const allDown = activeCount === 0

      const accent = allDown
        ? '#f87171'
        : isWeighted
          ? '#34d399'
          : isFailover
            ? '#fbbf24'
            : '#38bdf8'
      const label = allDown
        ? zh
          ? `等待探测 · ${sp.routes.length}路 ▾`
          : `No link · ${sp.routes.length}R ▾`
        : isWeighted
          ? zh
            ? `按权重分流 · ${sp.routes.length}路 ▾`
            : `Weighted · ${sp.routes.length}R ▾`
          : isFailover
            ? zh
              ? `顺序主备 · ${sp.routes.length}路 ▾`
              : `Failover · ${sp.routes.length}R ▾`
            : zh
              ? `最低延迟 · ${sp.routes.length}路 ▾`
              : `Lowest RTT · ${sp.routes.length}R ▾`

      ctx.save()
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      const tw = Math.max(sp.w, ctx.measureText(label).width + 28)
      const cx = sp.x + sp.w / 2
      const bx = cx - tw / 2
      const by = sp.y
      const bh = sp.h

      // 底部阴影
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
      ctx.beginPath()
      ctx.roundRect(bx + 2, by + 3, tw, bh, bh / 2)
      ctx.fill()

      // 深空玻璃胶囊
      ctx.fillStyle = hovered ? 'rgba(15, 32, 56, 0.96)' : 'rgba(10, 20, 36, 0.92)'
      ctx.strokeStyle = hovered ? '#ffffff' : accent
      ctx.lineWidth = hovered ? 1.8 : 1.4
      ctx.beginPath()
      ctx.roundRect(bx, by, tw, bh, bh / 2)
      ctx.fill()
      ctx.stroke()

      // 呼吸状态小灯
      const pulse = 0.65 + 0.35 * Math.sin(t * 4.5)
      ctx.fillStyle = `${accent}55`
      ctx.beginPath()
      ctx.arc(bx + 12, by + bh / 2, 5.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = accent
      ctx.globalAlpha = pulse
      ctx.beginPath()
      ctx.arc(bx + 12, by + bh / 2, 2.7, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1

      // 策略文字
      ctx.fillStyle = '#f8fafc'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, bx + 22, by + bh / 2 + 0.5)
      ctx.restore()
    }

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      t += dt
      if (happyTimerRef.current > 0) happyTimerRef.current = Math.max(0, happyTimerRef.current - dt)

      const curLayout = layoutRef.current

      // 1. 深空工业蓝图网格背景
      ctx.clearRect(0, 0, width, height)
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.42,
        30,
        width * 0.5,
        height * 0.48,
        Math.max(width, height) * 0.72
      )
      bgGrad.addColorStop(0, '#142038')
      bgGrad.addColorStop(1, '#0b101d')
      ctx.fillStyle = bgGrad
      ctx.fillRect(0, 0, width, height)

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.055)'
      ctx.lineWidth = 1
      const step = 36
      for (let x = (camRef.current.x * 0.4) % step; x < width; x += step) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
      for (let y = (camRef.current.y * 0.4) % step; y < height; y += step) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }

      // 2. 世界相机坐标系
      ctx.save()
      ctx.translate(width / 2, height / 2)
      ctx.scale(camRef.current.zoom, camRef.current.zoom)
      ctx.translate(camRef.current.x, camRef.current.y)

      // 先画备用/带隧道的传送带, 再画主轨传送带, 保证上层主轨压在地下虚线之上!
      const sortedBelts = [...curLayout.belts].sort((a, b) => {
        const wa = a.tunnel ? 0 : a.active ? 2 : 1
        const wb = b.tunnel ? 0 : b.active ? 2 : 1
        return wa - wb
      })
      for (const b of sortedBelts) drawBeltPolyline(b)

      // 绘制全部车间平台
      for (const w of curLayout.workshops) drawWorkshop(w)

      // 绘制分流器
      if (curLayout.splitter) drawSplitter(curLayout.splitter)

      // 绘制巡检小橘猫 / 看板娘(精准定位真正有故障机柜的车间右下角外侧抢修; 无故障时站在空旷走廊/分流器顶上方, 绝不遮挡任何文字!)
      const activeSet = sprites?.[charRef.current]
      const unhealthyBay = curLayout.workshops.find((w) =>
        w.servers.some((s) => getServerRackState(s, w.role, w.isInferredMid) === 'fault')
      )
      const hasUnhealthy = Boolean(unhealthyBay)
      let anchorX = 0
      let anchorY = 0
      let bubbleAbove = false
      if (unhealthyBay) {
        anchorX = unhealthyBay.x + unhealthyBay.w + 30
        anchorY = unhealthyBay.y + unhealthyBay.h - 12
        bubbleAbove = false
      } else if (curLayout.workshops[0]) {
        const w0 = curLayout.workshops[0]
        anchorX = w0.x + w0.w / 2
        anchorY = w0.y + w0.h + 52
        bubbleAbove = false
      }

      const isHappy = happyTimerRef.current > 0
      const bob = Math.sin(t * (isHappy ? 12 : 3.6)) * (isHappy ? 4 : 1.5)
      const spriteImg = isHappy
        ? activeSet?.happy
        : hasUnhealthy
          ? activeSet?.repair
          : activeSet?.fast ?? activeSet?.walk

      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
      ctx.beginPath()
      ctx.ellipse(anchorX, anchorY + 2, 16, 6, 0, 0, Math.PI * 2)
      ctx.fill()

      const drawSz = charRef.current === 'mascot' ? 60 : 52
      if (spriteImg && spriteImg.complete && spriteImg.naturalWidth > 0) {
        ctx.save()
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(
          spriteImg,
          anchorX - drawSz / 2,
          anchorY - drawSz + 6 - bob,
          drawSz,
          drawSz
        )
        ctx.restore()
      }

      if (isHappy && Math.random() < 0.16) {
        particles.push({
          x: anchorX + (Math.random() - 0.5) * 18,
          y: anchorY - 46,
          vx: (Math.random() - 0.5) * 14,
          vy: -24 - Math.random() * 12,
          life: 0,
          maxLife: 1.0,
          kind: 'heart',
        })
      }

      // 角色小气泡(自动避让机柜与车间标题牌!)
      const bubbleText = isHappy
        ? zh
          ? '❤️ 呼噜~'
          : '❤️ Purr~'
        : hasUnhealthy
          ? zh
            ? '🔧 排查故障节点!'
            : '🔧 Fixing node!'
          : zh
            ? `⚡ 链路畅通 ${chain.end_to_end_ms}ms`
            : `⚡ ${chain.end_to_end_ms}ms`
      ctx.save()
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, sans-serif'
      const btw = ctx.measureText(bubbleText).width + 14
      const bth = 19
      const btx = anchorX - btw / 2
      const bty = bubbleAbove ? anchorY - drawSz - 18 : anchorY + 8
      ctx.fillStyle = hasUnhealthy && !isHappy ? 'rgba(127, 29, 29, 0.94)' : 'rgba(15, 23, 42, 0.94)'
      ctx.strokeStyle = isHappy ? '#f472b6' : hasUnhealthy ? '#f87171' : '#38bdf8'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.roundRect(btx, bty, btw, bth, 5)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#f8fafc'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(bubbleText, anchorX, bty + bth / 2 + 0.5)
      ctx.restore()

      // 3. 粒子(故障冒烟 / 丢包火花 / 摸头爱心)
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.life += dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        if (p.life >= p.maxLife) {
          particles.splice(i, 1)
          continue
        }
        const alpha = Math.max(0, 1 - p.life / p.maxLife)
        ctx.save()
        ctx.globalAlpha = alpha
        if (p.kind === 'smoke') {
          ctx.fillStyle = '#cbd5e1'
          const sz = 4 + (p.life / p.maxLife) * 6
          ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz)
        } else if (p.kind === 'spark') {
          ctx.fillStyle = '#f87171'
          ctx.fillRect(p.x - 2, p.y - 2, 4, 4)
        } else if (p.kind === 'heart') {
          ctx.font = '12px sans-serif'
          ctx.fillText('❤️', p.x, p.y)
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
  }, [sprites, chain.end_to_end_ms, zh])

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { wx: 0, wy: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      wx: (clientX - rect.left - rect.width / 2) / camRef.current.zoom - camRef.current.x,
      wy: (clientY - rect.top - rect.height / 2) / camRef.current.zoom - camRef.current.y,
    }
  }

  const worldToScreen = (wx: number, wy: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: rect.width / 2 + (wx + camRef.current.x) * camRef.current.zoom,
      y: rect.height / 2 + (wy + camRef.current.y) * camRef.current.zoom,
    }
  }

  const hitTest = (wx: number, wy: number) => {
    const cur = layoutRef.current
    if (
      cur.splitter &&
      wx >= cur.splitter.x - 12 &&
      wx <= cur.splitter.x + cur.splitter.w + 12 &&
      wy >= cur.splitter.y - 6 &&
      wy <= cur.splitter.y + cur.splitter.h + 6
    ) {
      return { id: 'splitter', kind: 'splitter' as const, splitter: cur.splitter }
    }
    for (const w of cur.workshops) {
      if (wx >= w.x && wx <= w.x + w.w && wy >= w.y - 14 && wy <= w.y + w.h) {
        return { id: w.id, kind: 'group' as const, workshop: w }
      }
    }
    return null
  }

  const handleTap = (clientX: number, clientY: number) => {
    const { wx, wy } = screenToWorld(clientX, clientY)
    const cur = layoutRef.current

    // 检测点击角色摸头(与渲染锚点严格一致)
    const unhealthyBay = cur.workshops.find((w) =>
      w.servers.some((s) => getServerRackState(s, w.role, w.isInferredMid) === 'fault')
    )
    let anchorX = 0
    let anchorY = 0
    if (unhealthyBay) {
      anchorX = unhealthyBay.x + unhealthyBay.w + 30
      anchorY = unhealthyBay.y + unhealthyBay.h - 12
    } else if (cur.workshops[0]) {
      anchorX = cur.workshops[0].x + cur.workshops[0].w / 2
      anchorY = cur.workshops[0].y + cur.workshops[0].h + 52
    }
    if (Math.hypot(wx - anchorX, wy - (anchorY - 24)) < 34) {
      happyTimerRef.current = 2.6
      return
    }

    const hit = hitTest(wx, wy)
    if (!hit) {
      onSelectInspect?.(null)
      return
    }
    if (hit.kind === 'splitter') {
      const pt = worldToScreen(hit.splitter.x + hit.splitter.w / 2, hit.splitter.y)
      onSelectInspect?.({
        kind: 'splitter',
        policy: hit.splitter.policy,
        failoverMs: hit.splitter.failoverMs,
        routes: hit.splitter.routes,
        x: pt.x,
        y: pt.y,
      })
      return
    }
    const w = hit.workshop
    const pt = worldToScreen(w.x + w.w / 2, w.y)
    onSelectInspect?.({
      kind: 'group',
      groupName: w.name,
      role: w.role,
      toNextMs: w.toNextMs,
      lossPct: w.lossPct,
      servers: w.servers,
      isInferredMid: w.isInferredMid,
      x: pt.x,
      y: pt.y,
    })
  }

  return (
    <canvas
      ref={canvasRef}
      className={cn(
        'block h-full w-full touch-none select-none',
        pointerHover ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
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
          return
        }
        const { wx, wy } = screenToWorld(e.clientX, e.clientY)
        const hit = hitTest(wx, wy)
        hoverIdRef.current = hit?.id ?? null
        setPointerHover(Boolean(hit))
      }}
      onPointerUp={(e) => {
        if (dragRef.current && !dragRef.current.moved) {
          handleTap(e.clientX, e.clientY)
        }
        dragRef.current = null
      }}
      onPointerCancel={() => {
        dragRef.current = null
      }}
      onPointerLeave={() => {
        hoverIdRef.current = null
        setPointerHover(false)
      }}
      onWheel={(e) => {
        // React 的滚轮监听是 passive 的，preventDefault 不生效还会每次报错；页面本身不滚动，不需要拦
        const factor = e.deltaY < 0 ? 1.08 : 0.92
        camRef.current.zoom = Math.max(
          0.42,
          Math.min(1.6, camRef.current.zoom * factor)
        )
      }}
    />
  )
}
