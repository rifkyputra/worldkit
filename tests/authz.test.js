import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeEntityModify } from '../src/server/authz.js'
import { Ranks } from '../src/core/extras/ranks.js'

function makeSocket({ id = 'u1', rank = Ranks.VISITOR } = {}) {
  return {
    id,
    player: {
      data: { id, rank },
      isBuilder: () => rank >= Ranks.BUILDER,
      isAdmin: () => rank >= Ranks.ADMIN,
    },
  }
}

function playerEntity(id) {
  return { isPlayer: true, isApp: false, data: { id } }
}
function appEntity(id) {
  return { isPlayer: false, isApp: true, data: { id } }
}

test('visitor cannot escalate their own rank via entityModified (finding #1)', () => {
  const socket = makeSocket({ id: 'u1', rank: Ranks.VISITOR })
  const out = sanitizeEntityModify(socket, playerEntity('u1'), { id: 'u1', rank: Ranks.ADMIN, p: [1, 2, 3] })
  assert.ok(out, 'own-player movement modify should be allowed')
  assert.equal('rank' in out, false, 'rank must be stripped')
  assert.deepEqual(out.p, [1, 2, 3], 'movement field should pass through')
})

test('a player cannot modify another player entity', () => {
  const socket = makeSocket({ id: 'u1', rank: Ranks.VISITOR })
  const out = sanitizeEntityModify(socket, playerEntity('victim'), { id: 'victim', p: [9, 9, 9] })
  assert.equal(out, null)
})

test('admin cannot set rank through this path either (rank goes through modifyRank)', () => {
  const socket = makeSocket({ id: 'a1', rank: Ranks.ADMIN })
  const out = sanitizeEntityModify(socket, playerEntity('a1'), { id: 'a1', rank: Ranks.ADMIN })
  assert.ok(out)
  assert.equal('rank' in out, false)
})

test('non-builder cannot modify an app entity', () => {
  const socket = makeSocket({ id: 'u1', rank: Ranks.VISITOR })
  const out = sanitizeEntityModify(socket, appEntity('app1'), { id: 'app1', position: [0, 0, 0] })
  assert.equal(out, null)
})

test('builder may modify allowed app fields, unknown fields dropped', () => {
  const socket = makeSocket({ id: 'b1', rank: Ranks.BUILDER })
  const out = sanitizeEntityModify(socket, appEntity('app1'), {
    id: 'app1',
    position: [1, 0, 1],
    pinned: true,
    evil: 'x',
  })
  assert.ok(out)
  assert.deepEqual(out.position, [1, 0, 1])
  assert.equal(out.pinned, true)
  assert.equal('evil' in out, false)
})

test('only a builder may assign groups, and invalid lists are dropped', () => {
  const visitor = makeSocket({ id: 'u1', rank: Ranks.VISITOR })
  assert.equal(sanitizeEntityModify(visitor, appEntity('app1'), { id: 'app1', groups: ['lights'] }), null)
  const builder = makeSocket({ id: 'b1', rank: Ranks.BUILDER })
  const modify = groups => sanitizeEntityModify(builder, appEntity('app1'), { id: 'app1', groups })
  assert.deepEqual(modify([' lights ', 'lights', 'bar']).groups, ['lights', 'bar'])
  assert.deepEqual(modify([]).groups, [])
  const tooMany = Array.from({ length: 17 }, (_, i) => `g${i}`)
  for (const bad of [null, 'lights', [1], [''], ['$scene'], ['x'.repeat(33)], tooMany]) {
    assert.deepEqual(modify(bad), { id: 'app1' })
  }
})

test('unknown entity kind is refused', () => {
  const socket = makeSocket()
  const out = sanitizeEntityModify(socket, { isPlayer: false, isApp: false, data: { id: 'x' } }, { id: 'x' })
  assert.equal(out, null)
})

test('a client cannot set its own health (health is server-owned)', () => {
  const socket = makeSocket({ id: 'u1' })
  const out = sanitizeEntityModify(socket, playerEntity('u1'), { id: 'u1', health: 100, p: [1, 2, 3] })
  assert.ok(out)
  assert.equal('health' in out, false)
  assert.deepEqual(out.p, [1, 2, 3])
})

function playerWithEffect(id, effect, { server = false } = {}) {
  const entity = playerEntity(id)
  entity.data.effect = effect
  if (server) entity.serverEffect = effect
  return entity
}

test('a client cannot clear or replace an active server effect', () => {
  const socket = makeSocket({ id: 'u1' })
  const freeze = { freeze: true }
  for (const ef of [null, { emote: 'wave.glb' }]) {
    const out = sanitizeEntityModify(socket, playerWithEffect('u1', freeze, { server: true }), { id: 'u1', ef })
    assert.ok(out)
    assert.equal('ef' in out, false, `ef ${JSON.stringify(ef)} must be dropped`)
  }
})

test('a client may cancel a cancellable server effect, but not replace it', () => {
  const socket = makeSocket({ id: 'u1' })
  const sit = { anchorId: 'a1', cancellable: true }
  const cleared = sanitizeEntityModify(socket, playerWithEffect('u1', sit, { server: true }), { id: 'u1', ef: null })
  assert.equal(cleared.ef, null)
  const replaced = sanitizeEntityModify(socket, playerWithEffect('u1', sit, { server: true }), {
    id: 'u1',
    ef: { snare: 0 },
  })
  assert.equal('ef' in replaced, false)
})

test('client-applied effects still go through, and an ended server effect no longer blocks', () => {
  const socket = makeSocket({ id: 'u1' })
  const seat = { anchorId: 'a1', emote: 'sit.glb' }
  const set = sanitizeEntityModify(socket, playerWithEffect('u1', null), { id: 'u1', ef: seat })
  assert.deepEqual(set.ef, seat)
  const clear = sanitizeEntityModify(socket, playerWithEffect('u1', seat), { id: 'u1', ef: null })
  assert.equal(clear.ef, null)
  // server effect already replaced or ended: serverEffect is stale, the current effect is the client's
  const stale = playerWithEffect('u1', seat)
  stale.serverEffect = { freeze: true }
  assert.equal(sanitizeEntityModify(socket, stale, { id: 'u1', ef: null }).ef, null)
})
