/**
 * Server (Node) setup for the vendored GLTFLoader.
 *
 * The server only needs geometry, to build colliders, so:
 * - meshopt geometry is decoded (three's decoder is plain JS + wasm and runs in Node);
 * - KTX2 textures become empty textures (the server never draws, and it skips PNG/JPEG textures already);
 * - Draco geometry is not supported anywhere (see extras/draco.js), so a Draco model fails with a clear error.
 */

import { Texture } from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from './GLTFLoader.js'
import { dracoRefuser } from '../../extras/draco.js'

const ktx2Placeholder = {
  load(_url, onLoad) {
    onLoad(new Texture())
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
