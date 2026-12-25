import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createServerGLTFLoader } from '../src/core/libs/gltfloader/serverGLTF.js'
import {
  declaresDraco,
  dracoRefuser,
  DRACO_EXTENSION,
  DRACO_UNSUPPORTED,
  MAX_GLTF_JSON_BYTES,
} from '../src/core/extras/draco.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixture = name => fs.readFileSync(path.join(root, name))

// draco-cube.glb = `gltf-transform draco`, meshopt-ktx2-cube.glb = `gltf-transform etc1s` then `gltf-transform meshopt`
const draco = fixture('tests/fixtures/draco-cube.glb')
const meshopt = fixture('tests/fixtures/meshopt-ktx2-cube.glb')
const plain = fixture('src/world/assets/crash-block.glb')

const json = obj => Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...obj }))

// a GLB with the given JSON chunk (padded to 4 bytes like the spec asks) and an optional BIN chunk
function glb(obj, { bin = null } = {}) {
  let text = Buffer.from(JSON.stringify(obj))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const chunks = [chunk(text, 0x4e4f534a)]
  if (bin) chunks.push(chunk(bin, 0x004e4942))
  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([header, body])
}
function chunk(data, type) {
  const head = Buffer.alloc(8)
  head.writeUInt32LE(data.length, 0)
  head.writeUInt32LE(type, 4)
  return Buffer.concat([head, data])
}

test('upload check: the Draco fixture is refused', () => {
  assert.equal(declaresDraco(draco), true)
})

test('upload check: meshopt and uncompressed GLBs pass', () => {
  assert.equal(declaresDraco(meshopt), false)
  assert.equal(declaresDraco(plain), false)
})

test('upload check: Draco in extensionsUsed only or extensionsRequired only is refused', () => {
  assert.equal(declaresDraco(glb({ asset: { version: '2.0' }, extensionsUsed: [DRACO_EXTENSION] })), true)
  assert.equal(declaresDraco(glb({ asset: { version: '2.0' }, extensionsRequired: [DRACO_EXTENSION] })), true)
  assert.equal(declaresDraco(glb({ asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression'] })), false)
})

test('upload check: .gltf JSON (also with a BOM) is checked like a GLB', () => {
  assert.equal(declaresDraco(json({ extensionsUsed: [DRACO_EXTENSION] })), true)
  assert.equal(
    declaresDraco(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), json({ extensionsRequired: [DRACO_EXTENSION] })])),
    true
  )
  assert.equal(declaresDraco(json({ extensionsUsed: ['KHR_texture_basisu'] })), false)
  // the name only counts in the extension lists
  assert.equal(declaresDraco(json({ nodes: [{ name: DRACO_EXTENSION }] })), false)
})

test('upload check: a later JSON chunk wins, like in three', () => {
  const file = glb({ asset: { version: '2.0' } }, { bin: Buffer.alloc(4) })
  const second = chunk(Buffer.from(JSON.stringify({ extensionsUsed: [DRACO_EXTENSION] }) + '  '), 0x4e4f534a)
  const both = Buffer.concat([file, second])
  both.writeUInt32LE(both.length, 8)
  assert.equal(declaresDraco(both), true)
})

test('upload check: truncated, garbage and empty input passes without throwing', () => {
  const inputs = [
    Buffer.alloc(0),
    Buffer.from('glTF'),
    draco.subarray(0, 11),
    draco.subarray(0, 19),
    draco.subarray(0, 100), // JSON chunk cut off
    Buffer.from('not a model at all'),
    Buffer.from('{"extensionsUsed": ["KHR_draco_mesh_compression"'), // broken JSON
    Buffer.from('null'),
    Buffer.from('[1,2,3]'),
    Buffer.from([0xff, 0xfe, 0x00, 0x01, 0x02]),
    null,
    'glTF',
  ]
  for (const input of inputs) assert.equal(declaresDraco(input), false, String(input?.length))
})

test('upload check: a GLB whose chunk lengths point past the file passes without throwing', () => {
  const bad = Buffer.from(draco)
  bad.writeUInt32LE(0xffffff00, 12) // JSON chunk length
  assert.equal(declaresDraco(bad), false)
  const huge = Buffer.from(draco)
  huge.writeUInt32LE(0xffffffff, 8) // total length: three reads past the end and fails, so this is not a model
  assert.equal(declaresDraco(huge), false)
})

test('upload check: oversized JSON is not parsed', () => {
  const big = glb({ asset: { version: '2.0' } })
  big.writeUInt32LE(MAX_GLTF_JSON_BYTES + 4, 12)
  assert.equal(declaresDraco(big), false)
  assert.equal(declaresDraco(Buffer.alloc(MAX_GLTF_JSON_BYTES + 1, 0x20)), false)
})

test('upload check: the message names the convert command', () => {
  assert.match(DRACO_UNSUPPORTED, /npx @gltf-transform\/cli meshopt in\.glb out\.glb/)
})

test('client: three loader with the Draco stand-in rejects a Draco model with the convert message', async () => {
  createServerGLTFLoader() // sets the browser globals three's loader needs in Node
  const loader = new GLTFLoader()
  loader.setDRACOLoader(dracoRefuser)
  const buffer = draco.buffer.slice(draco.byteOffset, draco.byteOffset + draco.byteLength)
  await assert.rejects(loader.parseAsync(buffer, ''), err => err.message === DRACO_UNSUPPORTED)
})
