import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  alignSystemSeries, attentionList, barTone, bucketTimes, continentOf, cosmosOverview, cosmosRegions, expiryBrief, groupTabs, latencyStats, latencyTone,
  loadInfo, loadTone, lossTone, quotaPct, reasonText, ribbonGrade, selectServers, serverReasons, uptimeLong, uptimeShort,
} from './cosmos-model.ts'
import { PACE_MIN_GAP_MS, pacedDue, pacedWait } from './cosmos-settings.ts'

const NOW = Date.parse('2026-12-18T00:00:00Z')
const servers = [
  { name: 'tokyo', online: true, region: '🇯🇵', cpu_pct: 20, mem_used: 2, mem_total: 4, disk_used: 10, disk_total: 100, uptime: 90000, upload_speed: 5, download_speed: 7, traffic_used: 50, traffic_limit: 100 },
  { name: 'berlin', online: false, region_country: 'DE', cpu_pct: 99, disk_used: 70, disk_total: 100, upload_speed: 100, download_speed: 100 },
  { name: 'hot', online: true, region_country: 'US', cpu_pct: 93, mem_used: 85, mem_total: 100, uptime: 600, upload_speed: 1, download_speed: 2, traffic_used: 95, traffic_limit: 100 },
  { name: 'lab', online: true, region: 'Lab', cpu_pct: 5, uptime: 7200 },
]
const base = { group: 'all', region: '', status: 'all', query: '', sort: 'default' }
const names = (selection) => selectServers(servers, { ...base, ...selection }).map((item) => item.server.name)

test('档位：资源 80% 起提醒、90% 起告警，正常时资源条用各自的本色', () => {
  assert.deepEqual([undefined, 79.9, 80, 89.9, 90].map(loadTone), ['good', 'good', 'warn', 'warn', 'bad'])
  assert.deepEqual([barTone(40, 'ice'), barTone(85, 'ice'), barTone(95, 'nebula')], ['ice', 'warn', 'bad'])
  assert.deepEqual([undefined, -1, 50, 200, 400].map(latencyTone), ['muted', 'muted', 'good', 'warn', 'bad'])
  assert.deepEqual([undefined, 0, 0.1, 3, 10].map(lossTone), ['muted', 'zero', 'mild', 'warn', 'bad'])
})

test('状态带一格：整格没数据是缺测，只有延迟没回算超时，其余按延迟和丢包取较差的一档', () => {
  assert.equal(ribbonGrade(undefined), 'missing')
  assert.equal(ribbonGrade({ ms: null, loss: null }), 'missing')
  assert.equal(ribbonGrade({ ms: null, loss: 100 }), 'bad')
  assert.equal(ribbonGrade({ ms: 30, loss: 0 }), 'good')
  assert.equal(ribbonGrade({ ms: 30, loss: 1 }), 'mild')
  assert.equal(ribbonGrade({ ms: 250, loss: 0 }), 'warn')
  assert.equal(ribbonGrade({ ms: 30, loss: 12 }), 'bad')
})

test('总览：平均值和实时网速只算在线的，离线机器的旧读数不计入', () => {
  const overview = cosmosOverview(servers)
  assert.deepEqual([overview.total, overview.online, overview.offline, overview.onlinePct], [4, 3, 1, 75])
  assert.equal(overview.cpuAvg, (20 + 93 + 5) / 3)
  assert.equal(overview.cpuHigh, 1)
  assert.deepEqual([overview.speedIn, overview.speedOut], [9, 6])
  assert.equal(overview.periodUsed, 145)
  assert.equal(cosmosOverview([]).onlinePct, 0)
})

test('地区：按国家归并，认不出地区的服务器不进地区列表', () => {
  const regions = cosmosRegions([...servers, { name: 'osaka', online: false, region: '🇯🇵', download_speed: 9 }])
  assert.deepEqual(regions.map((region) => [region.key, region.total, region.online]), [['JP', 2, 1], ['DE', 1, 0], ['US', 1, 1]])
  assert.equal(regions[0].inSpeed, 7)
  assert.equal(regions[0].label, '日本')
})

test('分组胶囊：按大洲分，认不出的归未分组；只有一个大洲时不分组', () => {
  assert.deepEqual(groupTabs(servers).map((tab) => [tab.key, tab.count]), [['all', 4], ['AS', 1], ['EU', 1], ['NA', 1], ['none', 1]])
  assert.deepEqual(groupTabs(servers.slice(0, 1)).map((tab) => tab.key), ['all'])
  assert.equal(continentOf('jp'), 'AS')
})

test('筛选：分组、地区、状态、搜索可叠加，返回项带主控里的原始序号', () => {
  assert.deepEqual(names({ group: 'none' }), ['lab'])
  assert.deepEqual(names({ region: 'DE' }), ['berlin'])
  assert.deepEqual(names({ status: 'offline' }), ['berlin'])
  assert.deepEqual(names({ status: 'online', query: ' HOT ' }), ['hot'])
  assert.deepEqual(names({ query: '日本' }), ['tokyo'])
  assert.deepEqual(selectServers(servers, { ...base, region: 'US' }).map((item) => item.index), [2])
})

test('排序：硬盘和在线时长从大到小，没有数据的排最后；离线机器不算在线时长', () => {
  assert.deepEqual(names({ sort: 'disk' }), ['berlin', 'tokyo', 'hot', 'lab'])
  assert.deepEqual(names({ sort: 'uptime' }), ['tokyo', 'lab', 'hot', 'berlin'])
})

