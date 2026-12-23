import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gamepadButtons } from '../src/core/extras/buttons.js'
import { applyDeadzone, readStandardGamepad, combineButtons, mergeMove, STICK_DEADZONE } from '../src/core/extras/inputMapping.js'

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`)

function pad({ pressed = [], values = {}, axes = [0, 0, 0, 0] } = {}) {
  const buttons = []
  for (let i = 0; i < 17; i++) {
    const value = values[i] ?? (pressed.includes(i) ? 1 : 0)
    buttons.push({ pressed: pressed.includes(i), value })
  }
  return { buttons, axes }
}

test('standard mapping: button index order matches the W3C layout', () => {
  assert.equal(gamepadButtons[0], 'gamepadA')
  assert.equal(gamepadButtons[3], 'gamepadY')
  assert.equal(gamepadButtons[7], 'gamepadRightTrigger')
  assert.equal(gamepadButtons[9], 'gamepadStart')
  assert.equal(gamepadButtons[12], 'gamepadUp')
  assert.equal(gamepadButtons[15], 'gamepadRight')
  assert.equal(gamepadButtons.length, 16)
})

test('standard mapping: pressed buttons come out by name', () => {
  const state = readStandardGamepad(pad({ pressed: [0, 5, 13] }))
  assert.equal(state.buttons.gamepadA.down, true)
  assert.equal(state.buttons.gamepadRightShoulder.down, true)
  assert.equal(state.buttons.gamepadDown.down, true)
  assert.equal(state.buttons.gamepadB.down, false)
  assert.equal(state.buttons.gamepadUp.down, false)
})

test('standard mapping: triggers are down above half travel and keep their value', () => {
  const light = readStandardGamepad(pad({ values: { 6: 0.3, 7: 0.8 } }))
  assert.equal(light.buttons.gamepadLeftTrigger.down, false)
  close(light.buttons.gamepadLeftTrigger.value, 0.3, 'left value')
  assert.equal(light.buttons.gamepadRightTrigger.down, true)
  close(light.buttons.gamepadRightTrigger.value, 0.8, 'right value')
})

test('standard mapping: sticks read axes 0-1 and 2-3 with z down', () => {
  const state = readStandardGamepad(pad({ axes: [0, -1, 1, 0] }))
  close(state.leftStick.x, 0, 'left x')
  close(state.leftStick.z, -1, 'left z (pushed up)')
  close(state.rightStick.x, 1, 'right x')
  close(state.rightStick.z, 0, 'right z')
})

test('standard mapping: a missing or short pad gives everything released and centred', () => {
  const state = readStandardGamepad({ buttons: [], axes: [] })
  assert.equal(state.buttons.gamepadA.down, false)
  assert.deepEqual(state.leftStick, { x: 0, z: 0 })
  assert.deepEqual(readStandardGamepad(null).rightStick, { x: 0, z: 0 })
})

test('deadzone: small drift reads zero', () => {
  assert.deepEqual(applyDeadzone(0.1, 0.05), { x: 0, z: 0 })
  assert.deepEqual(applyDeadzone(STICK_DEADZONE, 0), { x: 0, z: 0 })
})

test('deadzone: rescales so full tilt is still 1 and direction is kept', () => {
  const full = applyDeadzone(1, 0)
  close(full.x, 1, 'full x')
  const half = applyDeadzone(0, 0.575)
  close(half.z, 0.5, 'half z')
  const diag = applyDeadzone(1, 1)
  close(Math.hypot(diag.x, diag.z), 1, 'clamped length')
  close(diag.x, diag.z, 'diagonal kept')
})

test('deadzone: NaN axes read zero', () => {
  assert.deepEqual(applyDeadzone(NaN, undefined), { x: 0, z: 0 })
})

const up = { down: false, pressed: false, released: false }
const held = { down: true, pressed: false, released: false }
const justDown = { down: true, pressed: true, released: false }
const tap = { down: false, pressed: true, released: true }

test('action: any input down presses once, then holds without a new edge', () => {
  const first = combineButtons(false, [up, justDown])
  assert.deepEqual(first, { down: true, pressed: true, released: false, value: 1 })
  const next = combineButtons(true, [up, held])
  assert.deepEqual(next, { down: true, pressed: false, released: false, value: 1 })
})

test('action: a second input joining does not press again, releasing one of two does not release', () => {
  assert.equal(combineButtons(true, [held, justDown]).pressed, false)
  const partial = combineButtons(true, [up, held])
  assert.equal(partial.released, false)
  assert.equal(partial.down, true)
})

test('action: releases when the last input goes up', () => {
  assert.deepEqual(combineButtons(true, [up, up]), { down: false, pressed: false, released: true, value: 0 })
})

test('action: a tap inside one frame gives one press and one release', () => {
  assert.deepEqual(combineButtons(false, [tap, up]), { down: false, pressed: true, released: true, value: 0 })
})

test('action: nothing happening stays quiet', () => {
  assert.deepEqual(combineButtons(false, [up, undefined]), { down: false, pressed: false, released: false, value: 0 })
})

test('action: value is the largest analog value among down inputs', () => {
  const trigger = { down: true, pressed: false, released: false, value: 0.7 }
  close(combineButtons(true, [trigger]).value, 0.7, 'trigger only')
  close(combineButtons(true, [trigger, held]).value, 1, 'key wins')
})

const noKeys = { forward: false, back: false, left: false, right: false }

test('move: keys give a digital vector clamped to length 1', () => {
  const m = mergeMove({ ...noKeys, forward: true, right: true }, [])
  close(Math.hypot(m.x, m.z), 1, 'length')
  assert.ok(m.x > 0 && m.z < 0)
  assert.equal(m.analog, false)
})

test('move: opposite keys cancel', () => {
  const m = mergeMove({ ...noKeys, left: true, right: true }, [])
  assert.deepEqual([m.x, m.z, m.analog], [0, 0, false])
})

test('move: sticks add up and are analog when no key is down', () => {
  const m = mergeMove(noKeys, [{ x: 0.3, z: 0 }, { x: 0, z: -0.4 }, null])
  close(m.x, 0.3, 'x')
  close(m.z, -0.4, 'z')
  assert.equal(m.analog, true)
})

test('move: stick and key together clamp to 1 and are not analog', () => {
  const m = mergeMove({ ...noKeys, forward: true }, [{ x: 0, z: -1 }])
  close(m.z, -1, 'z')
  assert.equal(m.analog, false)
})

test('move: idle is zero and not analog', () => {
  assert.deepEqual(mergeMove(noKeys, [{ x: 0, z: 0 }]), { x: 0, z: 0, analog: false })
})
