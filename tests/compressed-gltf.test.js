import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { createServerGLTFLoader, parseGLB } from '../src/core/libs/gltfloader/serverGLTF.js'
import { DRACO_UNSUPPORTED } from '../src/core/extras/draco.js'
import { float32Positions } from '../src/core/extras/float32Positions.js'
import { DECODERS, DECODERS_DIR } from '../src/core/extras/gltfDecoders.js'
import { copyDecoders } from '../scripts/copy-decoders.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// Fixtures: an 8x8-textured cube "Block" (collider), its copy "BlockCopy", empties "SnapA" and "Marker".
// meshopt-ktx2-cube.glb = `gltf-transform etc1s` then `gltf-transform meshopt`; draco-cube.glb = `gltf-transform draco`.
function readGLB(file) {
  const b = fs.readFileSync(path.join(root, file))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}

test('server: a meshopt + KTX2 model loads with node names, geometry and a texture placeholder', async () => {
  const glb = await parseGLB(createServerGLTFLoader(), readGLB('tests/fixtures/meshopt-ktx2-cube.glb'), 'fixture')
  const names = []
  glb.scene.traverse(o => names.push(o.name))
  for (const name of ['Root', 'Block', 'BlockCopy', 'SnapA', 'Marker']) assert.ok(names.includes(name), name)
  const block = glb.scene.getObjectByName('Block')
  assert.ok(block.isMesh)
  assert.equal(block.userData.node, 'collider')
  assert.equal(block.geometry.index.count, 36)
  const position = block.geometry.attributes.position
  assert.equal(position.count, 24)
  assert.ok(position.normalized, 'meshopt output is quantized')
  assert.ok(block.material.map?.isTexture, 'KTX2 texture becomes an empty texture on the server')
  assert.equal(glb.scene.getObjectByName('BlockCopy').material.name, 'RedB')
})

test('server: colliders get the dequantized size of a meshopt mesh', async () => {
  const glb = await parseGLB(createServerGLTFLoader(), readGLB('tests/fixtures/meshopt-ktx2-cube.glb'), 'fixture')
  const block = glb.scene.getObjectByName('Block')
  const floats = float32Positions(block.geometry.attributes.position)
  assert.ok(floats instanceof Float32Array)
  assert.equal(floats.length, 24 * 3)
  // PhysX gets these points plus the node scale (Collider uses the world scale), so the cube must be 1 unit wide
  const scale = block.scale.x
  const xs = Array.from(floats.filter((_, i) => i % 3 === 0), x => x * scale)
  assert.ok(Math.abs(Math.min(...xs) + 0.5) < 1e-3, `min x ${Math.min(...xs)}`)
  assert.ok(Math.abs(Math.max(...xs) - 0.5) < 1e-3, `max x ${Math.max(...xs)}`)
})

test('server: a stored Draco model rejects with the convert message instead of hanging', async () => {
  const load = parseGLB(createServerGLTFLoader(), readGLB('tests/fixtures/draco-cube.glb'), 'asset://draco-cube.glb')
  await assert.rejects(load, err => {
    assert.ok(err.message.startsWith('Could not load asset://draco-cube.glb: '), err.message)
    assert.ok(err.message.includes(DRACO_UNSUPPORTED), err.message)
    return true
  })
})

test('server: an uncompressed built-in model still loads', async () => {
  const glb = await parseGLB(createServerGLTFLoader(), readGLB('src/world/assets/crash-block.glb'), 'crash-block')
  let meshes = 0
  glb.scene.traverse(o => o.isMesh && meshes++)
  assert.ok(meshes > 0)
})

test('server: a broken file rejects', async () => {
  const bytes = new TextEncoder().encode('{"asset":{"version":"1.0"}}')
  await assert.rejects(parseGLB(createServerGLTFLoader(), bytes.buffer, 'bad.glb'), /Could not load bad\.glb/)
})

test('float32Positions: plain float positions are passed through untouched', () => {
  const array = new Float32Array([0, 1, 2, 3, 4, 5])
  assert.equal(float32Positions(new THREE.BufferAttribute(array, 3)), array)
})

test('float32Positions: normalized int16 positions are dequantized', () => {
  const attr = new THREE.BufferAttribute(new Int16Array([32767, -32767, 0, 16384, 0, -16384]), 3, true)
  const out = float32Positions(attr)
  assert.ok(out instanceof Float32Array)
  const expected = [1, -1, 0, 0.5, 0, -0.5]
  expected.forEach((v, i) => assert.ok(Math.abs(out[i] - v) < 1e-4, `${i}: ${out[i]}`))
})

test('float32Positions: interleaved positions are packed', () => {
  // xyz + one extra float per vertex
  const buffer = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 9, 4, 5, 6, 9]), 4)
  const attr = new THREE.InterleavedBufferAttribute(buffer, 3, 0)
  assert.deepEqual(Array.from(float32Positions(attr)), [1, 2, 3, 4, 5, 6])
})

test('decoders: only KTX2 (basis) is shipped, there is no Draco decoder', () => {
  assert.deepEqual(Object.keys(DECODERS), ['basis'])
})

test('decoders: paths are page-relative and match the copied folders', () => {
  for (const [name, decoder] of Object.entries(DECODERS)) {
    assert.equal(decoder.path, `./${DECODERS_DIR}/${name}/`)
  }
})

test('decoders: every listed file exists in three and is copied to <out>/decoders', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'worldkit-decoders-'))
  try {
    const copied = await copyDecoders(out)
    const expected = Object.entries(DECODERS).flatMap(([name, d]) =>
      d.files.map(file => path.join(out, DECODERS_DIR, name, file))
    )
    assert.deepEqual(copied, expected)
    for (const file of expected) assert.ok(fs.statSync(file).size > 0, file)
  } finally {
    fs.rmSync(out, { recursive: true, force: true })
  }
})
