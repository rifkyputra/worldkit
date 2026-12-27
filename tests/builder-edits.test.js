import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as esbuild from 'esbuild'
import Knex from 'knex'

// The systems use extensionless imports, so bundle them before loading them in Node.
let dir, ServerNetwork, ClientBuilder

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wk-builder-edits-'))
  const load = async name => {
    const outfile = join(dir, `${name}.mjs`)
    await esbuild.build({
      entryPoints: [`src/core/systems/${name}.js`],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      // bundled CommonJS packages still call require() for Node built-ins
      banner: {
        js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);",
      },
      loader: { '.js': 'jsx' },
      jsx: 'automatic',
      logLevel: 'error',
    })
    return (await import(pathToFileURL(outfile)))[name]
  }
  ;[ServerNetwork, ClientBuilder] = await Promise.all([load('ServerNetwork'), load('ClientBuilder')])
})

after(() => rm(dir, { recursive: true, force: true }))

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
  const world = {
    entities: { items, get: id => items.get(id), remove: id => items.delete(id) },
    livekit: { clearModifiers() {} },
  }
  const network = new ServerNetwork(world)
  t.after(() => {
    clearInterval(network.socketIntervalId)
    clearTimeout(network.saveTimerId)
  })
  const sent = []
  network.send = (name, data) => sent.push([name, data])
  const player = { data: { id: 'a' }, isBuilder: () => true, destroy() {} }
  return { network, items, sent, socket: { id: 'a', player } }
}

test('saving an app keeps its live state out of SQLite and reloads it with empty state', async t => {
  const db = Knex({ client: 'better-sqlite3', connection: { filename: ':memory:' }, useNullAsDefault: true })
  t.after(() => db.destroy())
  await db.schema.createTable('config', table => {
    table.string('key').primary()
    table.text('value')
  })
  for (const name of ['blueprints', 'entities']) {
    await db.schema.createTable(name, table => {
      table.string('id').primary()
      table.text('data')
      table.timestamp('createdAt')
      table.timestamp('updatedAt')
    })
  }

  const { network, items } = makeServer(t, [
    { id: 'lamp', blueprint: 'light', position: [1, 2, 3], state: { probe: 'EPHEMERAL' } },
  ])
  network.init({ db })
  const live = structuredClone(items.get('lamp').data)
  network.dirtyApps.add('lamp')
  await network.save()

  // start() replaces state, so inspect the stored row before hydrating it.
  const row = await db('entities').where('id', 'lamp').first()
  assert.deepEqual(JSON.parse(row.data), { ...live, state: null })
  assert.deepEqual(items.get('lamp').data, live)

  const { network: fresh } = makeServer(t, [])
  fresh.init({ db })
  fresh.world.settings = { deserialize() {}, setHasAdminCode() {}, on() {} }
  const loaded = []
  fresh.world.entities.add = data => loaded.push(data)
  await fresh.start()
  assert.deepEqual(loaded, [{ ...live, state: {} }])
})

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
