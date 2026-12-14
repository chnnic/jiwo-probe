import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyTrafficRows, hasMoreDailyTraffic, isOneTimeTraffic, quotaTrafficUnit, sharedTrafficUnit, trafficBase, trafficPeriodMonths, trafficPeriodText, trafficRangeLabel, trafficResetText } from './traffic-display.ts'
import { bytes, usagePair } from './server-format.ts'

const day = (date) => ({ date, uplink: 1, downlink: 2, total: 3 })
// 30 天每日流量，乱序给出；计费周期从 09-25 开始
const dates = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 8, 10 + i)).toISOString().slice(0, 10))
const server = { daily_traffic: [...dates].reverse().map(day), period_start: '2026-09-25', period_end: '2026-10-25' }

test('全部：返回主控下发的全部每日流量并按日期排序', () => {
  const rows = dailyTrafficRows(server, 'all')
  assert.equal(rows.length, 30)
  assert.equal(rows[0].date, '2026-09-10')
  assert.equal(rows.at(-1).date, '2026-10-09')
})

test('当前周期只取周期内的日子，最近 7 日取最后 7 天', () => {
  assert.equal(dailyTrafficRows(server, 'period')[0].date, '2026-09-25')
  assert.equal(dailyTrafficRows(server, 'period').length, 15)
  assert.deepEqual(dailyTrafficRows(server, 'recent7').map((row) => row.date), dates.slice(-7))
})

test('超过 7 天才提供「全部」，标签写明天数', () => {
  assert.equal(hasMoreDailyTraffic(server), true)
  assert.equal(hasMoreDailyTraffic({ daily_traffic: dates.slice(0, 7).map(day) }), false)
  assert.equal(hasMoreDailyTraffic({}), false)
  assert.equal(trafficRangeLabel('all', server), '全部 30 日')
  assert.equal(trafficRangeLabel('period', server), '当前周期')
  assert.equal(trafficRangeLabel('recent7', server), '最近 7 日')
})

test('流量周期按天数折成月数：一个月、三个月、半年、一年，没有周期按月', () => {
  for (const [period_start, period_end, months] of [
    ['2026-10-17', '2026-11-17', 1], ['2026-02-01', '2026-03-01', 1], ['2026-10-01', '2027-01-01', 3],
    ['2026-10-30', '2027-04-30', 6], ['2026-05-01', '2027-05-01', 12],
  ]) assert.equal(trafficPeriodMonths({ online: true, period_start, period_end }), months)
  assert.equal(trafficPeriodMonths({ online: true }), 1)
  assert.equal(trafficPeriodMonths({ online: true, period_start: 'x', period_end: 'y' }), 1)
})

test('按月周期只写月-日，长周期带年份，一次性流量单独标出', () => {
  assert.equal(trafficPeriodText({ online: true, period_start: '2026-10-17', period_end: '2026-11-17' }), '10-17 — 11-17')
  assert.equal(trafficPeriodText({ online: true, period_start: '2026-05-01', period_end: '2027-05-01' }), '2026-05-01 — 2027-05-01')
  assert.equal(trafficPeriodText({ online: true, period_start: '2026-10-30', period_end: '2027-04-30' }, '–'), '2026-10-30–2027-04-30')
  const oneTime = { online: true, traffic_used_scope: 'counter_since_reset' }
  assert.equal(isOneTimeTraffic(oneTime), true)
  assert.equal(trafficPeriodText(oneTime), '一次性流量')
  assert.equal(isOneTimeTraffic({ online: true, traffic_used_scope: 'probe_estimated_from_cumulative' }), false)
  assert.equal(trafficPeriodText({ online: true }), undefined)
})

test('每日流量没覆盖到长周期开头时，标签写本周期近 N 日', () => {
  const daily_traffic = ['2026-10-30', '2026-10-31', '2026-11-01'].map(date => ({ date, uplink: 1, downlink: 1, total: 2 }))
  const server = { online: true, period_start: '2026-05-01', period_end: '2027-05-01', daily_traffic_start: '2026-10-30', daily_traffic }
  assert.equal(trafficRangeLabel('period', server), '本周期近 3 日')
  assert.equal(trafficRangeLabel('period', { ...server, period_start: '2026-10-30', period_end: '2026-11-30' }), '当前周期')
})

test('流量进位基数：十进制服务器按 1000，二进制、没设、不认识的值按 1024', () => {
  assert.equal(trafficBase('decimal'), 1000)
  assert.equal(trafficBase('binary'), 1024)
  assert.equal(trafficBase(undefined), 1024)
  assert.equal(trafficBase('unknown'), 1024)
})

