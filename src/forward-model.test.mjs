import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availabilityCells, availabilityPct, chainLiveSpeed, formatAvailability, formatJitter, chainStatus, chainTraffic, chainTrafficDay, completeTrend, flowDuration, flowLevel, formatGb, groupTrafficByRole, hopMatrices, FORWARD_TRAFFIC_NOTE, FORWARD_TRAFFIC_SETTLE_MINUTES, forwardSummary, groupHealth, hasUnprobedHop, hopTone, latencyTone, mayHaveRouteSelection, routeFork, serverUnprobed, sortChains, trendCells, trustedTrendRange } from './forward-model.ts'

test('选路段：按 route_hop 分叉，带策略说明与各路状态；有 routes 时不再提示可能是选路', () => {
  const chain = {
    name: 'akari', end_to_end_ms: 15, loss_pct: 0, bucket_sec: 300, trend: [],
    groups: [
      { name: '入口', role: 'entry', to_next_ms: 6, servers: [{ name: 'a', to_next_ms: 5, healthy: true, route: '路1' }] },
      { name: '出口', role: 'exit', to_next_ms: 0, servers: [{ name: 'x', to_next_ms: 0, healthy: false }] },
    ],
    route_hop: 0, route_policy: 'lowest_latency', failover_ms: 150,
    routes: [
      { name: '路1', via: [], latency_ms: 16, loss_pct: 0, selected: true, selected_by: ['a'] },
      { name: '路2', via: ['组3'], latency_ms: 200, loss_pct: 0, selected: false },
      { name: '路3', via: ['组4'], latency_ms: 16, loss_pct: 80, selected: false },
    ],
  }
  const fork = routeFork(chain)
  assert.equal(fork.hop, 0)
  assert.equal(fork.policy, '最低延迟优先 · 故障转移 150 ms')
  assert.deepEqual(fork.routes.map(r => r.tone), ['good', 'hi', 'down'])
  assert.equal(mayHaveRouteSelection(chain), false)
  assert.equal(routeFork({ ...chain, route_hop: 1 }), null, '分叉不能在最后一组之后')
  assert.equal(routeFork({ ...chain, routes: [] }), null)
})

test('状态条每段按链路口径着色，无数据为 idle', () => {
  const c = { name: 't', end_to_end_ms: 20, loss_pct: 0, bucket_sec: 300, groups: [], trend: [
    { ts: 1, e2e_ms: 20, loss: 0 }, { ts: 2, e2e_ms: 200, loss: 0 }, { ts: 3, e2e_ms: 20, loss: 25 },
    { ts: 4, e2e_ms: 20, loss: 60 }, { ts: 5, e2e_ms: 0, loss: 0 },
  ] }
  // 固定一个各格都已凑齐的时刻（最新一格过了两分钟、最旧一格还在时间窗里）
  const now = 300_000
  assert.deepEqual(trendCells(c, now).map(cell => cell.tone), ['ok', 'warn', 'warn', 'down', 'idle'])
  assert.match(trendCells(c, now)[2].label, /20 ms · 丢包 25\.0%$/)
})

