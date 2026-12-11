import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  continentOf, diffEvents, groupTabs, initialEvents, isNight, loadInfo, mapMarkers, mergeEvents, niceMax, niceSpeedMax, paneStatus,
  columnSource, resampleColumns, resampleFlags, selectPaneServers, serverCountry, slatLevels, statusCounts, subsolarPoint, uptimeShort, utcOffsetLabel,
} from './pane-model.ts'

const servers = [
  { name: 'tokyo', online: true, region: '🇯🇵', cpu_pct: 24, mem_used: 2, mem_total: 4, disk_used: 10, disk_total: 100, uptime: 90000, upload_speed: 5, download_speed: 5 },
  { name: 'berlin', online: false, region: 'DE · Frankfurt', disk_used: 70, disk_total: 100, last_seen: '2026-12-10T00:00:00Z' },
  { name: 'hot', online: true, region_country: 'US', cpu_pct: 93, loadavg: '6.00 5.00 4.00', cpu_cores: 2, cpu_threads: 4, uptime: 600 },
  { name: 'nowhere', online: true, region: 'Lab', cpu_pct: 5, uptime: 7200 },
]
const base = { group: 'all', query: '', onlineOnly: false, sort: 'default' }

test('状态分级：离线、CPU 或内存到 90% 算高载，其余在线', () => {
  assert.deepEqual(servers.map(paneStatus), ['online', 'offline', 'high', 'online'])
  assert.equal(paneStatus({ online: true, mem_used: 95, mem_total: 100 }), 'high')
  assert.deepEqual(statusCounts(servers), { online: 2, high: 1, offline: 1, total: 4 })
})

test('负载按逻辑 CPU 数换算占比，没报核数时只给负载值', () => {
  assert.deepEqual(loadInfo(servers[2]), { load1: 6, pct: 100 })
  assert.deepEqual(loadInfo({ loadavg: '1.00 0 0', cpu_cores: 4, cpu_threads: 8 }), { load1: 1, pct: 12.5 })
  assert.deepEqual(loadInfo({ loadavg: '0.50 0 0' }), { load1: 0.5, pct: undefined })
  assert.equal(loadInfo({}), undefined)
})

test('地区认成国家代码后归到大洲，认不出的进未分组', () => {
  assert.equal(serverCountry(servers[0]), 'JP')
  assert.equal(serverCountry(servers[2]), 'US')
  assert.equal(continentOf('hk'), 'AS')
  assert.equal(continentOf('ZZ'), undefined)
  assert.deepEqual(groupTabs(servers), [
    { key: 'all', label: '全部', count: 4 }, { key: 'AS', label: '亚洲', count: 1 }, { key: 'EU', label: '欧洲', count: 1 },
    { key: 'NA', label: '北美洲', count: 1 }, { key: 'none', label: '未分组', count: 1 },
  ])
})

test('筛选：分组、仅在线、搜索、按国家；排序把没有数据的排最后', () => {
  const names = (selection) => selectPaneServers(servers, { ...base, ...selection }).map((item) => item.server.name)
  assert.deepEqual(names({}), ['tokyo', 'berlin', 'hot', 'nowhere'])
  assert.deepEqual(names({ group: 'EU' }), ['berlin'])
  assert.deepEqual(names({ group: 'none' }), ['nowhere'])
  assert.deepEqual(names({ onlineOnly: true }), ['tokyo', 'hot', 'nowhere'])
  assert.deepEqual(names({ query: 'frank' }), ['berlin'])
  assert.deepEqual(names({ country: 'US' }), ['hot'])
  assert.deepEqual(names({ sort: 'cpu' }), ['hot', 'tokyo', 'nowhere', 'berlin'])
  assert.deepEqual(names({ sort: 'disk' }), ['berlin', 'tokyo', 'hot', 'nowhere'])
  assert.deepEqual(names({ sort: 'uptime' }), ['tokyo', 'nowhere', 'hot', 'berlin'])
  assert.equal(selectPaneServers(servers, { ...base, sort: 'cpu' })[0].index, 2)
})

test('在线时长与时区写法', () => {
  assert.equal(uptimeShort(48 * 86400 + 14 * 3600 + 59), '48d 14h')
  assert.equal(uptimeShort(3 * 3600 + 20 * 60), '3h 20m')
  assert.equal(uptimeShort(59), '0m')
  assert.equal(uptimeShort(undefined), '—')
  assert.equal(utcOffsetLabel(-480), 'UTC+8')
  assert.equal(utcOffsetLabel(210), 'UTC-3:30')
  assert.equal(utcOffsetLabel(0), 'UTC+0')
})

test('事件流：打开页面时列出离线与高载，离线在前、时间取最后心跳', () => {
  const events = initialEvents(servers, 1000)
  assert.deepEqual(events.map((event) => [event.name, event.tone, event.title]), [['berlin', 'danger', '节点离线'], ['hot', 'warn', '负载偏高']])
  assert.equal(events[0].at, Date.parse('2026-12-10T00:00:00Z'))
  assert.equal(events[1].detail, 'CPU 93.0% 高载 · Load 6.00')
})

