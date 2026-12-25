/**
 * Draco-compressed glTF is not supported: meshopt is the one geometry compression, and it works on the server too.
 *
 * - `declaresDraco()` lets the upload endpoint refuse a Draco model before it is stored.
 * - `dracoRefuser` stands in for three's DRACOLoader in the client and server glTF loaders, so a Draco model that is
 *   already stored in a world fails at once with `DRACO_UNSUPPORTED` (the app shows the crash block).
 *
 * Pure module, also imported by tests.
 */

export const DRACO_EXTENSION = 'KHR_draco_mesh_compression'

export const DRACO_UNSUPPORTED =
  'Draco-compressed models are not supported. Convert the model to meshopt with: ' +
  'npx @gltf-transform/cli meshopt in.glb out.glb'

export const dracoRefuser = {
  preload() {
    return this
  },
  decodeDracoFile(_buffer, _onLoad, _attributeIDs, _attributeTypes, _colorSpace, onError) {
    onError(new Error(DRACO_UNSUPPORTED))
  },
}

// glTF JSON larger than this is not checked (the upload size cap already bounds the whole file)
export const MAX_GLTF_JSON_BYTES = 32 * 1024 * 1024

const GLB_MAGIC = 0x46546c67 // 'glTF'
const GLB_CHUNK_JSON = 0x4e4f534a // 'JSON'
const GLB_HEADER_BYTES = 12
const GLB_CHUNK_HEADER_BYTES = 8

/**
 * True when a glTF file (GLB or JSON) names the Draco extension in `extensionsUsed` or `extensionsRequired`.
 * Reads only the GLB header and its JSON chunk. Never throws: garbage, truncated or oversized input returns false.
 *
 * @param {Uint8Array} bytes - the whole file (a Node Buffer works)
 */
export function declaresDraco(bytes) {
  try {
    const json = readGLTFJSON(bytes)
    if (!json || typeof json !== 'object') return false
    return [json.extensionsUsed, json.extensionsRequired].some(
      list => Array.isArray(list) && list.includes(DRACO_EXTENSION)
    )
  } catch {
    return false
  }
}

// Reads the glTF JSON the way three's GLTFLoader does, so a file that loads in three is checked the same way.
function readGLTFJSON(bytes) {
  if (!(bytes instanceof Uint8Array)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // decided by content, not by file extension
  if (bytes.byteLength >= 4 && view.getUint32(0, true) === GLB_MAGIC) {
    if (bytes.byteLength < GLB_HEADER_BYTES) return null
    const length = view.getUint32(8, true)
    let content = null
    let offset = GLB_HEADER_BYTES
    while (offset < length) {
      // three fails on a chunk that does not fit in the file, so such a file is not a model
      if (offset + GLB_CHUNK_HEADER_BYTES > bytes.byteLength) return null
      const chunkLength = view.getUint32(offset, true)
      const chunkType = view.getUint32(offset + 4, true)
      offset += GLB_CHUNK_HEADER_BYTES
      if (chunkType === GLB_CHUNK_JSON) {
        if (chunkLength > MAX_GLTF_JSON_BYTES || offset + chunkLength > bytes.byteLength) return null
        content = bytes.subarray(offset, offset + chunkLength) // three keeps the last JSON chunk
      }
      offset += chunkLength
    }
    return content && parseJSON(content)
  }
  if (bytes.byteLength > MAX_GLTF_JSON_BYTES) return null
  return parseJSON(bytes)
}

function parseJSON(bytes) {
  // same decoding as three: invalid UTF-8 becomes U+FFFD and a leading BOM is dropped
  return JSON.parse(new TextDecoder().decode(bytes))
}