test('趋势两端凑不齐各跳的格先不画：最新一格等两分钟，最旧一格快移出时间窗时去掉', () => {
  // 2026-11-30 实测的三跳链：凑齐时每格 304 ms，凑不齐的那一格只有第一跳 112 ms
  const T0 = 1796017800 // 05:50 那一格的起点
  const buckets = (count, firstMs = 304, lastMs = 304) => Array.from({ length: count }, (_, i) => ({ ts: T0 + i * 300, e2e_ms: i === 0 ? firstMs : i === count - 1 ? lastMs : 304, loss: 0 }))
  const at = (bucketIndex, seconds) => (T0 + bucketIndex * 300 + seconds) * 1000
  // 整点刚过 12 秒：最新一格还没出现，最旧一格几乎完整，12 格全画
  const settled = { name: 't', end_to_end_ms: 304, loss_pct: 0, bucket_sec: 300, groups: [], trend: buckets(12) }
  assert.deepEqual(trustedTrendRange(settled, at(12, 12)), [0, 12])
  assert.equal(completeTrend(settled, at(12, 12)), settled.trend, '没有要去掉的格时原样返回')
  // 过了 39 秒：最新一格只凑到第一跳，先不画；最旧一格还剩 4 分多钟，留着
  const fresh = { ...settled, trend: buckets(13, 304, 112) }
  assert.deepEqual(trustedTrendRange(fresh, at(12, 39)), [0, 12])
  assert.ok(completeTrend(fresh, at(12, 39)).every(point => point.e2e_ms === 304))
  // 过了两分钟：最新一格凑齐，13 格全画
  assert.deepEqual(trustedTrendRange({ ...settled, trend: buckets(13) }, at(12, 125)), [0, 13])
  // 过了 3 分半：最旧一格只剩 90 秒在时间窗里，去掉
  const cut = { ...settled, trend: buckets(13, 112) }
  assert.deepEqual(trustedTrendRange(cut, at(12, 210)), [1, 13])
  assert.ok(completeTrend(cut, at(12, 210)).every(point => point.e2e_ms === 304))
  assert.equal(trendCells(cut, at(12, 210)).length, 12)
  assert.equal(trendCells(cut, at(12, 210))[0].ts, T0 + 300)
  // 建成不到一小时的链：最旧一格不在时间窗边上，留着；最新一格照样等两分钟
  assert.deepEqual(trustedTrendRange({ bucket_sec: 300, trend: buckets(3) }, at(2, 200)), [0, 3])
  assert.deepEqual(trustedTrendRange({ bucket_sec: 300, trend: buckets(3) }, at(2, 30)), [0, 2])
  // 设备时钟比最新一格还早：不信它，最新一格照画
  assert.deepEqual(trustedTrendRange({ bucket_sec: 300, trend: buckets(3) }, at(2, -40)), [0, 3])
  // 只有一格或没有趋势：不动；bucket_sec 缺失按 5 分钟算
  assert.deepEqual(trustedTrendRange({ bucket_sec: 300, trend: buckets(1) }, at(0, 10)), [0, 1])
  assert.deepEqual(trustedTrendRange({ bucket_sec: 300 }, at(0, 10)), [0, 0])
  assert.deepEqual(completeTrend({ bucket_sec: 300 }, at(0, 10)), [])
  assert.deepEqual(trustedTrendRange({ trend: buckets(13) }, at(12, 210)), [1, 13])
  // 两端都不可信时返回空段，不会出现 start > end
  const gap = { bucket_sec: 300, trend: [{ ts: T0, e2e_ms: 112, loss: 0 }, { ts: T0 + 3900, e2e_ms: 112, loss: 0 }] }
  assert.deepEqual(trustedTrendRange(gap, at(13, 30)), [1, 1])
  assert.deepEqual(completeTrend(gap, at(13, 30)), [])
})

test('连续两个以上中转组提示可能是选路段；单个中转不提示', () => {
  const groups = roles => ({ name: 'r', groups: roles.map((role, i) => ({ name: `g${i}`, role, to_next_ms: 5, servers: [] })) })
  assert.equal(mayHaveRouteSelection(groups(['entry', 'mid', 'mid', 'exit'])), true)
  assert.equal(mayHaveRouteSelection(groups(['entry', 'mid', 'exit'])), false)
  assert.equal(mayHaveRouteSelection(groups(['entry', 'exit'])), false)
})

test('流动档位按实时 bit/s 划分（主控为 byte/s），流动速度按延迟换算', () => {
  assert.deepEqual([0, 5_000, 20_000, 1_000_000, 5_000_000].map(flowLevel), [0, 0, 1, 2, 3])
  assert.deepEqual([1, 14, 120, 500, 0, undefined].map(flowDuration), [1, 1, 2.4, 3.2, 2.4, 2.4])
  // 同一档内延迟小幅波动不改变动画时长，避免光点跳动
  assert.equal(flowDuration(15), flowDuration(16))
  assert.equal(flowDuration(31), flowDuration(79))
})

