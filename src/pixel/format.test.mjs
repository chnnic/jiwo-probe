import assert from 'node:assert/strict'
import test from 'node:test'
import { billingTrafficUsed, compactNetSpeed, formatBitSpeed, formatNetSpeed, formatTrafficCompact, setNetSpeedUnit } from './format.ts'

test('机房优先展示本期计费用量，零用量不回退到旧计数', () => {
  const server = { online: true, traffic_used_up: 10 }
  assert.equal(billingTrafficUsed(server), 10)
  const counters = { ...server, traffic_used_total: 30 }
  assert.equal(billingTrafficUsed(counters), 30)
  assert.equal(billingTrafficUsed({ ...counters, traffic_used: 0 }), 0)
  assert.equal(billingTrafficUsed({ online: false }), 0)
})

test('流量按各台的进制写：十进制 GB、二进制 GiB，没给进制按 1024 标 GB', () => {
  assert.equal(formatTrafficCompact(1_500_000_000, 'decimal'), '1.5 GB')
  assert.equal(formatTrafficCompact(1024 ** 3, 'binary'), '1 GiB')
  assert.equal(formatTrafficCompact(1024 ** 3), '1 GB')
  assert.equal(formatTrafficCompact(1024 ** 4, 'binary'), '1 TiB')
  assert.equal(formatTrafficCompact(0, 'decimal'), '0 GB')
})

test('网速跟随全站单位：默认 Mbps，改成字节后机房、转发链、短写法一起变', () => {
  assert.equal(formatNetSpeed(1_250_000), '10 Mbps')
  assert.equal(formatBitSpeed(1_250_000), '10 Mbps')
  assert.equal(compactNetSpeed(1_250_000), '10M')
  assert.equal(compactNetSpeed(40_000), '320K')
  assert.equal(compactNetSpeed(0), '0K')
  setNetSpeedUnit('bytes')
  try {
    assert.equal(formatNetSpeed(1_250_000), '1.19 MB/s')
    assert.equal(formatBitSpeed(1_250_000), '1.19 MB/s')
    assert.equal(compactNetSpeed(1_250_000), '1.2M')
    assert.equal(compactNetSpeed(30 * 1024 * 1024), '30M')
  } finally {
    setNetSpeedUnit('bits')
  }
})
