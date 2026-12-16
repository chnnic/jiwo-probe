import assert from 'node:assert/strict'
import test from 'node:test'
import { getServerRackState, isUnprobed, markUnprobedServers } from './pixel-forward-health.ts'

const noSample = { name: 'edge', to_next_ms: 0, healthy: false }

test('机柜状态：没有出向探测的出口和由流量补全的中转不算故障，入口和中转失联要告警', () => {
  assert.equal(getServerRackState(noSample, 'exit'), 'unknown')
  assert.equal(getServerRackState(noSample, 'entry'), 'fault')
  assert.equal(getServerRackState(noSample, 'mid'), 'fault')
  assert.equal(getServerRackState(noSample, 'mid', true), 'unknown')
  assert.equal(getServerRackState({ ...noSample, loss_pct: 100 }, 'exit'), 'fault')
  assert.equal(getServerRackState({ ...noSample, healthy: true }, 'mid'), 'ok')
})

test('未探测：不在探针服务器列表里又没有探测结果的成员打上标记，机柜不算故障', () => {
  const chains = [
    { id: 1, groups: [{ servers: [{ name: 'in-list', to_next_ms: 0, healthy: false }, { name: 'shared', to_next_ms: 0, healthy: false }] }] },
    { id: 2, groups: [{ servers: [{ name: 'in-list', to_next_ms: 12, healthy: true }] }] },
  ]
  const marked = markUnprobedServers(chains, new Set(['in-list']))
  const [listed, shared] = marked[0].groups[0].servers
  assert.equal(isUnprobed(listed), false)
  assert.equal(isUnprobed(shared), true)
  assert.equal(getServerRackState(listed, 'entry'), 'fault')
  assert.equal(getServerRackState(shared, 'entry'), 'unknown')
  // 没有需要标记的链原样保留
  assert.equal(marked[1], chains[1])
})

test('未探测：没有成员需要标记时返回原数组，免得画布跟着换一批对象', () => {
  const chains = [{ id: 1, groups: [{ servers: [{ name: 'a', to_next_ms: 8, healthy: true }] }] }, { id: 2 }]
  assert.equal(markUnprobedServers(chains, new Set(['a'])), chains)
  assert.equal(markUnprobedServers([], new Set()).length, 0)
})
