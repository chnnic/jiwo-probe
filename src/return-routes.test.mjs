import assert from 'node:assert/strict'
import test from 'node:test'
import { isGoldRoute, returnRouteLines, returnRoutesHidden, returnRouteTitle, routeTypeLabel } from './return-routes.ts'

const route = (carrier, route_type, region = '浙江') => ({ carrier, route_type, region, tested_at: '2026-12-13T20:20:32Z' })

test('线路名：CMIN 显示 CMI，电信付费对等的 163 显示 163 PP，没结果是 Unknown', () => {
  assert.equal(routeTypeLabel(route('mobile', 'CMIN'), 'mobile'), 'CMI')
  assert.equal(routeTypeLabel(route('telecom', '163'), 'telecom', true), '163 PP')
  assert.equal(routeTypeLabel(route('unicom', '163'), 'unicom', true), '163')
  assert.equal(routeTypeLabel(undefined, 'telecom'), 'Unknown')
  assert.equal(isGoldRoute('CN2 GIA'), true)
  assert.equal(isGoldRoute('163 PP'), true)
  assert.equal(isGoldRoute('4837'), false)
})

test('没有 IPv6 回程的服务器：三行 IPv4，hasV6 为假，提示不带 IPv4 / IPv6 字样', () => {
  const { lines, hasV6 } = returnRouteLines({ return_routes: [route('telecom', 'CN2 GIA'), route('mobile', 'CMI')] })
  assert.equal(hasV6, false)
  assert.deepEqual(lines.map(line => [line.carrier, line.routeType, line.premium, line.known, line.v6]), [
    ['telecom', 'CN2 GIA', true, true, undefined],
    ['unicom', 'Unknown', false, false, undefined],
    ['mobile', 'CMI', false, true, undefined],
  ])
  assert.equal(lines[0].title, '浙江 · CN2 GIA')
  assert.equal(lines[1].title, 'Unknown')
})

test('有 IPv6 回程：按运营商并到同一行，缺的那家留空，Unknown 的 IPv6 结果不算', () => {
  const { lines, hasV6 } = returnRouteLines({
    telecom_paid_peer: true,
    return_routes: [route('telecom', 'CN2 GIA'), route('unicom', '4837'), route('mobile', 'CMI')],
    return_routes_v6: [route('telecom', '163'), route('unicom', 'Unknown'), route('mobile', 'CMIN2')],
  })
  assert.equal(hasV6, true)
  assert.deepEqual(lines.map(line => line.v6 && [line.v6.routeType, line.v6.premium]), [['163 PP', true], undefined, ['CMIN2', true]])
  assert.equal(lines[0].title, '浙江 · IPv4 CN2 GIA · IPv6 163 PP')
  assert.equal(lines[1].title, '浙江 · 4837')
  // 全是 Unknown 时等同没有 IPv6 结果
  assert.equal(returnRouteLines({ return_routes: [route('telecom', '163')], return_routes_v6: [route('telecom', 'unknown')] }).hasV6, false)
  // 只有 IPv6 结果的那一家：地区取 IPv6 的
  assert.equal(returnRouteLines({ return_routes_v6: [route('mobile', 'CMI', '广东')] }).lines[2].title, '广东 · IPv4 Unknown · IPv6 CMI')
  assert.equal(returnRouteTitle(undefined, '163'), '163')
})

test('IPv4、IPv6 同一条线路时标 same（写法不同也算），不同或缺一边时不标', () => {
  const { lines } = returnRouteLines({
    return_routes: [route('telecom', 'CN2 GIA'), route('unicom', '9929'), route('mobile', 'CMIN2')],
    return_routes_v6: [route('telecom', '163'), route('unicom', '9929'), route('mobile', 'cmin2')],
  })
  assert.deepEqual(lines.map(line => line.same), [false, true, true])
  const partial = returnRouteLines({ return_routes: [route('telecom', '163')], return_routes_v6: [route('unicom', '4837')] }).lines
  assert.deepEqual(partial.map(line => line.same), [false, false, false])
  // CMIN 与 CMI 是同一个显示名，算同线
  assert.equal(returnRouteLines({ return_routes: [route('mobile', 'CMI')], return_routes_v6: [route('mobile', 'CMIN')] }).lines[2].same, true)
})

test('主控设了不显示回程的服务器才算隐藏：没测过回程、没带标记的不算', () => {
  assert.equal(returnRoutesHidden({ return_route_hidden: true }), true)
  assert.equal(returnRoutesHidden({ return_route_hidden: false }), false)
  assert.equal(returnRoutesHidden({}), false)
  assert.equal(returnRoutesHidden({ return_routes: [] }), false)
  assert.equal(returnRoutesHidden(undefined), false)
  // 只认布尔 true：别的写法不当成隐藏，免得误把回程藏掉
  assert.equal(returnRoutesHidden({ return_route_hidden: 'true' }), false)
})
