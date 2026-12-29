import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import knex from 'knex'
import { loadSource } from './helpers/loadSource.js'

let ServerNetwork

before(async () => {
  ;({ ServerNetwork } = await loadSource(`export { ServerNetwork } from './src/core/systems/ServerNetwork.js'`))
})

async function makeServer(t) {
  const db = knex({ client: 'better-sqlite3', connection: { filename: ':memory:' }, useNullAsDefault: true })
  for (const name of ['blueprints', 'entities']) {
    await db.schema.createTable(name, table => {
      table.string('id').primary()
      table.text('data')
      table.string('createdAt')
      table.string('updatedAt')
    })
  }
  const apps = new Map()
  const blueprints = new Map()
  const entities = {
    items: apps,
    get: id => apps.get(id),
    remove: id => apps.delete(id),
    add(data) {
      const app = { isApp: true, data, modify: change => Object.assign(data, change) }
      apps.set(data.id, app)
      return app
    },
  }
  const world = { entities, blueprints: { get: id => blueprints.get(id), add: b => blueprints.set(b.id, b) } }
  const network = new ServerNetwork(world)
  network.init({ db })
  network.send = () => {}
  t.after(() => {
    clearInterval(network.socketIntervalId)
    clearTimeout(network.saveTimerId)
    return db.destroy()
  })
  const socket = { id: 'a', player: { data: { id: 'a' }, isBuilder: () => true } }
  network.sockets.set('a', socket)
  const saved = async id => {
    const row = await db('entities').where('id', id).first()
    return row && JSON.parse(row.data)
  }
  return { network, socket, apps, db, saved }
}

const lamp = (change = {}) => ({ id: 'lamp', type: 'app', blueprint: 'bp', position: [0, 0, 0], ...change })

test('F-D: stopping saves edits made since the last save, also those still queued', async t => {
  const { network, socket, db, saved } = await makeServer(t)
  network.enqueue(socket, 'onBlueprintAdded', { id: 'bp', version: 0 })
  network.enqueue(socket, 'onEntityAdded', lamp())
  network.enqueue(socket, 'onEntityModified', { id: 'lamp', position: [1, 2, 3] })
  assert.equal(await network.stop(), true)
  assert.deepEqual((await saved('lamp')).position, [1, 2, 3])
  assert.ok(await db('blueprints').where('id', 'bp').first())
})

test('F-D: stopping saves a held app at its last position and drops an unfinished upload', async t => {
  const { network, socket, saved } = await makeServer(t)
  network.enqueue(socket, 'onEntityAdded', lamp({ mover: 'a', position: [4, 5, 6] }))
  network.enqueue(socket, 'onEntityAdded', lamp({ id: 'unfinished', uploader: 'a' }))
  assert.equal(await network.stop(), true)
  assert.deepEqual((await saved('lamp')).position, [4, 5, 6])
  assert.equal((await saved('lamp')).mover, null)
  assert.equal(await saved('unfinished'), undefined)
})

test('F-E: a change made while its app is being written is saved when the server stops', async t => {
  const { network, socket, saved } = await makeServer(t)
  network.onEntityAdded(socket, lamp())
  const saving = network.save() // has read the lamp and is waiting for the database
  network.onEntityModified(socket, { id: 'lamp', position: [7, 8, 9] })
  assert.equal(await network.stop(), true)
  await saving
  assert.deepEqual((await saved('lamp')).position, [7, 8, 9])
})

test('F-E: a failed delete is reported, tried again and does not end the save loop', async t => {
  t.mock.method(console, 'error', () => {})
  const { network, socket, db, saved } = await makeServer(t)
  network.onEntityAdded(socket, lamp())
  await network.saveChanges()
  network.onEntityRemoved(socket, 'lamp')
  network.db = () => {
    throw new Error('database is away')
  }
  await network.save()
  assert.ok(network.saveTimerId, 'the next save is planned')
  assert.ok(network.dirtyApps.has('lamp'))
  network.db = db
  assert.equal(await network.stop(), true)
  assert.equal(await saved('lamp'), undefined)
})

test('stopping reports a failed save, and no edit is accepted after it', async t => {
  t.mock.method(console, 'error', () => {})
  const { network, socket, apps } = await makeServer(t)
  network.onEntityAdded(socket, lamp())
  network.db = () => {
    throw new Error('database is away')
  }
  assert.equal(await network.stop(), false)
  network.enqueue(socket, 'onEntityModified', { id: 'lamp', position: [1, 1, 1] })
  network.flush()
  assert.deepEqual(apps.get('lamp').data.position, [0, 0, 0])
})
