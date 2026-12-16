import assert from 'node:assert/strict'
import test from 'node:test'
import { getRegionGeoRank, resolveContinent } from './pixel-room-art.ts'
import {
  packRoomRows,
  roomAlert,
  roomLayoutKey,
  serverMetrics,
  serverPing,
} from './pixel-room-state.ts'



const check = (value, message) => assert.ok(value, message)

const diskFull = {
  online: true,
  cpu_pct: 0.3,
  mem_used: 13,
  mem_total: 100,
  disk_used: 100,
  disk_total: 100,
}

test('告警：标签保留具体指标，健康和高速传输只显示名称，离线不沿用旧指标', () => {
  const disk = serverMetrics(diskFull, true)
  check(disk.labelStatus === '硬盘 100%', '告警标签保留具体指标')
  check(
    serverMetrics({ ...diskFull, disk_used: 80 }, true).labelStatus === '',
    '健康服务器只显示名称'
  )
  check(
    serverMetrics(
      { online: true, cpu_pct: 42, download_speed: 30 * 1024 * 1024 },
      true
    ).labelStatus === '',
    '高速传输不显示告警指标'
  )
  const cpu = serverMetrics({ online: true, cpu_pct: 88 }, true)
  const offline = serverMetrics({ ...diskFull, online: false }, true)
  check(
    disk.statusText === '硬盘 100%' && disk.loadPct === 100,
    '硬盘满时显示实际告警'
  )
  check(serverMetrics(diskFull, false).statusText === 'Disk 100%', '英文硬盘告警')
  check(cpu.statusText === 'CPU 88%' && cpu.status === 'overload', 'CPU 单独告警')
  check(
    offline.labelStatus === '离线' && offline.alertPct === 0,
    '离线不使用旧指标'
  )
  check(roomAlert([cpu, disk, offline]) === disk, '同一机房按实际告警选机器')
  check(roomAlert([offline]) === offline, '没有过载时可以处理离线')
  check(
    roomAlert([serverMetrics({ online: true }, true)]) === undefined,
    '没有指标不告警'
  )
})

test('告警：CPU、内存、硬盘同时偏高时写最该处理的那一项；没有有效容量不伪报', () => {
  for (const [cpuPct, mem, storage, expected] of [
    [84, 89, 91, 'CPU 84%'],
    [85, 89, 91, 'CPU 85%'],
    [10, 90, 91, '内存 90%'],
    [90, 91, 92, '硬盘 92%'],
    [95, 98, 93, '内存 98%'],
    [99, 95, 98, 'CPU 99%'],
    [100, 100, 100, '硬盘 100%'],
  ]) {
    const metrics = serverMetrics(
      { ...diskFull, cpu_pct: cpuPct, mem_used: mem, disk_used: storage },
      true
    )
    check(
      metrics.statusText === expected,
      `应显示 ${expected}，实际为 ${metrics.statusText}`
    )
  }
  const missing = serverMetrics(
    { online: true, disk_used: 42, disk_total: 0 },
    true
  )
  check(
    missing.statusText === '在线' && missing.status === 'healthy',
    '无有效容量不能伪报 0% 或告警'
  )
})

test('分排：按洲合排，能排一行不另起，不出现孤立行，不丢失也不重排机房', () => {
  function layout(codes, columns) {
    const sorted = codes.sort((a, b) => getRegionGeoRank(a) - getRegionGeoRank(b))
    const rooms = sorted.map((code) => ({
      code,
      continent: resolveContinent(code),
    }))
    return packRoomRows(rooms, columns)
      .map((row) => row.map((r) => r.code).join(' '))
      .join('/')
  }
  const sample = ['US', 'JP', 'CN', 'TW', 'HK']
  check(layout(sample, 3) === 'CN HK TW/JP US', '日本和美国合排')
  check(layout(sample, 4) === 'CN HK TW/JP US', '四列也避免末行只有美国')
  check(layout(sample, 5) === 'CN HK TW JP US', '能排一行就不另起一行')
  check(
    layout(['GB', 'DE', 'US', 'CA', 'MX'], 3) === 'GB DE/US CA MX',
    '可同洲排满时不混排'
  )
  check(
    layout(['US', 'MN', 'HK', 'DE'], 3) === 'HK MN/DE US',
    '洲内没有专用排名的国家也按洲排序'
  )
  for (let n = 0; n <= 36; n++) {
    const rooms = Array.from({ length: n }, (_, i) => ({
      continent: String(Math.floor(i / 4)),
    }))
    for (let cols = 1; cols <= 6; cols++) {
      const rows = packRoomRows(rooms, cols)
      check(rows.length === Math.ceil(n / cols), '不增加额外行')
      check(
        rows.every((r) => r.length > 0 && r.length <= cols),
        '每行列数适合屏幕'
      )
      check(
        rows.flat().length === n && rows.flat().every((v, i) => v === rooms[i]),
        '机房不丢失、不重排'
      )
      if (n >= rows.length * 2)
        check(
          rows.every((r) => r.length > 1),
          '列数允许时不出现孤立行'
        )
    }
  }
})

test('巡检路线：实时刷新和报警变化不重置镜头，地图变了才重新定位', () => {
  const patrolRoom = {
    roomKey: 'HK-0',
    cx: -170,
    cy: 0,
    servers: [{ online: true, cpu_pct: 10 }],
  }
  const initialLayout = roomLayoutKey([patrolRoom])
  check(
    roomLayoutKey([
      { ...patrolRoom, servers: [{ online: false, cpu_pct: 96 }] },
    ]) === initialLayout,
    '实时刷新和报警变化不应重置连接点上的巡检路线与镜头'
  )
  for (const changed of [
    { ...patrolRoom, roomKey: 'JP-0' },
    { ...patrolRoom, cx: 170 },
    { ...patrolRoom, cy: 200 },
    { ...patrolRoom, servers: [...patrolRoom.servers, { online: true }] },
  ]) {
    check(roomLayoutKey([changed]) !== initialLayout, '地图变化后需要重新定位')
  }
})

test('延迟：超时只排除在平均值外，全部超时保留丢包率，没探测或离线不误报', () => {
  const samplePing = (current_ms, loss_pct) => ({
    current_ms,
    loss_pct,
    label: 'target',
    buckets: [],
  })
  const mixedPing = serverPing(
    {
      online: true,
      ping: [samplePing(21, 0), samplePing(51, 2.5), samplePing(-1, 5)],
    },
    true
  )
  check(
    mixedPing.latency === '36 ms' && mixedPing.loss === '2.5%',
    '超时只排除在延迟平均值外'
  )
  const timeoutServer = { online: true, ping: [samplePing(-1, 100)] }
  const timeoutPing = serverPing(timeoutServer, true)
  check(
    timeoutPing.timedOut &&
      timeoutPing.latency === '超时' &&
      timeoutPing.loss === '100.0%',
    '全部超时时保留丢包率'
  )
  check(serverPing(timeoutServer, false).latency === 'Timeout', '英文超时')
  const zeroPing = serverPing({ online: true, ping: [samplePing(0, 0)] }, true)
  check(
    zeroPing.latency === '0 ms' && zeroPing.loss === '0.0%',
    '有效零值不能视为无数据'
  )
  for (const server of [
    { online: true },
    { online: true, ping: [] },
    { ...timeoutServer, online: false },
  ]) {
    const empty = serverPing(server, true)
    check(
      empty.latency === '—' && empty.loss === '—' && !empty.timedOut,
      '未探测或已离线时不误报'
    )
  }
})
