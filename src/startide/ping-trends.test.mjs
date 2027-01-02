import assert from 'node:assert/strict'
import test from 'node:test'
import { ipv6Counterpart, pingTargetOptions } from '../ping-groups.ts'
import { returnRouteLines } from '../return-routes.ts'
import { createHistoryLoader } from './ping-history.ts'
import { detailHistory, latencyText, lossLevel, lossText, matchedRoute, parseCardHistory, pingWindow, plotPing, uniqueV6Rows } from './ping-trends.ts'

const generated = 1_794_001_103
const now = generated * 1000
const sample = (ms, loss = 0) => ({ ms, loss })
const samples = (length, start = 10) => Array.from({ length }, (_, i) => sample(start + i))
const line = (key, buckets = samples(12), isp = 'telecom') => ({ key, label: key, isp, current_ms: 35, loss_pct: 0, buckets })
const payload = (all_series, bucket_sec = 1800) => ({ success: true, generated_at: generated, bucket_sec, all_series })
const target = series => pingTargetOptions([series]).find(o => o.key === series.key)
const a = line('sh-ct-v4')
const b = line('sh-cu-v4', samples(12), 'unicom')
const missing = sample(-1, -1)
const timeout = sample(-1, 100)

test('按目标 key 和实际桶宽截取最后一天，耗时与丢包共用相同的时间位置', () => {
  const history = parseCardHistory(payload([line(b.key, samples(4)), line(a.key, samples(55))]), now)
  const frame = pingWindow([target(a), target(b), target(line('other'))], history, now)
  assert.equal(frame.label, '近24小时')
  assert.equal(frame.useHistory, true)
  assert.equal(frame.times.length, 48)
  assert.equal(frame.times.at(-1), (generated - generated % 1800) * 1000)
  assert.equal(frame.times[1] - frame.times[0], 1_800_000)
  assert.equal(frame.rows[0][0].ms, 17)
  assert.equal(frame.rows[0].at(-1).ms, 64)
  assert.equal(frame.rows[0], history.byKey.get(a.key))
  assert.equal(frame.rows[1].filter(Boolean).length, 4)
  assert.equal(frame.rows[1].at(-5), undefined)
  assert.equal(frame.rows[1].at(-4).ms, 10)
  assert.ok(frame.rows[2].every(v => v === undefined))
  assert.equal(parseCardHistory(payload([line(a.key, samples(200))], 600), now).byKey.get(a.key).length, 144)
})

test('平均线与快照使用相同的 IPv4、IPv6、内地及海外分组，按最新一格对齐', () => {
  const history = parseCardHistory(payload([
    line('ct-v4', [sample(40), sample(20)]),
    line('ct-v6', [sample(100, 12)]),
    line('intl-google', [sample(60, 2)], 'intl'),
    line('__avg__', [sample(999)]),
  ]), now)
  assert.deepEqual(history.byKey.get('__avg__'), [sample(40), sample(40, 1)])
  assert.deepEqual(history.byKey.get('__avg_cn__'), [sample(40), sample(20)])
  assert.deepEqual(history.byKey.get('__avg_intl__'), [sample(60, 2)])
  assert.deepEqual(history.byKey.get('__avg_v6__'), [sample(100, 12)])
})

test('IPv6 模式只画一次同一条平均线，不合并缺测目标，也不改写 IPv4 的分组', () => {
  const options = pingTargetOptions([a, b, line('intl-web-google', [], 'intl'), line('gd-cu-v6')])
  const groups = options.slice(0, 3).map(item => ipv6Counterpart(item, options))
  groups.push(ipv6Counterpart(target(a), options), ipv6Counterpart(target(b), options))
  const shown = uniqueV6Rows(groups)
  assert.deepEqual(shown.map(row => row.target?.key), ['__avg_v6__', '__avg_intl__', undefined, undefined])
  assert.equal(groups.length, 5)
})

test('旧主控单条平均只能挂在整机平均，不能拿名称或位置替代真实探测点', () => {
  const history = parseCardHistory({ success: true, series: { label: '上海电信', buckets: samples(48) } }, now)
  assert.deepEqual([...history.byKey.keys()], ['__avg__'])
  assert.equal(pingWindow([target(a)], history, now).label, '近1小时')
  const named = parseCardHistory({ success: true, series: a }, now)
  assert.deepEqual([...named.byKey.keys()], [a.key])
})

test('缺名称但 key 一致仍能读取历史，同名的另一个目标不会串线', () => {
  const history = parseCardHistory(payload([
    { key: a.key, buckets: samples(48, 40) },
    { ...b, label: a.label, buckets: samples(48, 70) },
  ]), now)
  const frame = pingWindow([target(a), target(b)], history, now)
  assert.deepEqual(frame.rows.map(row => row[0].ms), [40, 70])
})

