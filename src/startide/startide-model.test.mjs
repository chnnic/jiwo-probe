import assert from 'node:assert/strict'
import test from 'node:test'
import { buildBoards, dailyFlow, fleetPing, lossGrade, observePressure, quotaReading } from './startide-model.ts'

const now = new Date(2026, 10, 12, 12).getTime()
const node = extra => ({ online: true, ...extra })
const boards = (...servers) => buildBoards({ servers }, now)
const stats = {
  traffic_source: 'system', traffic_stats_mode: 'both', traffic_used_scope: 'configured_period',
  period_start: '2026-11-01', period_end: '2026-11-25', traffic_limit: 1000, traffic_used: 780,
  daily_traffic: [9, 10, 11, 12].map(i => ({ date: '2026-11-' + String(i).padStart(2, '0'), total: i === 12 ? 700 : 55 })),
}
test('星澜按计费口径估计剩余天数，忽略当天；先耗尽的排在即将重置的前面', () => {
  const rows = boards(node({ ...stats, traffic_used: 960, period_end: '2026-11-13' }), node(stats)).quota
  assert.deepEqual(rows.map(r => [r.index, r.estimate, r.beforeReset]), [[1, 4, true], [0, 1, false]])
  assert.equal(rows[0].remaining, 220)
  assert.equal(rows[0].tone, 'warn')
  assert.equal(rows[1].tone, 'normal')
})
test('星澜不从残缺或口径不同的每日流量推算耗尽日；单次额度可用总计字段', () => {
  for (const patch of [{ traffic_source: 'xray' }, { traffic_stats_mode: 'max' }, { traffic_adjustment: 91 },
    { daily_traffic_estimated: true }, { traffic_used_estimated: true }, { period_end: undefined },
    { daily_traffic: stats.daily_traffic.slice(1) }, { daily_traffic: stats.daily_traffic.slice(0, 3).reverse().map(r => ({ ...r, date: '2026-11-11' })) }]) {
    assert.equal(quotaReading({ ...stats, ...patch }, 0, now).estimate, undefined)
  }
  const row = quotaReading({ traffic_limit: 100, traffic_used_total: 102 }, 0, now)
  assert.equal(row.remaining, 0)
  assert.equal(row.tone, 'bad')
  assert.equal(quotaReading({ traffic_limit: 0, traffic_used: 26 }, 0, now), undefined)
})
test('星澜只对上报的字段排名，离线机器仅保留到期与额度，永久有效不计到期', () => {
  const offline = { online: false, ...stats, upload_speed: 999, tcp_connections: 123, cpu_pct: 99, expires_at: '2026-11-14', ping: [{ current_ms: -1, loss_pct: 100 }] }
  const result = boards(offline, node({ download_speed: 0 }), node({ upload_speed: 9, download_speed: 10,
    mem_used: 95, mem_total: 100, cpu_pct: 80, renewal_cycle: 'permanent', expires_at: '2021-01-01' }))
  assert.deepEqual(result.speed.map(r => [r.index, r.value]), [[2, 19], [1, 0]])
  assert.deepEqual(result.resources, [{ kind: 'resources', index: 2, value: 95, resource: '内存', tone: 'bad' }])
  assert.deepEqual(result.connections, [])
  assert.deepEqual(result.loss, [])
  assert.deepEqual(result.expiry.map(r => r.index), [0])
  assert.equal(result.quota.length, 1)
})
test('星澜连接异动按每台每个协议的近期中位数比较，缺样、微小增幅和稳定的高连接数不告警', () => {
  const samples = { tcp: [1000, 1000, 1000, 1000], udp: [30, null, 40, 300, 40] }
  const rows = boards(
    node({ tcp_connections: 1100, conn_history: samples }),
    node({ tcp_connections: 1200, udp_connections: 165, conn_history: samples }),
    node({ tcp_connections: 8, conn_history: { tcp: [1, 1, 1, 1] } }),
    node({ tcp_connections: 300, conn_history: { tcp: [9, 9, null, 9] } }),
    node({ tcp_connections: 50, conn_history: { tcp: [0, 0, 0, 0] } }),
  ).connections
  const spike = rows.find(r => r.index === 1)
  assert.equal(spike.protocol, 'UDP')
  assert.equal(spike.baseline, 40)
  assert.equal(spike.tone, 'bad')
  assert.equal(rows.find(r => r.index === 4).multiple, undefined)
  assert.equal(rows.find(r => r.index === 4).tone, 'bad')
  assert.deepEqual(rows.filter(r => r.tone === 'normal').map(r => r.index).sort(), [0, 2, 3])
})
test('星澜区分超时、缺样和丢包，短历史对齐到最后一个时间段', () => {
  const ping = [
    { label: 'A', current_ms: 20, loss_pct: 4, buckets: [{ ms: -1, loss: -1 }, { ms: 20, loss: 0 }] },
    { label: 'B', current_ms: -1, loss_pct: 100, buckets: [{ ms: 50, loss: 12 }] },
    { label: 'C', current_ms: -1, loss_pct: -1 },
  ]
  const rows = boards(node({ ping })).loss
  assert.deepEqual(rows.map(r => [r.target.label, r.tone]), [['B', 'bad'], ['A', 'warn']])
  assert.deepEqual(fleetPing([node({ ping })]).history, [{ latency: undefined, loss: undefined }, { latency: 35, loss: 6 }])
})
test('星澜尊重主控的模块开关，零值可以参与排序', () => {
  const servers = [node({ ...stats, expires_at: '2026-11-22', cpu_pct: 0, upload_speed: 1, tcp_connections: 0 })]
  const result = buildBoards({ servers, show_traffic_hotspots: false, show_resource_heatmap: false, show_traffic_quota: false, show_renewal_timeline: false }, now)
  for (const k of ['speed', 'resources', 'quota', 'expiry']) assert.deepEqual(result[k], [])
  assert.equal(result.connections[0].value, 0)
  assert.equal(boards(...servers).resources[0].value, 0)
})