const server = (name, healthy, to_next_ms = 5) => ({ name, healthy, to_next_ms })
const chain = (name, { e2e = 20, loss = 0, entry = [true, true], mid, exitHealthy = false, trend = [{ ts: 1, e2e_ms: 20, loss: 0 }], traffic = null } = {}) => ({
  name, end_to_end_ms: e2e, loss_pct: loss, bucket_sec: 300, trend, traffic,
  groups: [
    { name: '入口', role: 'entry', to_next_ms: e2e, servers: entry.map((h, i) => server(`e${i}`, h)) },
    ...(mid ? [{ name: '中转', role: 'mid', to_next_ms: 10, servers: mid.map((h, i) => server(`m${i}`, h)) }] : []),
    { name: '出口', role: 'exit', to_next_ms: 0, servers: [server('x', exitHealthy, 0)] },
  ],
})

test('出口组 healthy 恒为 false 不算异常；延迟阈值与上游 Premium 一致', () => {
  assert.equal(chainStatus(chain('a')).status, 'ok')
  assert.deepEqual(['idle', 'good', 'ok', 'hi'], [0, 79, 159, 160].map(latencyTone))
  assert.equal(latencyTone(undefined), 'idle')
})

test('部分探测异常、延迟偏高、丢包偏高为偏慢，并给出原因', () => {
  assert.deepEqual(chainStatus(chain('a', { entry: [true, true, false, true] })), { status: 'warn', reasons: ['入口组 1/4 台探测异常'] })
  assert.deepEqual(chainStatus(chain('b', { e2e: 200 })).reasons, ['端到端 200 ms'])
  assert.deepEqual(chainStatus(chain('c', { loss: 6 })).reasons, ['丢包 6.0%'])
})

test('无有效延迟、某组全部不可用或丢包过半为异常', () => {
  assert.equal(chainStatus(chain('a', { e2e: 0, trend: [], entry: [false], mid: [false] })).status, 'down')
  assert.deepEqual(chainStatus(chain('b', { mid: [false, false] })).reasons, ['中转组无可用服务器'])
  assert.equal(chainStatus(chain('c', { loss: 60 })).status, 'down')
  // 端到端暂时为 0 但近期趋势有数据：不算无数据
  assert.equal(chainStatus(chain('d', { e2e: 0 })).status, 'ok')
})

test('没接入探针的中转机算未探测，不拿它报「无可用服务器」；探针列表里有的机器照旧算不可达', () => {
  // 2026-11-30 用户反馈：入口 27 ms、丢包 0、可用率 100%，中转两台没装 agent，主控下发 healthy=false、延迟 0、没有 ups
  const relay = (name, extra = {}) => ({ name, healthy: false, to_next_ms: 0, loss_pct: 0, ...extra })
  const base = chain('a', { e2e: 27, entry: [true], mid: [false, false] })
  const feedback = { ...base, groups: base.groups.map(group => group.role === 'mid' ? { ...group, to_next_ms: 0, servers: [relay('r0'), relay('r1')] } : group) }
  const probed = new Set(['e0', 'x'])
  // 不传探针列表：和从前一样按 healthy 判断
  assert.deepEqual(chainStatus(feedback).reasons, ['中转组无可用服务器'])
  assert.equal(hopTone(feedback.groups[1]), 'down')
  assert.equal(hasUnprobedHop(feedback), false)
  // 传了：整组未探测，不报异常，连线为无数据
  assert.deepEqual(groupHealth(feedback.groups[1], probed), { healthy: 0, total: 2, walled: 0, abnormal: 0, unprobed: 2 })
  assert.deepEqual(chainStatus(feedback, probed), { status: 'ok', reasons: [] })
  assert.equal(hopTone(feedback.groups[1], probed), 'idle')
  assert.equal(hasUnprobedHop(feedback, probed), true)
  assert.deepEqual(forwardSummary([feedback], probed), { total: 1, ok: 1, warn: 0, down: 0 })
  assert.equal(sortChains([feedback], probed)[0].status, 'ok')
  // 探针列表里有这台（agent 掉线、这条链还没数据）：照旧不可达
  assert.deepEqual(chainStatus(feedback, new Set(['e0', 'r0', 'r1'])).reasons, ['中转组无可用服务器'])
  // 一台在列表里一台不在：只算在列表里的那台
  assert.deepEqual(groupHealth(feedback.groups[1], new Set(['r0'])), { healthy: 0, total: 2, walled: 0, abnormal: 1, unprobed: 1 })
  assert.deepEqual(chainStatus(feedback, new Set(['r0'])).reasons, ['中转组无可用服务器'])
  assert.equal(hopTone(feedback.groups[1], new Set(['r0'])), 'down')
  // 有探测结果的不算未探测：有延迟、有丢包、逐对结果里有通或不通
  assert.equal(serverUnprobed(relay('r0'), probed), true)
  assert.equal(serverUnprobed(relay('r0', { ups: [{ name: 'x', ms: null, healthy: null }] }), probed), true)
  assert.equal(serverUnprobed(relay('r0', { loss_pct: 100 }), probed), false)
  assert.equal(serverUnprobed(relay('r0', { to_next_ms: 30 }), probed), false)
  assert.equal(serverUnprobed(relay('r0', { ups: [{ name: 'x', ms: null, healthy: false }] }), probed), false)
  assert.equal(serverUnprobed(relay('r0', { walled: true }), probed), false)
  assert.equal(serverUnprobed({ ...relay('r0'), healthy: true }, probed), false)
  // 同组一台正常一台未探测：不算探测异常
  const half = { ...feedback, groups: feedback.groups.map(group => group.role === 'mid' ? { ...group, servers: [server('m0', true), relay('r1')] } : group) }
  assert.deepEqual(chainStatus(half, probed), { status: 'ok', reasons: [] })
  assert.equal(hasUnprobedHop(half, probed), false)
  // 整条链都没数据时仍然是异常
  assert.deepEqual(chainStatus({ ...feedback, end_to_end_ms: 0, trend: [] }, probed).reasons, ['暂无有效延迟数据'])
})