test('历史不足时按时间跨度标注，点击详情复用对应范围并保留原始数据', () => {
  const history = parseCardHistory(payload([a, line(b.key, samples(48))]), now)
  assert.equal(pingWindow([target(a)], history, now).label, '近6小时')
  const detail = detailHistory(a.key, [a], history, now)
  assert.equal(detail.range, '6h')
  assert.equal(detail.series[1].buckets.length, 12)
  assert.equal(history.series[1].buckets.length, 48)
  assert.equal(detailHistory(b.key, [b], history, now).range, '24h')
  assert.equal(detailHistory(b.key, [b], undefined, now).range, '1h')
  assert.equal(detailHistory(a.key, [a], parseCardHistory(payload([a], 300), now), now).range, '1h')
  const short = line('short', samples(3))
  assert.equal(pingWindow([target(short)], undefined, now).label, '近15分钟')
  assert.equal(pingWindow([target(short)], parseCardHistory(payload([short]), now), now).label, '近1小时30分')
  assert.equal(pingWindow([target(line('none', [missing])), undefined], undefined, now).label, '暂无历史')
})

test('无效历史和全缺样退回快照，整条超时或仅 0% 仍属于有观测记录', () => {
  for (const input of [undefined, {}, { success: false, all_series: [a] }, payload([]), payload([a], 0),
    payload([a], -1), payload([a], 1e5), payload([{}]), payload([line('empty', [null, missing])])]) {
    assert.equal(parseCardHistory(input, now), undefined)
  }
  const history = parseCardHistory(payload([line(a.key, [timeout]), line(b.key, [missing])]), now)
  assert.equal(pingWindow([target(a)], history, now).useHistory, true)
  assert.equal(pingWindow([target(b)], history, now).useHistory, false)
  assert.equal(parseCardHistory({ ...payload([line(a.key, [sample(0)])]), generated_at: NaN }, now).generatedAt, generated)
})

test('线路图中空缺断开、超时短标、零丢包基线、峰值及柱中心逐格对齐', () => {
  const plot = plotPing([sample(30), missing, sample(60, .1), timeout, sample(40, 1)])
  assert.equal(plot.peak, 60)
  assert.equal(plot.peakX, .5)
  assert.equal(plot.line.match(/M /g).length, 3)
  assert.match(plot.line, /M 180\.0 12\.0/)
  // 首尾有样本：折线平着接到图的两边，中间孤立的一点不延伸
  assert.match(plot.line, /^M 0\.0 (\S+) L 36\.0 \1 /)
  assert.match(plot.line, /M 324\.0 (\S+) L 360\.0 \1$/)
  assert.equal(plot.area.match(/Z/g).length, 2)
  assert.equal(plot.timeouts, 'M252.00 23v6')
  assert.equal(plot.bars.zero, 'M9.36 16v-1.60h53.28V16Z')
  assert.equal(plot.bars.yellow, 'M153.36 16v-3.01h53.28V16Z')
  assert.ok(plot.bars.orange && plot.bars.red)
  assert.equal(plotPing([undefined, missing]).hasSamples, false)
  // 首尾没有样本时不往边上接
  const inner = plotPing([missing, sample(20), sample(30), missing])
  assert.match(inner.line, /^M 135\.0 /)
  assert.match(inner.line, / 225\.0 \S+$/)
  assert.equal(plotPing([timeout]).peak, undefined)
  assert.equal(plotPing([{ loss: 0 }]).timeouts, '')
})

test('当前值区分无样本、超时和 0%，微量丢包及临界值不会显示成另一档', () => {
  assert.equal(latencyText(0), '0 ms')
  assert.equal(latencyText(-1, 100), '超时')
  assert.equal(latencyText(-1, -1), '—')
  assert.equal(latencyText(undefined, 0), '—')
  assert.deepEqual([undefined, -1, NaN, 0, .001, .5, .999, 1, 4.99, 5, 100].map(lossLevel),
    ['missing', 'missing', 'missing', 'zero', 'yellow', 'yellow', 'yellow', 'orange', 'orange', 'red', 'red'])
  assert.deepEqual([undefined, -1, 0, .001, .07, .999, 1, 4.999, 5].map(lossText),
    ['—', '—', '0%', '<0.01%', '0.07%', '<1%', '1%', '<5%', '5%'])
})

const { lines } = returnRouteLines({
  return_routes: [{ carrier: 'telecom', route_type: 'CN2GIA' }, { carrier: 'unicom', route_type: '4837' }],
  return_routes_v6: [{ carrier: 'telecom', route_type: '163' }, { carrier: 'unicom', route_type: '4837' }, { carrier: 'mobile', route_type: 'CMI' }],
})