test('星澜已超额优先于即将耗尽，昨天向前数连续 3 天即可估算', () => {
  const gap = { date: '2026-11-04', total: 999 }
  const result = boards(node({ ...stats, daily_traffic: [gap, ...stats.daily_traffic], traffic_used: 890 }),
    node({ ...stats, traffic_used: 1090 }), node({ ...stats, traffic_used: 1000 }), node({ ...stats, traffic_used: 850 }))
  assert.deepEqual(result.quota.map(r => [r.index, r.estimate]), [[1, undefined], [2, undefined], [0, 2], [3, 3]])
})
test('星澜只按实际丢包和超时告警，长途延迟不掩盖异常，排除汇总行和没有丢包样本的线路', () => {
  const ping = [
    { label: '远程', current_ms: 492, loss_pct: 0 },
    { label: '同名', current_ms: 42, loss_pct: 3 },
    { label: '同名', current_ms: 30, loss_pct: 10 },
    { label: '无丢包采样', current_ms: 20, loss_pct: -1 },
    { label: '综合', key: '__avg__', current_ms: 99, loss_pct: 50 },
  ]
  assert.deepEqual(boards(node({ ping })).loss.map(r => [r.line, r.tone]), [[2, 'bad'], [1, 'warn'], [0, 'normal']])
  assert.equal(lossGrade({ ms: 601, loss: 1, timeout: false }), 'good')
  assert.equal(lossGrade(undefined), 'muted')
  assert.equal(lossGrade({ loss: 0, timeout: true }), 'bad')
})
test('星澜小基数不挤掉明显增长的连接，缺样不填零', () => {
  const conn_history = { tcp: [100, 90, 300, 100, 102], udp: [1, 1, 1, 1, null] }
  const [row] = boards(node({ conn_history, tcp_connections: 170, udp_connections: 4 })).connections
  assert.equal(row.protocol, 'TCP')
  assert.equal(row.baseline, 100)
  assert.equal(row.multiple, 1.7)
  assert.equal(row.tone, 'normal')
})
test('星澜同名 IPv6 线路独立排名，汇总优先 IPv4，纯 IPv6 节点也参与', () => {
  const line = (key, ms, loss) => ({ label: '上海电信', key, current_ms: ms, loss_pct: loss, buckets: [{ ms, loss }] })
  const servers = [
    node({ ping: [line('sh', 40, 0), line('sh-v6', 70, 10), line('__avg_v6__', 120, 30)] }),
    node({ ping: [line('hk-v6', 50, 4)] }),
  ]
  assert.deepEqual(boards(...servers).loss.map(r => [r.index, r.target.key, r.tone]), [
    [0, 'sh-v6', 'bad'], [1, 'hk-v6', 'warn'], [0, 'sh', 'normal'],
  ])
  assert.deepEqual(fleetPing(servers), { latency: 45, loss: 2, history: [{ latency: 45, loss: 2 }] })
})
test('星澜到期榜按日期排序，区分已过期、7 天、30 天和更远的到期时间', () => {
  const nodes = [31, 30, 8, 7, 0, -2].map(days => node({ expires_at: new Date(now + days * 86400000).toISOString() }))
  assert.deepEqual(boards(...nodes).expiry.map(r => [r.days, r.tone]), [
    [-2, 'bad'], [0, 'bad'], [7, 'bad'], [8, 'warn'], [30, 'warn'], [31, 'normal'],
  ])
})
test('星澜连接基准只看最后一小时，告警要同时满足相对增幅和绝对增量', () => {
  const sample = (baseline, value) => boards(node({
    tcp_connections: value, conn_history: { tcp: [...Array(12).fill(900), ...Array(12).fill(baseline)] },
  })).connections[0]
  assert.equal(sample(50, 99).tone, 'normal')
  assert.equal(sample(50, 100).tone, 'warn')
  assert.equal(sample(50, 200).tone, 'bad')
  assert.equal(sample(2, 21).tone, 'normal')
  assert.equal(sample(2, 22).tone, 'warn')
  assert.equal(sample(2, 52).tone, 'bad')
  assert.equal(sample(0, 52).history.length, 12)
})
test('星澜逐日汇总真实双向流量，按本地日期对齐，保留零值并跳过推算数据和不完整记录', () => {
  const day = (d, up, down) => ({ date: '2026-11-' + d, uplink: up, downlink: down })
  const flow = dailyFlow([
    node({ daily_traffic: [day(12, 10, 20), day(11, 0, 0), day(10, 1, undefined)] }),
    node({ daily_traffic: [day(12, 1, 3)] }),
    node({ daily_traffic_estimated: true, daily_traffic: [day(11, 90, 90)] }),
  ])
  assert.deepEqual(flow.map(p => [new Date(p.t).getDate(), p.up, p.down]), [[11, 0, 0], [12, 11, 23]])
})

test('星澜高占用计时只累计同一台机器、同一资源的连续实时采样', () => {
  const sample = (previous, at, patch = {}) => {
    const server = node({ name: 'A', cpu_pct: 92, ...patch })
    return observePressure(previous, boards(server).resources, [server], at)
  }
  let pressure = new Map()
  for (let seconds = 0; seconds <= 60; seconds += 5) pressure = sample(pressure, now + seconds * 1000)
  assert.equal(pressure.get(0).last - pressure.get(0).since, 60_000)
  for (const patch of [{ name: 'B' }, { mem_used: 98, mem_total: 100 }]) {
    assert.equal(sample(pressure, now + 65_000, patch).get(0).since, now + 65_000)
  }
  assert.equal(sample(pressure, now + 76_000).get(0).since, now + 76_000)
  assert.equal(sample(pressure, now + 65_000, { online: false }).size, 0)
  assert.equal(sample(pressure, now + 65_000, { cpu_pct: 89 }).size, 0)
  assert.equal(sample(pressure, undefined).size, 0)
})