test('被墙的入口不算可用：部分被墙为偏慢并单独写明，全部被墙为异常；被墙与探测异常分开计数', () => {
  const walled = (base, list) => ({ ...base, groups: base.groups.map(group => group.role !== 'entry' ? group : { ...group, servers: group.servers.map((s, i) => list.includes(i) ? { ...s, walled: true } : s) }) })
  // 被墙的入口到下一跳仍然探测正常（healthy: true），照样不算可用
  const partial = walled(chain('a', { entry: [true, true, true] }), [1])
  assert.deepEqual(groupHealth(partial.groups[0]), { healthy: 2, total: 3, walled: 1, abnormal: 0, unprobed: 0 })
  assert.deepEqual(chainStatus(partial), { status: 'warn', reasons: ['入口组 1/3 台被墙'] })
  const mixed = walled(chain('b', { entry: [true, false, false] }), [2])
  assert.deepEqual(chainStatus(mixed).reasons, ['入口组 1/3 台被墙', '入口组 1/3 台探测异常'])
  const all = walled(chain('c', { entry: [true, true] }), [0, 1])
  assert.deepEqual(chainStatus(all), { status: 'down', reasons: ['入口组全部被墙'] })
  assert.equal(hopTone(all.groups[0]), 'down')
  // 没有 walled 字段（旧主控）或为 false 时与从前一致
  assert.deepEqual(groupHealth(chain('d', { entry: [true, false] }).groups[0]), { healthy: 1, total: 2, walled: 0, abnormal: 1, unprobed: 0 })
})

test('异常置顶、偏慢其次，同状态保持原顺序；汇总计数', () => {
  const list = [chain('ok1'), chain('slow', { e2e: 300 }), chain('down', { loss: 90 }), chain('ok2')]
  assert.deepEqual(sortChains(list).map(item => item.chain.name), ['down', 'slow', 'ok1', 'ok2'])
  assert.deepEqual(forwardSummary(list), { total: 4, ok: 2, warn: 1, down: 1 })
})

test('组内全部不可用时连线标为 down', () => {
  assert.equal(hopTone({ role: 'entry', to_next_ms: 10, servers: [server('a', false)] }), 'down')
  assert.equal(hopTone({ role: 'exit', to_next_ms: 0, servers: [server('a', false)] }), 'idle')
})

