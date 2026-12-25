/**
 * Server (Node) setup for the vendored GLTFLoader.
 *
 * The server only needs geometry, to build colliders, so:
 * - meshopt geometry is decoded (three's decoder is plain JS + wasm and runs in Node);
 * - KTX2 textures become empty textures (the server never draws, and it skips PNG/JPEG textures already);
 * - Draco geometry is refused with a clear error: three's DRACOLoader needs Web Workers, which Node lacks.
 */

import { Texture } from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from './GLTFLoader.js'

export const DRACO_SERVER_ERROR =
  'Draco-compressed geometry cannot be decoded on the server, so this model has no server colliders and its ' +
  'script does not run on the server. Re-export it with meshopt (see docs/supported-files/models.md).'

const ktx2Placeholder = {
  load(_url, onLoad) {
    onLoad(new Texture())
  },
}

const dracoRefuser = {
  preload() {
    return this
  },
  decodeDracoFile(_buffer, _onLoad, _attributeIDs, _attributeTypes, _colorSpace, onError) {
    onError(new Error(DRACO_SERVER_ERROR))
  },
}

export function createServerGLTFLoader() {
  // mock globals to allow gltf loader to work in nodejs
  globalThis.self = { URL }
  globalThis.window = {}
  globalThis.document = {
    createElementNS: () => ({ style: {} }),
  }
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  loader.setKTX2Loader(ktx2Placeholder)
  loader.setDRACOLoader(dracoRefuser)
  return loader
}

/**
 * Parses a GLB. Rejects (instead of never settling) when parsing fails, with the asset url in the message.
 */
export function parseGLB(loader, arrayBuffer, url) {
  return new Promise((resolve, reject) => {
    const fail = err => reject(new Error(`Could not load ${url}: ${err?.message || err}`))
    try {
      loader.parse(arrayBuffer, '', resolve, fail)
    } catch (err) {
      fail(err)
    }
  })
}