test('事件流：两帧之间只记状态变化，新服务器不算', () => {
  const next = [
    { ...servers[0], online: false }, { ...servers[1], online: true }, { ...servers[2], cpu_pct: 20 }, servers[3],
    { name: 'new', online: false },
  ]
  const events = diffEvents(servers, next, 5000)
  assert.deepEqual(events.map((event) => [event.name, event.tone, event.title, event.at]), [
    ['tokyo', 'danger', '节点离线', 5000], ['berlin', 'ok', '恢复在线', 5000], ['hot', 'ok', '负载回落', 5000],
  ])
  assert.deepEqual(diffEvents(servers, servers, 6000), [])
  const merged = mergeEvents(initialEvents(servers, 1000), events, 4)
  assert.deepEqual(merged.map((event) => event.name), ['tokyo', 'berlin', 'hot', 'berlin'])
  const list = initialEvents(servers, 1000)
  assert.equal(mergeEvents(list, []), list)
})

test('点阵图：列数对齐、点亮格数、刻度上限', () => {
  assert.deepEqual(resampleColumns([1, 2], 4), [null, null, 1, 2])
  assert.deepEqual(resampleColumns([1, 3, null, 5, null, null], 3), [2, 5, null])
  assert.deepEqual(resampleFlags([true, false, false, false], 2), [true, false])
  assert.deepEqual(resampleFlags([true], 3), [false, false, true])
  // 历史图：数据比列少时拉伸铺满，而不是挤在右边
  assert.deepEqual(resampleColumns([1, 2], 4, true), [1, 1, 2, 2])
  assert.deepEqual(resampleFlags([true, false], 5, true), [true, true, true, false, false])
  assert.deepEqual([0, 1, 2, 3].map((column) => columnSource(column, 2, 4)), [-2, -1, 0, 1])
  assert.deepEqual([0, 1, 2, 3].map((column) => columnSource(column, 2, 4, true)), [0, 0, 1, 1])
  assert.equal(columnSource(2, 9, 3), 6)
  assert.equal(columnSource(0, 0, 3), -1)
  assert.deepEqual(slatLevels([null, 0, 50, 100, 250], 10, 100), [-1, 1, 5, 10, 10])
  assert.deepEqual(slatLevels([3], 8, 0), [1])
  assert.equal(niceMax(0), 1)
  assert.equal(niceMax(37), 50)
  assert.equal(niceMax(100), 100)
  assert.equal(niceMax(101), 200)
  assert.equal(niceMax(3, 10), 10)
  // 498 Mbps → 500 Mbps；900 Mbps → 1 Gbps；bytes 单位按 1024 进位
  assert.equal(niceSpeedMax(498e6 / 8, 'bits'), 500e6 / 8)
  assert.equal(niceSpeedMax(900e6 / 8, 'bits'), 1e9 / 8)
  assert.equal(niceSpeedMax(0, 'bits'), 1 / 8)
  assert.equal(niceSpeedMax(3 * 1024 * 1024, 'bytes'), 5 * 1024 * 1024)
  assert.equal(niceSpeedMax(700 * 1024, 'bytes'), 1000 * 1024)
})

test('晨昏线：春分正午直射点在赤道、本初子午线附近，夏至直射北回归线', () => {
  const [lon, lat] = subsolarPoint(Date.parse('2026-03-20T12:00:00Z'))
  assert.ok(Math.abs(lat) < 0.5, `纬度 ${lat}`)
  assert.ok(Math.abs(lon - 1.9) < 1, `经度 ${lon}`)
  const june = subsolarPoint(Date.parse('2026-06-21T00:00:00Z'))
  assert.ok(Math.abs(june[1] - 23.44) < 0.3, `纬度 ${june[1]}`)
  assert.ok(Math.abs(Math.abs(june[0]) - 180) < 1.5, `经度 ${june[0]}`)
  const sun = [0, 0]
  assert.equal(isNight(0, 0, sun), false)
  assert.equal(isNight(180, 0, sun), true)
  assert.equal(isNight(80, 30, sun), false)
  assert.equal(isNight(100, 30, sun), true)
})

test('地图标记：同一国家并成一个，带各状态台数', () => {
  const markers = mapMarkers([...servers, { name: 'osaka', online: false, region: 'JP' }])
  assert.deepEqual(markers.map((marker) => [marker.code, marker.total, marker.counts]), [
    ['DE', 1, { online: 0, high: 0, offline: 1 }], ['JP', 2, { online: 1, high: 0, offline: 1 }], ['US', 1, { online: 0, high: 1, offline: 0 }],
  ])
  assert.deepEqual(markers[1].servers.map((server) => server.index), [0, 4])
})

test('历史数据：系统指标按时间戳对齐、缺样留空；延迟拆成数值与丢包标记', async () => {
  const { alignSystemSeries, bucketTimes, pingColumns } = await import('./pane-model.ts')
  const history = alignSystemSeries({
    cpu_pct: [{ t: 100, value: 10 }, { t: 300, value: 30 }],
    mem_used: [{ t: 100, value: 1 }, { t: 200, value: 2 }], mem_total: [{ t: 100, value: 4 }, { t: 200, value: 0 }],
    upload_speed: [{ t: 200, value: -1 }, { t: 300, value: 7 }], download_speed: [{ t: 0, value: 9 }],
  })
  assert.deepEqual(history, { times: [100, 200, 300], cpu: [10, null, 30], mem: [25, null, null], up: [null, null, 7], down: [null, null, null] })
  assert.deepEqual(pingColumns([{ ms: 40, loss: 0 }, { ms: 45, loss: 2 }, { ms: -1, loss: 100 }, { ms: -1, loss: -1 }]), { values: [40, 45, null, null], flags: [false, true, true, false] })
  assert.deepEqual(bucketTimes(3, 1000, 300), [300, 600, 900])
  assert.deepEqual(bucketTimes(3, 1000, 0), [])
})
