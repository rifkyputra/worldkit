import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearEffect, createEffectSlot, effectTimerMs, MAX_TIMER_MS } from '../src/core/extras/playerEffect.js'

// fakes shaped like ServerNetwork (send) and PlayerRemote (setEffect, destroy)
function makeWorld({ isServer = true } = {}) {
  const sent = []
  return { sent, network: { isServer, send: (name, data) => sent.push([name, data]) } }
}
function makePlayer(id = 'u1', effect = null, onEnd = null) {
  return {
    data: { id, effect },
    destroyed: false,
    onEffectEnd: onEnd,
    setEffect(next, end) {
      if (this.data.effect) {
        this.data.effect = null
        this.onEffectEnd?.()
        this.onEffectEnd = null
      }
      this.data.effect = next
      this.onEffectEnd = end
    },
    destroy() {
      if (this.destroyed) return
      this.destroyed = true
      this.setEffect(null)
    },
  }
}
const efSends = world => world.sent.filter(([name, data]) => name === 'entityModified' && 'ef' in data)

test('server apply marks the effect server-owned and broadcasts it', () => {
  const world = makeWorld()
  const player = makePlayer()
  const freeze = { freeze: true }
  createEffectSlot(world, player).apply(freeze)
  assert.equal(player.data.effect, freeze)
  assert.equal(player.serverEffect, freeze)
  assert.deepEqual(efSends(world), [['entityModified', { id: 'u1', ef: freeze }]])
})

test('cancel ends a server effect: onEnd runs once, clients hear ef: null, mark cleared', () => {
  const world = makeWorld()
  const player = makePlayer()
  let ended = 0
  const handle = createEffectSlot(world, player).apply({ freeze: true }, { onEnd: () => ended++ })
  handle.cancel()
  handle.cancel()
  assert.equal(handle.active, false)
  assert.equal(ended, 1)
  assert.equal(player.data.effect, null)
  assert.equal(player.serverEffect, null)
  assert.deepEqual(efSends(world).at(-1), ['entityModified', { id: 'u1', ef: null }])
})

test('the server timer ends the effect after its duration', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = makeWorld()
  const player = makePlayer()
  let ended = 0
  createEffectSlot(world, player).apply({ snare: 0.5 }, { duration: 5, onEnd: () => ended++ })
  t.mock.timers.tick(4999)
  assert.equal(ended, 0)
  t.mock.timers.tick(1)
  assert.equal(ended, 1)
  assert.equal(player.data.effect, null)
  assert.deepEqual(efSends(world).at(-1), ['entityModified', { id: 'u1', ef: null }])
})

test('replacing an effect stops the old timer, so it cannot end the new effect', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = makeWorld()
  const player = makePlayer()
  const slotA = createEffectSlot(world, player)
  const slotB = createEffectSlot(world, player)
  slotA.apply({ freeze: true }, { duration: 5 })
  const boost = { speed: 2 }
  const sameSlot = { snare: 0.2 }
  slotA.apply(sameSlot) // same app replaces its own effect
  t.mock.timers.tick(6000)
  assert.equal(player.data.effect, sameSlot)
  slotA.apply({ freeze: true }, { duration: 5 })
  slotB.apply(boost) // another app replaces it
  t.mock.timers.tick(6000)
  assert.equal(player.data.effect, boost)
  assert.equal(player.serverEffect, boost)
  assert.deepEqual(efSends(world).at(-1), ['entityModified', { id: 'u1', ef: boost }])
})

test('leave then rejoin: the old timer does not clear the rejoined player effect', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = makeWorld()
  const oldPlayer = makePlayer('u1')
  const oldSlot = createEffectSlot(world, oldPlayer)
  let ended = 0
  oldSlot.apply({ freeze: true }, { duration: 30, onEnd: () => ended++ })
  oldPlayer.destroy() // PlayerRemote.destroy() on disconnect ends the effect
  assert.equal(ended, 1)
  const sentAtLeave = efSends(world).length
  // same user id rejoins and gets a new effect
  const newPlayer = makePlayer('u1')
  const seat = { anchorId: 'seat' }
  createEffectSlot(world, newPlayer).apply(seat)
  t.mock.timers.tick(31000)
  oldSlot.cancel() // stale proxy $cleanup on App.unbuild
  assert.equal(newPlayer.data.effect, seat)
  assert.equal(ended, 1)
  const after = efSends(world).slice(sentAtLeave)
  assert.deepEqual(after, [['entityModified', { id: 'u1', ef: seat }]], 'no ef: null after the player left')
})

test('a timer still pending on a destroyed player never sends ef: null', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = makeWorld()
  const player = makePlayer('u1')
  createEffectSlot(world, player).apply({ freeze: true }, { duration: 30 })
  player.destroyed = true // even if leave did not end the effect
  t.mock.timers.tick(31000)
  assert.deepEqual(
    efSends(world).filter(([, data]) => data.ef === null),
    []
  )
})

test('duration: non-finite means no server timer, huge values are clamped', t => {
  for (const d of [undefined, null, 0, -1, NaN, Infinity, '5']) assert.equal(effectTimerMs(d), null)
  assert.equal(effectTimerMs(2.5), 2500)
  assert.equal(effectTimerMs(1e9), MAX_TIMER_MS)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = makeWorld()
  const player = makePlayer()
  const forever = { freeze: true }
  createEffectSlot(world, player).apply(forever, { duration: Infinity })
  const long = makePlayer('u2')
  createEffectSlot(world, long).apply({ freeze: true }, { duration: 1e9 })
  t.mock.timers.tick(1000)
  assert.equal(player.data.effect, forever)
  assert.ok(long.data.effect, 'a huge duration must not end after 1 ms')
})

test('client apply: no server mark, no timer, no send (PlayerLocal sends its own ef)', () => {
  const world = makeWorld({ isServer: false })
  const player = makePlayer()
  createEffectSlot(world, player).apply({ emote: 'wave.glb' }, { duration: 5 })
  assert.equal(player.serverEffect, undefined)
  assert.deepEqual(world.sent, [])
})

test('respawn clears a server effect: its onEnd runs and clients hear ef: null', () => {
  const world = makeWorld()
  const player = makePlayer()
  let ended = 0
  createEffectSlot(world, player).apply({ freeze: true }, { onEnd: () => ended++ })
  assert.equal(clearEffect(world, player), true)
  assert.equal(player.data.effect, null)
  assert.equal(player.serverEffect, null)
  assert.equal(ended, 1)
  assert.deepEqual(world.sent.at(-1), ['entityModified', { id: 'u1', ef: null }])
})

test('respawn clears a client-applied effect and tells clients', () => {
  const world = makeWorld()
  const player = makePlayer('u1', { anchorId: 'seat', emote: 'sit.glb' })
  assert.equal(clearEffect(world, player), true)
  assert.equal(player.data.effect, null)
  assert.deepEqual(world.sent, [['entityModified', { id: 'u1', ef: null }]])
})

test('respawn with no effect sends nothing', () => {
  const world = makeWorld()
  const player = makePlayer()
  assert.equal(clearEffect(world, player), false)
  assert.deepEqual(world.sent, [])
})
