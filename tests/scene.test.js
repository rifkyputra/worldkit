import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import Knex from 'knex'
import { createHash } from 'node:crypto'
import { syncSceneHyp, SCENE_ID } from '../src/server/scene.js'

function makeHyp(blueprint, files) {
  const assets = files.map(f => ({ type: f.type, url: f.url, size: f.bytes.length, mime: 'application/octet-stream' }))
  const header = Buffer.from(JSON.stringify({ blueprint, assets }))
  const size = Buffer.alloc(4)
  size.writeUInt32LE(header.length, 0)
  return Buffer.concat([size, header, ...files.map(f => f.bytes)])
}

// the name asset storage gives a file: `<sha256 of its bytes>.<ext>`
const stored = f => `${createHash('sha256').update(f.bytes).digest('hex')}.${f.url.split('.').pop()}`

const dbs = []
after(() => Promise.all(dbs.map(db => db.destroy())))

async function makeDb() {
  const db = Knex({ client: 'better-sqlite3', connection: { filename: ':memory:' }, useNullAsDefault: true })
  dbs.push(db)
  await db.schema.createTable('config', t => { t.string('key').primary(); t.text('value') })
  await db.schema.createTable('blueprints', t => { t.string('id').primary(); t.text('data'); t.string('createdAt'); t.string('updatedAt') })
  await db.schema.createTable('entities', t => { t.string('id').primary(); t.text('data'); t.string('createdAt'); t.string('updatedAt') })
  return db
}

function fakeAssets() {
  const uploaded = []
  return { uploaded, upload: async file => uploaded.push({ name: file.name, size: file.size }) }
}

const glb = { type: 'model', url: 'asset://aaa.glb', bytes: Buffer.from('model-bytes') }
const js = { type: 'script', url: 'asset://bbb.js', bytes: Buffer.from('app.add(app.create("sky"))') }
const hypV1 = makeHyp({ id: 'x', name: 'Island', model: glb.url, script: js.url, props: {} }, [glb, js])

test('installs a fresh scene: blueprint, entity, assets and hash', async () => {
  const db = await makeDb()
  const assets = fakeAssets()
  const r = await syncSceneHyp({ db, assets, buffer: hypV1, uuid: () => 'e1' })
  assert.equal(r.changed, true)
  assert.equal(r.version, 0)
  const bp = JSON.parse((await db('blueprints').where('id', SCENE_ID).first()).data)
  assert.equal(bp.id, SCENE_ID)
  assert.equal(bp.name, 'Island')
  assert.equal(bp.model, `asset://${stored(glb)}`)
  assert.equal(bp.scene, true)
  assert.equal(bp.preload, true)
  assert.deepEqual(assets.uploaded.map(a => a.name), ['aaa.glb', 'bbb.js'])
  const ents = await db('entities')
  assert.equal(ents.length, 1)
  assert.equal(JSON.parse(ents[0].data).blueprint, SCENE_ID)
})

test('unchanged file is a no-op (in-world edits survive restarts)', async () => {
  const db = await makeDb()
  const assets = fakeAssets()
  await syncSceneHyp({ db, assets, buffer: hypV1, uuid: () => 'e1' })
  await db('blueprints').where('id', SCENE_ID).update({ data: JSON.stringify({ id: SCENE_ID, version: 5, name: 'edited' }) })
  const r = await syncSceneHyp({ db, assets, buffer: hypV1, uuid: () => 'e2' })
  assert.equal(r.changed, false)
  assert.equal(JSON.parse((await db('blueprints').where('id', SCENE_ID).first()).data).name, 'edited')
  assert.equal(assets.uploaded.length, 2)
})

test('changed file replaces the existing scene, bumps version, keeps one entity', async () => {
  const db = await makeDb()
  const assets = fakeAssets()
  await syncSceneHyp({ db, assets, buffer: hypV1, uuid: () => 'e1' })
  await db('blueprints').where('id', SCENE_ID).update({ data: JSON.stringify({ id: SCENE_ID, version: 7 }) })
  const glb2 = { type: 'model', url: 'asset://ccc.glb', bytes: Buffer.from('model-v2') }
  const hypV2 = makeHyp({ id: 'x', name: 'Island v2', model: glb2.url, props: {} }, [glb2])
  const r = await syncSceneHyp({ db, assets, buffer: hypV2, uuid: () => 'e2' })
  assert.equal(r.changed, true)
  assert.equal(r.version, 8)
  const bp = JSON.parse((await db('blueprints').where('id', SCENE_ID).first()).data)
  assert.equal(bp.model, `asset://${stored(glb2)}`)
  assert.equal((await db('entities')).length, 1)
})

test('asset names that are not the content hash are rewritten to the stored name', async () => {
  const db = await makeDb()
  const assets = fakeAssets()
  const hyp = makeHyp({ id: 'x', name: 'Island', model: glb.url, script: js.url, props: { sky: { url: glb.url } } }, [glb, js])
  await syncSceneHyp({ db, assets, buffer: hyp, uuid: () => 'e1' })
  const bp = JSON.parse((await db('blueprints').where('id', SCENE_ID).first()).data)
  assert.equal(bp.model, `asset://${stored(glb)}`)
  assert.equal(bp.script, `asset://${stored(js)}`)
  assert.equal(bp.props.sky.url, `asset://${stored(glb)}`)
})

test('asset names that already are the content hash are kept', async () => {
  const db = await makeDb()
  const bytes = Buffer.from('hashed-model')
  const url = `asset://${createHash('sha256').update(bytes).digest('hex')}.glb`
  const hyp = makeHyp({ id: 'x', name: 'Island', model: url, props: {} }, [{ type: 'model', url, bytes }])
  await syncSceneHyp({ db, assets: fakeAssets(), buffer: hyp, uuid: () => 'e1' })
  assert.equal(JSON.parse((await db('blueprints').where('id', SCENE_ID).first()).data).model, url)
})
