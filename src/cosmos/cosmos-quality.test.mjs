import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  filterQualityNodes, fleetTrend, lastIssueSlot, nodeHasIssue, nodeHealth, qualityColumns, qualityNodes, qualityReading, qualityScope, qualitySlots,
  qualitySummary, readingTone, slotLabel, sortQualityNodes,
} from './cosmos-quality.ts'

const flat = (ms, loss = 0, length = 4) => Array.from({ length }, () => ({ ms, loss }))
const line = (key, label, isp, ms, loss = 0, buckets = flat(ms, loss)) => ({ key, label, isp, current_ms: ms, loss_pct: loss, buckets })
const servers = [
  { name: 'hk', online: true, ping: [line('sh-ct-v4', '上海电信', 'telecom', 30), line('sh-cu-v4', '上海联通', 'unicom', 50), line('intl-web-google', 'Google', 'intl', 4), line('sh-ct-v6', '上海电信 IPv6', 'telecom', 90)] },
  { name: 'bare', online: true },
  { name: 'us', online: true, ping: [line('intl-web-google', 'Google', 'intl', 250), line('sh-ct-v4', '上海电信', 'telecom', 180, 4, [{ ms: 180, loss: 0 }, { ms: 420, loss: 0 }, { ms: 180, loss: 4 }, { ms: 180, loss: 4 }])] },
  { name: 'down', online: false, region_name: 'Paris', ping: [line('intl-web-google', 'Google', 'intl', -1, 100, flat(-1, 100))] },
  { name: 'custom', online: true, ping: [line('edge', '自建探测点', undefined, 20)] },
]

test('线路分组：IPv6 目标单独一组，没标运营商的按名称认，认不出的归「其他」', () => {
  assert.equal(qualityScope({ key: 'sh-ct-v6', label: '上海电信 IPv6', isp: 'telecom' }), 'v6')
  assert.equal(qualityScope({ key: 'x', label: '广东联通' }), 'unicom')
  assert.equal(qualityScope({ key: 'intl-web-google', label: 'Google', isp: 'intl' }), 'intl')
  assert.equal(qualityScope({ key: 'edge', label: '自建探测点' }), 'other')
})

test('列：按运营商合并只出现有人在测的组，按探测点展开时同组挨在一起、在测服务器多的组在前', () => {
  assert.deepEqual(qualityColumns(servers, 'isp').map((column) => column.name), ['电信', '联通', '海外', 'IPv6', '其他'])
  assert.deepEqual(qualityColumns(servers, 'target').map((column) => column.id), ['intl-web-google', 'sh-ct-v4', 'sh-cu-v4', 'sh-ct-v6', 'edge'])
  // 各组在测的服务器一样多时按 电信 / 联通 / 移动 / 海外 的顺序
  assert.deepEqual(qualityColumns([servers[0]], 'target').map((column) => column.id), ['sh-ct-v4', 'sh-cu-v4', 'intl-web-google', 'sh-ct-v6'])
})

test('节点：没有延迟目标的服务器不进矩阵，综合只算 IPv4 目标', () => {
  const nodes = qualityNodes(servers, 'isp')
  assert.deepEqual(nodes.map((node) => [node.server.name, node.index]), [['hk', 0], ['us', 2], ['down', 3], ['custom', 4]])
  assert.equal(nodes[0].overall.current_ms, (30 + 50 + 4) / 3)
  assert.equal(nodes[0].series.get('v6').current_ms, 90)
  assert.equal(nodes[0].series.get('mobile'), undefined)
  assert.equal(qualityNodes(servers, 'target')[0].series.get('sh-cu-v4').current_ms, 50)
  assert.equal(qualitySlots(nodes), 4)
})

test('读数：不选时段取当前值，选了取那一格；超时和没样本分开', () => {
  const [, us, down] = qualityNodes(servers, 'target')
  const telecom = us.series.get('sh-ct-v4')
  assert.deepEqual(qualityReading(telecom, null, 4), { ms: 180, loss: 4, timeout: false })
  assert.deepEqual(qualityReading(telecom, 1, 4), { ms: 420, loss: 0, timeout: false })
  assert.deepEqual(qualityReading(down.overall, null, 4), { ms: undefined, loss: 100, timeout: true })
  assert.equal(qualityReading(undefined, null, 4), undefined)
  assert.equal(qualityReading({ ...telecom, buckets: [{ ms: -1, loss: -1 }] }, 3, 4), undefined)
  // 分桶比别的线路少：按最近一格对齐，前面的时段没有读数
  assert.equal(qualityReading({ ...telecom, buckets: flat(10, 0, 2) }, 1, 4), undefined)
  assert.equal(qualityReading({ ...telecom, buckets: flat(10, 0, 2) }, 2, 4).ms, 10)
})

