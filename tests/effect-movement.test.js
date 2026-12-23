import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  effectCanJump,
  effectJumpHeight,
  effectMoveSpeed,
  effectMultiplier,
} from '../src/core/extras/effectMovement.js'

test('movement multipliers default to 1 and ignore invalid values', () => {
  for (const v of [undefined, null, -1, NaN, Infinity, '2']) assert.equal(effectMultiplier(v), 1)
  assert.equal(effectMultiplier(0), 0)
  assert.equal(effectMultiplier(2.5), 2.5)
})

test('walk/run speed scales with snare and speed, and is unchanged with no effect', () => {
  assert.equal(effectMoveSpeed(false, 1, null), 3)
  assert.equal(effectMoveSpeed(true, 1, null), 6)
  assert.equal(effectMoveSpeed(true, 2, {}), 12)
  assert.equal(effectMoveSpeed(true, 1, { speed: 2 }), 12)
  assert.equal(effectMoveSpeed(false, 1, { snare: 0.5, speed: 2 }), 3)
  assert.equal(effectMoveSpeed(true, 1, { speed: 0 }), 0)
})

test('jump height scales with jump while active', () => {
  assert.equal(effectJumpHeight(1.5, null), 1.5)
  assert.equal(effectJumpHeight(1.5, { jump: 2 }), 3)
  assert.equal(effectJumpHeight(1.5, { jump: -3 }), 1.5)
})

test('jump: 0 blocks jumping like snare and freeze', () => {
  assert.equal(effectCanJump(null), true)
  assert.equal(effectCanJump({ jump: 2 }), true)
  assert.equal(effectCanJump({ jump: 0 }), false)
  assert.equal(effectCanJump({ snare: 0.3 }), false)
  assert.equal(effectCanJump({ freeze: true }), false)
  assert.equal(effectCanJump({ jump: -1 }), true, 'invalid jump means no change')
})
