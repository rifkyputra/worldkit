import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as esbuild from 'esbuild'

// The systems use extensionless imports, so bundle them before loading them in Node.
let dir, Entities

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wk-entity-removal-'))
  const outfile = join(dir, 'Entities.mjs')
  await esbuild.build({
    entryPoints: ['src/core/systems/Entities.js'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    banner: {
      js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);",
    },
    loader: { '.js': 'jsx' },
    jsx: 'automatic',
    logLevel: 'error',
  })
  ;({ Entities } = await import(pathToFileURL(outfile)))
})

after(() => rm(dir, { recursive: true, force: true }))

function makeApp(world, data) {
  return {
    isApp: true,
    destroyed: false,
    unbuildCalls: 0,
    world,
    data: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], mover: null, uploader: null, ...data },
    modify(change) {
      Object.assign(this.data, change)
    },
    unbuild() {
      this.unbuildCalls++
    },
    destroy(local) {
      if (this.destroyed) return
      this.destroyed = true
      this.unbuild()
      this.world.entities.remove(this.data.id)
      if (local) {
        this.world.network.send('entityRemoved', this.data.id)
      }
    },
  }
}

function makeWorld() {
  const world = {
    events: { emit() {} },
    network: { id: 'server', isServer: true, isClient: false, send() {} },
  }
  const entities = new Entities(world)
  world.entities = entities
  return { world, entities }
}

test('direct app destruction records one removal and emits one removed event', () => {
  const { world, entities } = makeWorld()
  const app = makeApp(world, { id: 'lamp' })
  entities.items.set(app.data.id, app)

  const removedEvents = []
  entities.on('removed', entity => removedEvents.push(entity.data.id))

  app.destroy(true)

  assert.deepEqual(removedEvents, ['lamp'])
  assert.deepEqual(entities.removed, ['lamp'])
  assert.equal(entities.items.has('lamp'), false)
  assert.equal(app.unbuildCalls, 1)
})

test('disconnect cleanup removes an unfinished app once with the real collection', () => {
  const { world, entities } = makeWorld()
  const sent = []
  world.network.send = (name, data) => sent.push([name, data])

  const unfinished = makeApp(world, { id: 'new', uploader: 'a' })
  const other = makeApp(world, { id: 'other', uploader: 'b' })
  entities.items.set(unfinished.data.id, unfinished)
  entities.items.set(other.data.id, other)

  const removedEvents = []
  entities.on('removed', entity => removedEvents.push(entity.data.id))

  // mirrors ServerNetwork.onReleaseEdits for a disconnecting uploader
  world.entities.remove(unfinished.data.id)
  world.network.send('entityRemoved', unfinished.data.id)

  assert.deepEqual(removedEvents, ['new'])
  assert.deepEqual(entities.removed, ['new'])
  assert.deepEqual([...entities.items.keys()], ['other'])
  assert.equal(unfinished.unbuildCalls, 1)
  assert.deepEqual(sent, [['entityRemoved', 'new']])
})
