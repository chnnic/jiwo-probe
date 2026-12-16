import assert from 'node:assert/strict'
import test from 'node:test'
import { latencySummary, monthlyCost, quotaSummary } from './pixel-overview.ts'
import { connHistoryFromSeries, probeRangeBucketCount, resourceHistoryFromSeries } from './pixel-series.ts'
import { groupUnlocks, unlockServiceMeta, unlockStatusText, UNLOCK_CATEGORIES } from './pixel-unlocks.ts'

const ping = (current_ms, loss_pct = 0, label = 'target') => ({ current_ms, loss_pct, label, buckets: [] })

test('网络质量：每台取各目标的平均再分档，全部超时算差，离线和没探测的不计', () => {
  const summary = latencySummary([
    { online: true, ping: [ping(40), ping(60)] },
    { online: true, ping: [ping(150, 2)] },
    { online: true, ping: [ping(-1, 100)] },
    { online: false, ping: [ping(10)] },
    { online: true },
  ])
  assert.deepEqual(summary, { avgMs: 100, avgLoss: 34, good: 1, fair: 1, poor: 1 })
  assert.equal(latencySummary([{ online: true }, { online: false, ping: [ping(10)] }]), undefined)
})

test('月均成本：按周期折算，永久、没填价格、价格不大于 0 的不计，一台都没有返回 undefined', () => {
  assert.equal(monthlyCost([
    { renewal_price_cny: 120, renewal_cycle: 'year' },
    { renewal_price_cny: 30, renewal_cycle: 'month' },
    { renewal_price_cny: 600, renewal_cycle: 'five_year' },
    { renewal_price_cny: 999, renewal_cycle: 'permanent' },
    { renewal_price_cny: 0, renewal_cycle: 'month' },
    { renewal_cycle: 'month' },
  ]), 50)
  assert.equal(monthlyCost([{ renewal_price_cny: 0, renewal_cycle: 'month' }, {}]), undefined)
})

test('月均成本：外币没有换算价的不当人民币相加', () => {
  assert.equal(monthlyCost([{ renewal_price: 10, renewal_currency: 'USD', renewal_cycle: 'month' }]), undefined)
  assert.equal(monthlyCost([{ renewal_price: 10, renewal_currency: 'USD', renewal_price_cny: 72, renewal_cycle: 'month' }]), 72)
})

test('额度汇总：只算设了限额的服务器，用量由调用方按计费口径给，达到 80% 的计入预警', () => {
  const servers = [
    { traffic_limit: 100, used: 90 },
    { traffic_limit: 300, used: 30 },
    { traffic_limit: 0, used: 500 },
    { used: 500 },
  ]
  assert.deepEqual(quotaSummary(servers, (server) => server.used), { used: 120, limit: 400, pct: 30, servers: 2, warn: 1 })
  assert.equal(quotaSummary([{ used: 1 }], (server) => server.used), undefined)
})

test('历史曲线：没有样本的桶记 null、不补 0；内存和硬盘按同一个桶的已用和总量换算', () => {
  const conn = connHistoryFromSeries([{ t: 600, value: 12.4 }], [{ t: 300, value: 3 }], 650, 300, 3)
  assert.deepEqual(conn, { tcp: [null, null, 12], udp: [null, 3, null], times: [0, 300, 600] })
  const resource = resourceHistoryFromSeries({
    cpu_pct: [{ t: 300, value: 41.26 }, { t: 600, value: 180 }],
    mem_used: [{ t: 300, value: 1 }, { t: 600, value: 3 }],
    mem_total: [{ t: 300, value: 4 }],
    disk_used: [{ t: 600, value: 5 }],
    disk_total: [{ t: 600, value: 0 }],
  }, 650, 300, 3)
  assert.deepEqual(resource, { times: [0, 300, 600], cpu: [null, 41.3, 100], mem: [null, 25, null], disk: [null, null, null] })
  assert.deepEqual([probeRangeBucketCount('1h'), probeRangeBucketCount('24h'), probeRangeBucketCount('3d'), probeRangeBucketCount('7d')], [12, 48, 72, 84])
})

test('解锁：分类和服务目录用本站公共的那一份（含交易所），信息型检测成功时直接写结果', () => {
  assert.deepEqual(UNLOCK_CATEGORIES.map((category) => category.key), ['streaming', 'ai', 'exchange', 'other'])
  const groups = groupUnlocks([
    { service: 'netflix', status: 'yes', region: 'US' },
    { service: 'openai', status: 'no' },
    { service: 'binance', status: 'yes' },
    { service: 'steam', status: 'yes', region: 'USD' },
  ])
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, items.map((item) => item.service)])), {
    streaming: ['netflix'], ai: ['openai'], exchange: ['binance'], other: ['steam'],
  })
  assert.equal(unlockServiceMeta('netflix').label, 'Netflix')
  assert.ok(unlockServiceMeta('netflix').icon?.path)
  assert.equal(unlockServiceMeta('made-up').short, 'MA')
  assert.equal(unlockStatusText({ service: 'netflix', status: 'yes', region: 'US' }, true), '已解锁 · US')
  assert.equal(unlockStatusText({ service: 'netflix', status: 'no' }, false), 'Blocked')
  assert.equal(unlockStatusText({ service: 'steam', status: 'yes', region: 'USD' }, true), 'USD')
})