test('按运营商和当前 IP 版本匹配回程，同线路才标 4·6，不跨协议借用', () => {
  assert.equal(matchedRoute(target(a), lines).type, 'CN2GIA')
  assert.equal(matchedRoute(target(a), lines).line.same, false)
  assert.equal(matchedRoute(target(line('sh-ct-v6')), lines).type, '163')
  assert.equal(matchedRoute(target(b), lines).line.same, true)
  assert.equal(matchedRoute(target(line('cm-v4', [], 'mobile')), lines), undefined)
  assert.equal(matchedRoute(target(line('cm-v6', [], 'mobile')), lines).type, 'CMI')
  assert.equal(matchedRoute(target(a), []), undefined)
})

test('自定义名称里含运营商、国际目标、平均和缺目标均不猜回程，仅接受主控同 key 的明确归属', () => {
  const custom = target({ ...line('custom', [], ''), label: '自定义上海电信' })
  const tri = { enabled: true, targets: [{ key: a.key, isp: 'telecom' }, { key: 'custom', isp: 'unicom' }] }
  for (const option of [undefined, custom, target(line('intl-web-google')), pingTargetOptions([a])[0]]) {
    assert.equal(matchedRoute(option, lines), undefined)
  }
  assert.equal(matchedRoute(custom, lines, { ...tri, enabled: false }), undefined)
  assert.equal(matchedRoute(custom, lines, tri).type, '4837')
})

const nextTurn = () => new Promise(resolve => setImmediate(resolve))
const success = () => ({ ok: true, json: async () => payload([a, b]) })
const get = (subscribe, index, name = 'edge') => new Promise(resolve => subscribe(index, name, resolve))

test('同服务器的并发订阅只请求一次全部线路，卸载后不回调，换名或过期重新请求', async () => {
  let time = now
  const requests = []
  const subscribe = createHistoryLoader(async (url, init) => {
    requests.push([url, init.cache, init.signal])
    await nextTurn()
    return success()
  }, () => time)
  const first = get(subscribe, 2)
  let called = false
  const release = subscribe(2, 'edge', () => { called = true })
  await Promise.resolve()
  release()
  const joined = get(subscribe, 2)
  const result = await first
  assert.equal(called, false)
  assert.equal(result, await joined)
  assert.equal(requests.length, 1)
  assert.equal(requests[0][0], '/api/series?server=2&range=24h&all=1')
  assert.equal(requests[0][1], 'no-store')
  assert.ok(requests[0][2] instanceof AbortSignal)
  assert.ok(result.history.byKey.has(a.key) && result.history.byKey.has(b.key))
  time += 299_999
  assert.equal(await get(subscribe, 2), result)
  assert.equal(requests.length, 1)
  await get(subscribe, 2, 'replacement')
  assert.equal(requests.length, 2)
  time += 1
  assert.notEqual(await get(subscribe, 2), result)
  assert.equal(requests.length, 3)
})

test('只请求仍在视区的卡片，快速滚动或重复挂载不挤占队列，最多同时三台', async () => {
  const requested = []
  const gates = []
  const subscribe = createHistoryLoader(url => {
    requested.push(new URL(url, 'https://local.invalid').searchParams.get('server'))
    return new Promise(resolve => gates.push(() => resolve(success())))
  })
  const cancel = subscribe(99, 'offscreen', () => assert.fail('离开视区后不再更新'))
  cancel()
  const jobs = [0, 1, 2].map(index => get(subscribe, index))
  const skip = subscribe(3, 'scroll', () => assert.fail('队列中的卡片已离开'))
  jobs.push(get(subscribe, 4))
  await nextTurn()
  assert.deepEqual(requested, ['0', '1', '2'])
  skip()
  gates.shift()()
  await nextTurn()
  assert.deepEqual(requested, ['0', '1', '2', '4'])
  gates.forEach(resolve => resolve())
  await Promise.all(jobs)
})

test('请求失败、超时和无效响应短暂缓存，过期后可恢复', async () => {
  let time = now, calls = 0
  const subscribe = createHistoryLoader(async () => {
    calls++
    if (calls === 1) return { ok: false, status: 503 }
    if (calls === 2) throw new DOMException('timeout', 'AbortError')
    if (calls === 3) return { ok: true, json: async () => ({ success: true, all_series: [] }) }
    return success()
  }, () => time)
  for (let i = 1; i <= 3; i++) {
    const result = await get(subscribe, 0)
    assert.equal(result.history, undefined)
    assert.equal(result.expires, time + 60_000)
    assert.equal(await get(subscribe, 0), result)
    assert.equal(calls, i)
    time += 60_000
  }
  assert.ok((await get(subscribe, 0)).history)
  assert.equal(calls, 4)
})

test('内存只保留最近访问的 64 台，命中缓存会延长保留顺序', async () => {
  let calls = 0
  const subscribe = createHistoryLoader(async () => { calls++; return success() })
  for (let i = 0; i < 64; i++) await get(subscribe, i)
  for (const i of [0, 64, 0]) await get(subscribe, i)
  assert.equal(calls, 65)
  await get(subscribe, 1)
  assert.equal(calls, 66)
})