test('读数颜色：超时或丢包 10% 起为差，丢包 3% 起至少偏高，其余按延迟', () => {
  assert.equal(readingTone(undefined), 'muted')
  assert.equal(readingTone({ ms: 30, loss: 0, timeout: false }), 'good')
  assert.equal(readingTone({ ms: 30, loss: 3, timeout: false }), 'warn')
  assert.equal(readingTone({ ms: 250, loss: 0, timeout: false }), 'warn')
  assert.equal(readingTone({ ms: 30, loss: 10, timeout: false }), 'bad')
  assert.equal(readingTone({ ms: 450, loss: 0, timeout: false }), 'bad')
  assert.equal(readingTone({ loss: 100, timeout: true }), 'bad')
})

test('节点走势和异常：按综合线路各时段的档位，任一线路偏高就算有异常', () => {
  const [hk, us] = qualityNodes(servers, 'isp')
  assert.deepEqual(nodeHealth(hk, 4), ['good', 'good', 'good', 'good'])
  assert.deepEqual(nodeHealth(us, 4), ['warn', 'warn', 'warn', 'warn'])
  assert.deepEqual(nodeHealth(hk, 6), ['missing', 'missing', 'good', 'good', 'good', 'good'])
  assert.equal(lastIssueSlot(['good', 'warn', 'good', 'missing']), 1)
  assert.equal(lastIssueSlot(['good', 'good']), -1)
  assert.equal(nodeHasIssue(hk, null, 4), false)
  assert.equal(nodeHasIssue(us, null, 4), true)
})

test('全网走势：只看在线节点，偏高的达到 5%（至少 1 台）才算部分异常', () => {
  const nodes = qualityNodes(servers, 'isp')
  const trend = fleetTrend(nodes, 4)
  // hk 正常、us 偏高、custom 正常；down 离线不算
  assert.deepEqual(trend.map((bucket) => bucket.state), ['warn', 'warn', 'warn', 'warn'])
  assert.equal(trend[0].nodes, 3)
  assert.equal(trend[0].baselineMs, 28)
  assert.equal(trend[3].slowCount, 1)
  assert.deepEqual(fleetTrend(nodes.filter((node) => node.server.name !== 'us'), 4).map((bucket) => bucket.state), ['ok', 'ok', 'ok', 'ok'])
  assert.deepEqual(fleetTrend([], 2).map((bucket) => bucket.state), ['no-data', 'no-data'])
})

test('汇总：线路数是节点 × 探测点，异常线路按当前读数算', () => {
  const nodes = qualityNodes(servers, 'isp')
  assert.deepEqual(qualitySummary(servers, nodes, null, 4), { total: 5, online: 4, monitored: 4, lineCount: 8, issueLineCount: 3 })
})

test('排序和筛选：没读数的排最后、超时排在有读数的后面；能按探测点名称搜', () => {
  const nodes = qualityNodes(servers, 'isp')
  const names = (list) => list.map((node) => node.server.name)
  assert.deepEqual(names(sortQualityNodes(nodes, undefined, null, 4)), ['hk', 'us', 'down', 'custom'])
  assert.deepEqual(names(sortQualityNodes(nodes, { by: 'overall', dir: 'asc' }, null, 4)), ['custom', 'hk', 'us', 'down'])
  assert.deepEqual(names(sortQualityNodes(nodes, { by: 'column', id: 'telecom', dir: 'desc' }, null, 4)), ['us', 'hk', 'down', 'custom'])
  assert.deepEqual(names(filterQualityNodes(nodes, '', true, null, 4)), ['us', 'down'])
  assert.deepEqual(names(filterQualityNodes(nodes, '联通', false, null, 4)), ['hk'])
  assert.deepEqual(names(filterQualityNodes(nodes, 'paris', false, null, 4)), ['down'])
})

test('时段说法：最后一格是最近 5 分钟，往前每格 5 分钟', () => {
  assert.equal(slotLabel(11, 12), '最近 5 分钟')
  assert.equal(slotLabel(10, 12), '5～10 分钟前')
  assert.equal(slotLabel(0, 12), '55～60 分钟前')
})
