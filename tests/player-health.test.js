import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEALTH_MAX, isDeath, nextHealth } from '../src/core/extras/playerHealth.js'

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