test('7 天流量按天合计各节点，节点按角色分组列出、不截断', () => {
  const traffic = { days: ['d1', 'd2'], total_gb: 6, servers: [
    { name: 'a', group: 'g', role: 'entry', daily_gb: [1, 2], total_gb: 3 },
    { name: 'b', group: 'g', role: 'exit', daily_gb: [0.5, 2.5], total_gb: 3.5 },
    { name: 'c', group: 'g', role: 'exit', daily_gb: [0, 0], total_gb: 0 },
  ] }
  const result = chainTraffic(chain('t', { traffic }))
  assert.deepEqual(result.daily, [{ date: 'd1', gb: 1.5 }, { date: 'd2', gb: 4.5 }])
  assert.deepEqual(result.groups.map(g => [g.label, g.servers.map(s => s.name)]), [['入口', ['a']], ['出口', ['b']]])
  assert.equal(chainTraffic(chain('none')), null)
  assert.deepEqual([0, 0.5, 12.34, 512, 2048].map(formatGb), ['0 GB', '512 MB', '12.3 GB', '512 GB', '2.00 TB'])
})

test('某一天的流量明细：当天合计、按角色分组组内按用量排序、不列 0 流量节点', () => {
  const traffic = { days: ['10-03', '10-04'], total_gb: 9, servers: [
    { name: 'in-a', group: '入口组', role: 'entry', daily_gb: [1, 0.5], total_gb: 1.5 },
    { name: 'out-b', group: '出口组', role: 'exit', daily_gb: [3, 4.5], total_gb: 7.5 },
    { name: 'idle', group: '入口组', role: 'entry', daily_gb: [0, 0], total_gb: 0 },
  ] }
  const day = chainTrafficDay(chain('t', { traffic }), 1)
  assert.equal(day.date, '10-04')
  assert.equal(day.total, 5)
  assert.deepEqual(day.groups.map(g => [g.label, g.gb, g.servers.map(s => `${s.name} ${s.gb}`)]), [['入口', 0.5, ['in-a 0.5']], ['出口', 4.5, ['out-b 4.5']]])
  assert.equal(chainTrafficDay(chain('t', { traffic }), 2), null)
  assert.equal(chainTrafficDay(chain('none'), 0), null)
})

test('流量分组顺序固定为 入口 → 中转 → 出口，组内从大到小，小流量的中转也列出，未知角色排最后', () => {
  const servers = [
    { name: 'out-small', role: 'exit', gb: 1 }, { name: 'in-big', role: 'entry', gb: 9 },
    { name: 'mid', role: 'mid', gb: 0.2 }, { name: 'out-big', role: 'exit', gb: 5 },
    { name: 'in-small', role: 'entry', gb: 2 }, { name: 'weird', role: 'relay', gb: 3 },
  ]
  assert.deepEqual(groupTrafficByRole(servers).map(g => [g.label, g.gb, g.servers.map(s => s.name)]), [
    ['入口', 11, ['in-big', 'in-small']], ['中转', 0.2, ['mid']], ['出口', 6, ['out-big', 'out-small']], ['其他', 3, ['weird']],
  ])
  // 没有中转就只有入口、出口两组
  assert.deepEqual(groupTrafficByRole(servers.filter(s => s.role === 'entry' || s.role === 'exit')).map(g => g.label), ['入口', '出口'])
})

test('转发链流量的更新提示使用主控 15 分钟结算周期', () => {
  assert.equal(FORWARD_TRAFFIC_SETTLE_MINUTES, 15)
  assert.equal(FORWARD_TRAFFIC_NOTE, '主控每 15 分钟更新一次')
})

test('24 小时状态条：o 正常、d 降级、b 中断、n 无数据，不认识的字符按无数据；最后一格是当前', () => {
  const now = Date.UTC(2026, 9, 8, 12, 0)
  const cells = availabilityCells({ cells: 'nodbx' }, now)
  assert.deepEqual(cells.map((cell) => cell.tone), ['idle', 'ok', 'warn', 'down', 'idle'])
  assert.match(cells[2].label, /降级$/)
  assert.match(cells[3].label, /中断$/)
  assert.match(cells[0].label, /无数据$/)
  // 4 格铺满 24 小时，每格 6 小时
  assert.equal(availabilityCells({ cells: 'o'.repeat(72) }, now).length, 72)
})

