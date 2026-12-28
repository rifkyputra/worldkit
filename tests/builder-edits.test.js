import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { loadSource } from './helpers/loadSource.js'

let ServerNetwork, ClientBuilder

before(async () => {
  ;({ ServerNetwork, ClientBuilder } = await loadSource(`
    export { ServerNetwork } from './src/core/systems/ServerNetwork.js'
    export { ClientBuilder } from './src/core/systems/ClientBuilder.js'
  `))
})

function makeServer(t, apps) {
  const items = new Map()
  for (const data of apps) {
    items.set(data.id, {
      isApp: true,
      data: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], mover: null, uploader: null, ...data },
      modify(change) {
        Object.assign(this.data, change)
      },
    })
  }
  const add = data => {
    items.set(data.id, { isApp: true, data })
    return items.get(data.id)
  }
  const world = {
    entities: { items, add, get: id => items.get(id), remove: id => items.delete(id) },
    livekit: { clearModifiers() {} },
  }
  const network = new ServerNetwork(world)
  t.after(() => clearInterval(network.socketIntervalId))
  const sent = []
  network.send = (name, data) => sent.push([name, data])
  const player = { data: { id: 'a' }, isBuilder: () => true, destroy() {} }
  return { network, items, sent, socket: { id: 'a', player } }
}

test('disconnecting mid-drag releases the app at its last received position and saves it', t => {
  const { network, items, sent, socket } = makeServer(t, [
    { id: 'lamp', mover: 'a' },
    { id: 'other', mover: 'b' },
  ])
  // still queued when the socket closes, so it must be applied before the release
  network.enqueue(socket, 'onEntityModified', { id: 'lamp', position: [1, 2, 3] })
  network.onDisconnect(socket)
  network.flush()
  assert.equal(items.get('lamp').data.mover, null)
  assert.deepEqual(items.get('lamp').data.position, [1, 2, 3])
  assert.equal(items.get('other').data.mover, 'b', "another builder's drag is left alone")
  assert.ok(network.dirtyApps.has('lamp'))
  const [name, data] = sent.at(-1)
  assert.equal(name, 'entityModified')
  assert.equal(data.mover, null)
  assert.deepEqual(data.position, [1, 2, 3])
})

test('a pick-up still queued at disconnect does not leave the app stuck', t => {
  const { network, items, socket } = makeServer(t, [{ id: 'lamp' }])
  network.enqueue(socket, 'onEntityModified', { id: 'lamp', mover: 'a' })
  network.onDisconnect(socket)
  network.flush()
  assert.equal(items.get('lamp').data.mover, null)
})

test('disconnecting mid-upload removes the unfinished app', t => {
  const { network, items, sent, socket } = makeServer(t, [
    { id: 'new', uploader: 'a' },
    { id: 'other', uploader: 'b' },
  ])
  network.onDisconnect(socket)
  network.flush()
  assert.deepEqual([...items.keys()], ['other'])
  assert.deepEqual(sent, [['entityRemoved', 'new']])
})

test('undoing a move restores position, rotation and scale', () => {
  const sent = []
  const entity = { data: { position: [9, 9, 9], quaternion: [0, 1, 0, 0], scale: [3, 3, 3] }, build() {} }
  const before = { position: [1, 2, 3], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] }
  const builder = Object.assign(Object.create(ClientBuilder.prototype), {
    undos: [{ name: 'move-entity', entityId: 'lamp', ...before }],
    selected: null,
    world: { entities: { get: () => entity }, network: { send: (name, data) => sent.push([name, data]) } },
  })
  builder.undo()
  assert.deepEqual(entity.data, before)
  assert.deepEqual(sent, [['entityModified', { id: 'lamp', ...before }]])
})

test('groups on a new app are cleaned, or dropped when invalid', t => {
  const { network, items, socket } = makeServer(t, [])
  network.enqueue(socket, 'onEntityAdded', { id: 'a', groups: [' lights ', 'lights'] })
  network.enqueue(socket, 'onEntityAdded', { id: 'b', groups: ['$scene'] })
  network.enqueue(socket, 'onEntityAdded', { id: 'c' })
  network.flush()
  assert.deepEqual(items.get('a').data.groups, ['lights'])
  assert.equal('groups' in items.get('b').data, false)
  assert.equal('groups' in items.get('c').data, false)
})
