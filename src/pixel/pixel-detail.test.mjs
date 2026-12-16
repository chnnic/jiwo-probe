import assert from 'node:assert/strict'
import test from 'node:test'
import { pixelRouteLines, renewalText, uptimeText } from './pixel-detail-data.ts'
import { serverHealth } from './pixel-overview.ts'
import { drawPixelServerRacks } from './pixel-room-art.ts'
import { estimateDesktopCardH } from './pixel-room-state.ts'

// 记录实际 canvas 图元的绘制顺序。选中后一台也不能把光圈画到前一台上面。
function drawing(selected) {
  const marks = []
  const canvas = new Proxy({}, {
    get: (_, name) => (...values) => {
      if (name === 'ellipse') marks.push('ring-' + values[0])
      if (name === 'fill') marks.push('rack')
    },
  })
  drawPixelServerRacks(canvas, [
    { wx: 30, wy: 10, wallSide: 'left', status: 'healthy', loadPct: 12, serverIndex: 0 },
    { wx: 50, wy: 20, wallSide: 'right', status: 'overload', loadPct: 100, serverIndex: 1 },
  ], selected, '#fb923c', 0)
  return marks
}

test('机柜：先画选中光圈再画所有机柜，只画一次；没选中本机房的不画光圈', () => {
  for (const i of [0, 1]) {
    const marks = drawing(i)
    assert.equal(marks[0], 'ring-' + (i === 0 ? 30 : 50))
    assert.ok(marks.includes('rack') && marks.slice(1).every((m) => m === 'rack'))
  }
  for (const i of [null, 5]) assert.ok(drawing(i).every((m) => m === 'rack'))
})

const v6 = {
  online: true,
  telecom_paid_peer: true,
  return_routes_v6: [{ carrier: 'telecom', route_type: '163' }, { carrier: 'mobile', route_type: 'CMIN' }],
}

test('回程：只有 IPv6 结果的也展示，线路名与其他主题一致（163 PP、CMI）', () => {
  const routes = pixelRouteLines(v6)
  assert.deepEqual(routes.map((line) => [line.carrier, line.label, line.text, line.gold, line.v6Only]), [
    ['telecom', '电信', '163 PP', true, true],
    ['mobile', '移动', 'CMI', false, true],
  ])
  assert.equal(pixelRouteLines({ online: true }).length, 0)
})

test('回程：同线合并标 4·6，IPv6 走另一条线的另写一行，联通不套用电信付费对等', () => {
  const routes = pixelRouteLines({
    online: true,
    telecom_paid_peer: true,
    return_routes: [{ carrier: 'telecom', route_type: 'CN2 GIA' }, { carrier: 'unicom', route_type: '163' }, { carrier: 'mobile', route_type: 'CMI' }],
    return_routes_v6: [{ carrier: 'telecom', route_type: '163' }, { carrier: 'unicom', route_type: '163' }],
  })
  assert.deepEqual(routes.map((line) => [line.carrier, line.text, line.gold, line.same, line.differs, line.v6?.routeType ?? null]), [
    ['telecom', 'CN2 GIA', true, false, true, '163 PP'],
    ['unicom', '163', false, true, false, '163'],
    ['mobile', 'CMI', false, false, false, null],
  ])
})

test('卡片高度：有回程多留一行，IPv6 走另一条线的再多留一行', () => {
  const plain = estimateDesktopCardH({ online: true }, 1)
  const withRoutes = estimateDesktopCardH(v6, 1)
  const differs = estimateDesktopCardH({
    online: true,
    return_routes: [{ carrier: 'telecom', route_type: 'CN2 GIA' }],
    return_routes_v6: [{ carrier: 'telecom', route_type: '163' }],
  }, 1)
  assert.ok(withRoutes > plain)
  assert.ok(differs > withRoutes)
})

test('健康分与其他主题同一份：离线归零、高负载扣分；英文界面只换问题说明', () => {
  assert.equal(serverHealth({ online: false }).score, 0)
  const busy = serverHealth({ ...v6, cpu_pct: 92 })
  assert.equal(busy.score, 82)
  assert.deepEqual(busy.issues, ['CPU压力过高'])
  assert.deepEqual(serverHealth({ online: true, cpu_pct: 92 }, false).issues, ['Critical CPU usage'])
})

test('续费与开机时长：金额为零与缺失不同，没有价格和周期留空', () => {
  assert.equal(renewalText({ online: true, renewal_price: 0, renewal_currency: 'USD', renewal_cycle: 'quarter' }, true), 'USD 0.00 · 每季度')
  assert.equal(renewalText({ online: true }, false), '')
  assert.equal(uptimeText(90060, true), '1 天 1 小时 1 分钟')
})
