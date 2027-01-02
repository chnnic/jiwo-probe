import test from 'node:test'
import assert from 'node:assert/strict'
import { chainHops, chainTrendRow, latencyPct, lossPct } from './forward-cards.ts'

const server = (name, ms, healthy = true, extra = {}) => ({ name, to_next_ms: ms, healthy, ...extra })

test('转发链走势整理成和服务器卡片一样的格子：无数据留空，只有丢包的按超时', () => {
  const now = 1_800_000_000_000
  const base = now / 1000 - 3000
  const chain = { bucket_sec: 300, trend: [
    { ts: base, e2e_ms: 40, loss: 0 },
    { ts: base + 300, e2e_ms: 0, loss: 0 },
    { ts: base + 600, e2e_ms: 0, loss: 100 },
    { ts: base + 900, e2e_ms: 52, loss: 2.5 },
  ] }
  const { row, times, minutes, bucketSec } = chainTrendRow(chain, now)
  assert.deepEqual(row, [{ ms: 40, loss: 0 }, undefined, { ms: -1, loss: 100 }, { ms: 52, loss: 2.5 }])
  assert.deepEqual(times, [base + 300, base + 600, base + 900, base + 1200].map(s => s * 1000))
  assert.equal(minutes, 20)
  assert.equal(bucketSec, 300)
})

test('转发链走势不画两端凑不齐各跳的格', () => {
  const now = 1_800_000_000_000
  const latest = now / 1000 - 30
  const chain = { bucket_sec: 300, trend: [
    { ts: latest - 600, e2e_ms: 300, loss: 0 },
    { ts: latest - 300, e2e_ms: 304, loss: 0 },
    { ts: latest, e2e_ms: 112, loss: 0 },
  ] }
  assert.deepEqual(chainTrendRow(chain, now).row.map(b => b?.ms), [300, 304])
})

test('转发路径每组一行：可用台数、到下一组的延迟，出口组不写', () => {
  const chain = { name: 'a', end_to_end_ms: 50, loss_pct: 0, bucket_sec: 300, trend: [], groups: [
    { name: '入口组', role: 'entry', to_next_ms: 12, servers: [server('e1', 12), server('e2', 0, false, { loss_pct: 100 }), server('e3', 9, true, { walled: true })] },
    { name: '中转组', role: 'mid', to_next_ms: 188, servers: [server('m1', 188)] },
    { name: '出口组', role: 'exit', to_next_ms: 0, servers: [server('x1', 0, false)] },
  ] }
  assert.deepEqual(chainHops(chain), [
    { role: 'entry', name: '入口组', health: '1/3 可用 · 1 被墙', tone: 'good', value: '12 ms' },
    { role: 'mid', name: '中转组', health: '1/1 可用', tone: 'hi', value: '188 ms' },
    { role: 'exit', name: '出口组', health: '', tone: 'end', value: '' },
  ])
})

test('转发路径里整组不可用写中断，没接入探针的一组写未探测', () => {
  const groups = (servers) => [
    { name: '入口组', role: 'entry', to_next_ms: 0, servers },
    { name: '出口组', role: 'exit', to_next_ms: 0, servers: [server('x1', 0, false)] },
  ]
  const chain = (servers) => ({ name: 'a', end_to_end_ms: 0, loss_pct: 0, bucket_sec: 300, trend: [], groups: groups(servers) })
  const down = chainHops(chain([server('e1', 0, false, { loss_pct: 100 })]), new Set(['e1']))[0]
  assert.deepEqual([down.health, down.tone, down.value], ['0/1 可用', 'down', '中断'])
  const unprobed = chainHops(chain([server('外部中转', 0, false)]), new Set(['e1']))[0]
  assert.deepEqual([unprobed.health, unprobed.tone, unprobed.value], ['未探测', 'idle', '未探测'])
})

test('选路段分叉的一组把延迟写在各条路上', () => {
  const chain = { name: 'a', end_to_end_ms: 130, loss_pct: 0, bucket_sec: 300, trend: [], route_hop: 0, route_policy: 'lowest_latency',
    routes: [
      { name: '路1', via: [], latency_ms: 138, loss_pct: 0, selected: true },
      { name: '路2', via: ['组 3', '组 5'], latency_ms: 171, loss_pct: 60, selected: false },
    ],
    groups: [
      { name: '入口', role: 'entry', to_next_ms: 6, servers: [server('e1', 6)] },
      { name: '出口', role: 'exit', to_next_ms: 0, servers: [server('x1', 0, false)] },
    ] }
  const [entry] = chainHops(chain)
  assert.equal(entry.value, '')
  assert.equal(entry.policy, '最低延迟优先')
  assert.deepEqual(entry.routes, [
    { name: '路1', via: '直连', selected: true, tone: 'ok', value: '138 ms' },
    { name: '路2', via: '组 3 → 组 5', selected: false, tone: 'down', value: '171 ms' },
  ])
})

test('卡片进度条：延迟 160 ms 和丢包 5% 都在一半，超出封顶，没有数据不画', () => {
  assert.equal(latencyPct(160), 50)
  assert.equal(latencyPct(900), 100)
  assert.equal(latencyPct(0), undefined)
  assert.equal(lossPct(5), 50)
  assert.equal(lossPct(80), 100)
  assert.equal(lossPct(undefined), undefined)
})
