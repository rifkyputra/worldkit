import test from 'node:test'
import assert from 'node:assert/strict'

import { loadSource } from './helpers/loadSource.js'

// read while the module loads
globalThis.window ??= { matchMedia: () => ({ matches: false }) }

const { ClientControls } = await loadSource(`export { ClientControls } from './src/core/systems/ClientControls.js'`)

const RIGHT = 2

test('a button released over the UI is released, so the next press counts', () => {
  const controls = new ClientControls({})
  const control = controls.bind({})
  let presses = 0
  control.mouseRight.onPress = () => {
    presses++
  }
  controls.onPointerDown({ pointerType: 'mouse', buttons: RIGHT })
  assert.equal(control.mouseRight.down, true)
  controls.onPointerUp({ pointerType: 'mouse', buttons: 0, isCoreUI: true })
  assert.equal(control.mouseRight.down, false)
  controls.onPointerDown({ pointerType: 'mouse', buttons: RIGHT })
  assert.equal(presses, 2)
})

test('a press on the UI does not reach the world', () => {
  const controls = new ClientControls({})
  const control = controls.bind({})
  assert.equal(control.mouseRight.down, false)
  controls.onPointerDown({ pointerType: 'mouse', buttons: RIGHT, isCoreUI: true })
  controls.onPointerUp({ pointerType: 'mouse', buttons: 0, isCoreUI: true })
  assert.equal(control.mouseRight.down, false)
  assert.equal(control.mouseRight.released, false)
})
