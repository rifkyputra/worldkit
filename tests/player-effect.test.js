import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearEffect } from '../src/core/extras/playerEffect.js'

// a fake server world and player, shaped like ServerNetwork and PlayerRemote.setEffect
function setup(effect, onEnd) {
  const sent = []
  const world = { network: { send: (name, data) => sent.push([name, data]) } }
  const player = {
    data: { id: 'u1', effect },
    onEffectEnd: onEnd,
    setEffect(next) {
      const end = this.onEffectEnd
      this.data.effect = null
      this.onEffectEnd = null
      end?.()
      this.data.effect = next
    },
  }
  return { world, player, sent }
}

test('respawn clears a server effect: its onEnd runs and clients hear ef: null', () => {
  const freeze = { freeze: true }
  let ended = 0
  const { world, player, sent } = setup(freeze, () => ended++)
  player.serverEffect = freeze
  assert.equal(clearEffect(world, player), true)
  assert.equal(player.data.effect, null)
  assert.equal(player.serverEffect, null)
  assert.equal(ended, 1)
  assert.deepEqual(sent.at(-1), ['entityModified', { id: 'u1', ef: null }])
})

test('respawn clears a client-applied effect and tells clients', () => {
  const { world, player, sent } = setup({ anchorId: 'seat', emote: 'sit.glb' })
  assert.equal(clearEffect(world, player), true)
  assert.equal(player.data.effect, null)
  assert.deepEqual(sent, [['entityModified', { id: 'u1', ef: null }]])
})

test('no effect: nothing is sent', () => {
  const { world, player, sent } = setup(null)
  assert.equal(clearEffect(world, player), false)
  assert.deepEqual(sent, [])
})
