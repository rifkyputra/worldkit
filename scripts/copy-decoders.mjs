import fs from 'fs-extra'
import path from 'path'
import { fileURLToPath } from 'url'
import { DECODERS, DECODERS_DIR } from '../src/core/extras/gltfDecoders.js'

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../')
const threeLibsDir = path.join(rootDir, 'node_modules/three/examples/jsm/libs')

/**
 * Copies the KTX2 and Draco decoder files into `<outDir>/decoders/` so the server serves them itself (no CDN).
 * Returns the copied destination paths.
 */
export async function copyDecoders(outDir) {
  const copied = []
  for (const [name, decoder] of Object.entries(DECODERS)) {
    for (const file of decoder.files) {
      const dest = path.join(outDir, DECODERS_DIR, name, file)
      await fs.copy(path.join(threeLibsDir, decoder.from, file), dest)
      copied.push(dest)
    }
  }
  return copied
}
