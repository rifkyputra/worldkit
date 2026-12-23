import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEALTH_MAX, isDeath, isHealthAmount, nextHealth } from '../src/core/extras/playerHealth.js'

test('health stays within 0..HEALTH_MAX', () => {
  assert.equal(nextHealth(30, -50), 0)
  assert.equal(nextHealth(90, 50), HEALTH_MAX)
  assert.equal(nextHealth(50, -20), 30)
})

test('death is the change from alive to 0, once', () => {
  assert.equal(isDeath(10, nextHealth(10, -25)), true)
  assert.equal(isDeath(0, nextHealth(0, -25)), false, 'already dead: no second death')
  assert.equal(isDeath(40, nextHealth(40, -25)), false)
  assert.equal(isDeath(0, nextHealth(0, HEALTH_MAX)), false, 'respawn heal is not a death')
})

test('damage() and heal() amounts must be finite numbers, so health never becomes NaN', () => {
  for (const v of [undefined, null, NaN, Infinity, -Infinity, '10']) assert.equal(isHealthAmount(v), false)
  for (const v of [0, 10, -5, 2.5]) assert.equal(isHealthAmount(v), true)
})