test('需关注：离线只报离线，资源和流量按 80% / 90% 分级，告警排在提醒前', () => {
  assert.deepEqual(serverReasons(servers[1], NOW).map((reason) => reason.kind), ['offline'])
  const hot = serverReasons(servers[2], NOW)
  assert.deepEqual(hot.map((reason) => [reason.kind, reason.level]), [['cpu', 'bad'], ['traffic', 'bad'], ['memory', 'warn']])
  assert.equal(reasonText(hot[0]), 'CPU 使用率过高 · 93.0 %')
  assert.deepEqual(serverReasons(servers[0], NOW), [])
  assert.deepEqual(attentionList(servers, NOW).map((issue) => issue.name), ['berlin', 'hot'])
})

test('需关注：3 天内到期提醒，已过期告警；离线的机器也带上到期提示', () => {
  const soon = serverReasons({ online: true, renewal_cycle: 'monthly', expires_at: '2026-12-20T00:00:00Z' }, NOW)
  assert.deepEqual(soon.map((reason) => [reason.kind, reason.level, reason.reading]), [['expiry', 'warn', '2 天']])
  const gone = serverReasons({ online: false, renewal_cycle: 'monthly', expires_at: '2026-12-10T00:00:00Z' }, NOW)
  assert.deepEqual(gone.map((reason) => reason.kind), ['offline', 'expiry'])
  assert.equal(gone[1].label, '已过期')
})

test('到期文字：永久写长期，7 天内红、30 天内橙，没填到期日不显示', () => {
  assert.deepEqual(expiryBrief({ renewal_cycle: 'permanent' }, NOW), { text: '长期' })
  assert.equal(expiryBrief({}, NOW), undefined)
  assert.deepEqual(expiryBrief({ renewal_cycle: 'monthly', expires_at: '2026-12-21T00:00:00Z' }, NOW), { text: '剩 3天', tone: 'bad' })
  assert.deepEqual(expiryBrief({ renewal_cycle: 'monthly', expires_at: '2027-01-07T00:00:00Z' }, NOW), { text: '剩 20天', tone: 'warn' })
  assert.deepEqual(expiryBrief({ renewal_cycle: 'yearly', expires_at: '2027-06-18T00:00:00Z' }, NOW), { text: '剩 182天', tone: undefined })
  assert.equal(expiryBrief({ renewal_cycle: 'monthly', expires_at: '2026-12-15T00:00:00Z' }, NOW).tone, 'bad')
})

test('读数：流量占比封顶 100%，负载按逻辑 CPU 数换算，在线时长分长短两种写法', () => {
  assert.equal(quotaPct({ traffic_used: 150, traffic_limit: 100 }), 100)
  assert.equal(quotaPct({ traffic_used: 150 }), undefined)
  assert.deepEqual(loadInfo({ loadavg: '2.00 1.00 0.50', cpu_cores: 2, cpu_threads: 4 }), { values: [2, 1, 0.5], pct: 50 })
  assert.equal(loadInfo({ loadavg: '' }), undefined)
  assert.deepEqual([90000, 7200, 600, 20, undefined].map(uptimeShort), ['1天', '2小时', '10分', '1分', '—'])
  assert.deepEqual([90000, 7260, 600].map(uptimeLong), ['1 天 1 小时', '2 小时 1 分', '10 分'])
})

test('历史曲线：各指标按时间戳对齐，缺样留空不补零，内存换成占比', () => {
  const history = alignSystemSeries({
    cpu_pct: [{ t: 100, value: 10 }, { t: 160, value: 30 }],
    mem_used: [{ t: 100, value: 1 }, { t: 220, value: 3 }],
    mem_total: [{ t: 100, value: 4 }, { t: 220, value: 4 }],
    download_speed: [{ t: 160, value: -1 }, { t: 0, value: 5 }],
  })
  assert.deepEqual(history.times, [100000, 160000, 220000])
  assert.deepEqual(history.cpu, [10, 30, null])
  assert.deepEqual(history.mem, [25, null, 75])
  assert.deepEqual(history.down, [null, null, null])
  assert.deepEqual(history.up, [null, null, null])
})

test('延迟历史：各格时间对齐到整格，统计只算有效样本', () => {
  assert.deepEqual(bucketTimes(3, 1005, 60), [840000, 900000, 960000])
  assert.deepEqual(bucketTimes(3, 1005, 0), [])
  const stats = latencyStats([{ ms: 10, loss: 0 }, { ms: null, loss: 100 }, { ms: 30, loss: 2 }, { ms: 20, loss: 0 }])
  assert.deepEqual([stats.avg, stats.p95, stats.jitter, stats.samples], [20, 30, 15, 3])
  assert.equal(stats.loss, 25.5)
  assert.deepEqual(latencyStats([{ ms: null, loss: 100 }]), { samples: 0, loss: 100 })
})

test('画布限速：各种刷新率的屏幕上都落在 33ms 左右的那次刷新，定时器提前醒、到点太早就再等一次刷新', () => {
  // 每种刷新率下，离上一帧够远的第一次刷新都在 33～35ms（每秒约 30 帧）
  for (const hz of [60, 90, 120, 144]) {
    const period = 1000 / hz
    let at = period
    while (!pacedDue(0, at + 0.01)) at += period
    assert.ok(at > 33 && at < 35, `${hz}Hz 落在 ${at.toFixed(1)}ms`)
  }
  assert.equal(pacedDue(1000, 1016.7), false)
  assert.equal(pacedDue(1000, 1033.3), true)
  // 定时器比最小间隔早醒，留出迟到的余量；过了点就立刻去要
  assert.equal(pacedWait(1000, 1001), PACE_MIN_GAP_MS - 9 - 1)
  assert.ok(pacedWait(1000, 1001) > 1000 / 60 - 1, '不早于上一次 60Hz 刷新，否则每次都多出一个空帧')
  assert.equal(pacedWait(1000, 1400), 0)
})