test('多台合计：全部十进制才按十进制，混着的和空列表不指定进制', () => {
  assert.equal(sharedTrafficUnit([{ traffic_unit: 'decimal' }, { traffic_unit: 'decimal' }]), 'decimal')
  assert.equal(sharedTrafficUnit([{ traffic_unit: 'decimal' }, { traffic_unit: 'binary' }]), undefined)
  assert.equal(sharedTrafficUnit([{ traffic_unit: 'decimal' }, {}]), undefined)
  assert.equal(sharedTrafficUnit([{ traffic_unit: 'binary' }, { traffic_unit: 'binary' }]), undefined)
  assert.equal(sharedTrafficUnit([]), undefined)
})

test('额度汇总的进制只看设了限额的服务器', () => {
  const decimal = { traffic_unit: 'decimal', traffic_limit: 1000 ** 4 }
  assert.equal(quotaTrafficUnit([decimal, { traffic_unit: 'binary' }, { traffic_unit: 'binary', traffic_limit: 0 }]), 'decimal')
  assert.equal(quotaTrafficUnit([decimal, { traffic_unit: 'binary', traffic_limit: 1024 ** 4 }]), undefined)
  assert.equal(quotaTrafficUnit([{ traffic_unit: 'binary' }]), undefined)
})

test('流量文字：十进制按 1000 进位，二进制标 GiB，不传进制照旧按 1024 标 GB', () => {
  // 主控 #2092 的例子：750 GB 限额在十进制服务器上不能显示成 698 GB
  assert.equal(bytes(750e9, false, 'decimal'), '750 GB')
  assert.equal(bytes(750e9, false), '698 GB')
  assert.equal(bytes(1024e9, false, 'decimal'), '1.02 TB')
  assert.equal(bytes(17_978_992_107, true, 'decimal'), '18 GB')
  assert.equal(bytes(1500, true, 'decimal'), '2 KB')
  assert.equal(bytes(100 * 1024 ** 3, false, 'binary'), '100 GiB')
  assert.equal(bytes(1.5 * 1024 ** 2, true, 'binary'), '1.5 MiB')
  assert.equal(bytes(2 * 1024 ** 4, true, 'binary'), '2 TiB')
  assert.equal(bytes(512, true, 'binary'), '512 B')
  assert.equal(bytes(100 * 1024 ** 3, false), '100 GB')
  assert.equal(bytes(1.5 * 1024 ** 2), '1.5 MB')
})

test('流量重置日期：按月重置写月/日和还有几天，长周期带年份，一次性流量和没有周期时不显示', () => {
  const now = new Date('2026-12-13T10:00:00').getTime()
  assert.equal(trafficResetText({ period_start: '2026-12-03', period_end: '2027-01-03' }, now), '01/03 · 21 天后')
  assert.equal(trafficResetText({ period_start: '2026-11-14', period_end: '2026-12-14' }, now), '12/14 · 1 天后')
  assert.equal(trafficResetText({ period_start: '2026-11-13', period_end: '2026-12-13' }, now), '12/13 · 今天')
  assert.equal(trafficResetText({ period_start: '2026-05-01', period_end: '2027-05-01' }, now), '2027/05/01 · 139 天后')
  assert.equal(trafficResetText({}, now), undefined)
  assert.equal(trafficResetText({ traffic_used_scope: 'counter_since_reset' }, now), undefined)
})

test('已用 / 总量共用总量的单位', () => {
  assert.equal(usagePair(0.4 * 1024 ** 3, 1.9 * 1024 ** 3), '0.4 / 1.9 GB')
  assert.equal(usagePair(374 * 1024 ** 2, 968 * 1024 ** 2), '374 / 968 MB')
  assert.equal(usagePair(2.4 * 1024 ** 3, 29.3 * 1024 ** 3), '2.4 / 29.3 GB')
  assert.equal(usagePair(120 * 1024 ** 3, 2 * 1024 ** 4), '0.1 / 2.0 TB')
  assert.equal(usagePair(0, 512 * 1024 ** 3), '0.0 / 512 GB')
  assert.equal(usagePair(1, 0), undefined)
  assert.equal(usagePair(undefined, 1024), undefined)
})

test('服务器搜索：名称、地区、服务商里找，不分大小写，多个词要全部命中', async () => {
  const { matchesServerSearch } = await import('./server-format.ts')
  const server = { name: 'HKG-Edge-01', region: 'HK', region_name: '香港', region_city: 'Hong Kong', provider_name: 'Example Cloud' }
  assert.equal(matchesServerSearch(server, ''), true)
  assert.equal(matchesServerSearch(server, '   '), true)
  assert.equal(matchesServerSearch(server, 'edge'), true)
  assert.equal(matchesServerSearch(server, '香港'), true)
  assert.equal(matchesServerSearch(server, 'example hk'), true)
  assert.equal(matchesServerSearch(server, 'example tokyo'), false)
  assert.equal(matchesServerSearch({ name: undefined }, 'x'), false)
})