test('主控未下发新字段时，状态条、可用率、网速、抖动都返回空', () => {
  const chain = { name: 'x', end_to_end_ms: 1, loss_pct: 0, groups: [], bucket_sec: 300, trend: [] }
  assert.equal(availabilityCells(chain), null)
  assert.equal(availabilityCells({ ...chain, cells: '' }), null)
  assert.equal(availabilityPct(chain), null)
  assert.equal(availabilityPct({ ...chain, availability_24h: null }), null)
  assert.equal(chainLiveSpeed(chain), null)
  assert.equal(formatJitter(undefined), null)
  assert.equal(formatJitter(null), null)
})

test('可用率按 0–1 换算成百分比，接近满格不四舍五入成 100%', () => {
  assert.equal(availabilityPct({ availability_24h: 1 }), 100)
  assert.equal(availabilityPct({ availability_24h: 0.5 }), 50)
  assert.equal(formatAvailability(100), '100%')
  assert.equal(formatAvailability(99.996), '99.99%')
  assert.equal(formatAvailability(99.5), '99.50%')
  assert.equal(formatAvailability(87.66), '87.6%')
})

test('抖动 10 ms 以下保留一位小数', () => {
  assert.equal(formatJitter(0), '0.0 ms')
  assert.equal(formatJitter(2.5), '2.5 ms')
  assert.equal(formatJitter(12.4), '12 ms')
})

test('链级实时网速：负数和缺失按 0 处理并给出合计', () => {
  assert.deepEqual(chainLiveSpeed({ speed_up: 632, speed_down: 3397 }), { up: 632, down: 3397, total: 4029 })
  assert.deepEqual(chainLiveSpeed({ speed_up: 100 }), { up: 100, down: 0, total: 100 })
  assert.deepEqual(chainLiveSpeed({ speed_up: -5, speed_down: 0 }), { up: 0, down: 0, total: 0 })
})

test('逐台延迟矩阵：下一组两台以上才出表，缺的格子留空，不可达与高丢包标红', () => {
  const chain = {
    name: 'm', end_to_end_ms: 10, loss_pct: 0, bucket_sec: 300, trend: [],
    groups: [
      { name: '入口', role: 'entry', to_next_ms: 5, servers: [
        { name: 'a', to_next_ms: 5, healthy: true, ups: [{ name: 'x', ms: 5, loss_pct: 0, healthy: true }, { name: 'y', ms: 200, loss_pct: 60, healthy: true }] },
        { name: 'b', to_next_ms: 9, healthy: true, ups: [{ name: 'y', ms: 0, healthy: false }] },
      ] },
      { name: '中转', role: 'mid', to_next_ms: 3, servers: [
        { name: 'x', to_next_ms: 3, healthy: true, ups: [{ name: 'z', ms: 3, healthy: true }] },
        { name: 'y', to_next_ms: 3, healthy: true },
      ] },
      { name: '出口', role: 'exit', to_next_ms: 0, servers: [{ name: 'z', to_next_ms: 0, healthy: true }] },
    ],
  }
  const matrices = hopMatrices(chain)
  assert.equal(matrices.length, 1, '下一组只有一台的那一跳不出表')
  assert.deepEqual([matrices[0].from, matrices[0].to, matrices[0].targets], ['入口', '中转', ['x', 'y']])
  assert.deepEqual(matrices[0].rows[0].cells, [{ ms: 5, loss: 0, tone: 'good' }, { ms: 200, loss: 60, tone: 'down' }])
  assert.deepEqual(matrices[0].rows[1].cells, [null, { ms: 0, loss: 0, tone: 'down' }])
  assert.deepEqual(hopMatrices({ ...chain, groups: chain.groups.map(g => ({ ...g, servers: g.servers.map(({ ups, ...s }) => s) })) }), [], '主控没开矩阵开关')
})
