import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Knex from 'knex'
import { mergeSettings, parseSpawn } from '../src/server/worldConfig.js'

const run = promisify(execFile)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const script = path.join(root, 'scripts/world-config.mjs')

test('parseSpawn validates and normalizes', () => {
  assert.deepEqual(parseSpawn({ position: [1, 2, 3], quaternion: [0, 0, 0, 2] }), {
    position: [1, 2, 3],
    quaternion: [0, 0, 0, 1],
  })
  assert.throws(() => parseSpawn({ position: [1, 2], quaternion: [0, 0, 0, 1] }), /position/)
  assert.throws(() => parseSpawn({ position: [1, 2, 'x'], quaternion: [0, 0, 0, 1] }), /position/)
  assert.throws(() => parseSpawn({ position: [1, 2, 3], quaternion: [0, 0, 0, 0] }), /zero/)
  assert.throws(() => parseSpawn(null), /position/)
})

test('mergeSettings merges valid keys and rejects the whole patch otherwise', () => {
  assert.deepEqual(mergeSettings({ title: 'a', ao: true }, { title: 'b', playerLimit: 20 }), {
    title: 'b',
    ao: true,
    playerLimit: 20,
  })
  assert.throws(() => mergeSettings({}, { title: 'b', set: 1 }), /set \(unknown key\)/)
  assert.throws(() => mergeSettings({}, { playerLimit: -1 }), /playerLimit \(invalid value\)/)
  assert.throws(() => mergeSettings({}, [1]), /object/)
})

// end to end against a temp sqlite world
const worldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-config-'))
const db = Knex({ client: 'better-sqlite3', connection: { filename: path.join(worldDir, 'db.sqlite') }, useNullAsDefault: true })
await db.schema.createTable('config', t => {
  t.string('key').primary()
  t.text('value')
})
await db('config').insert({ key: 'settings', value: JSON.stringify({ title: null, ao: true }) })
after(async () => {
  await db.destroy()
  fs.rmSync(worldDir, { recursive: true, force: true })
})

const cli = (args, env = {}) =>
  run(process.execPath, [script, ...args], { cwd: root, env: { ...process.env, WORLD: worldDir, PORT: '1', DB_URI: '', ...env } })

test('cli: set and get spawn and settings', async () => {
  await cli(['set', 'spawn', '{"position":[9,1.3,8],"quaternion":[0,0.4,0,0.9165]}'])
  await cli(['set', 'settings', '{"title":"Lounge","playerLimit":20}'])
  const { stdout } = await cli(['get'])
  const out = JSON.parse(stdout)
  assert.deepEqual(out.spawn.position, [9, 1.3, 8])
  assert.deepEqual(out.settings, { title: 'Lounge', ao: true, playerLimit: 20 })
})

test('cli: invalid input exits non-zero and writes nothing', async () => {
  const before = await db('config').where('key', 'settings').first()
  await assert.rejects(cli(['set', 'settings', '{"hasAdminCode":false}']), err => err.code === 2)
  await assert.rejects(cli(['set', 'spawn', '{"position":[0,0]}']), err => err.code === 2)
  assert.deepEqual(await db('config').where('key', 'settings').first(), before)
})

test('cli: refuses to write while a server answers on PORT, unless --force', async () => {
  const server = http.createServer((req, res) => res.end('ok'))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const PORT = String(server.address().port)
  try {
    await assert.rejects(cli(['set', 'settings', '{"title":"x"}'], { PORT }), err => err.code === 3)
    await cli(['set', 'settings', '{"title":"forced"}', '--force'], { PORT })
    const { stdout } = await cli(['get', 'settings'], { PORT })
    assert.equal(JSON.parse(stdout).title, 'forced')
  } finally {
    server.close()
  }
})

test('cli: @file is read relative to the folder the command was typed in (INIT_CWD)', async () => {
  fs.writeFileSync(path.join(worldDir, 'patch.json'), '{"title":"From file"}')
  await cli(['set', 'settings', '@patch.json'], { INIT_CWD: worldDir })
  const { stdout } = await cli(['get', 'settings'])
  assert.equal(JSON.parse(stdout).title, 'From file')
})
