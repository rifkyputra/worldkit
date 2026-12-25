/**
 * Decoder files for compressed glTF (KTX2 textures and Draco geometry).
 *
 * The build copies them from three's examples into `decoders/` next to the client page, and the client loads them
 * page-relative, so a world served under a path (for example `/lounge/`) finds them too. Meshopt needs no files: its
 * decoder is plain JS bundled with the client. Pure module, also imported by the build scripts and tests.
 */

export const DECODERS_DIR = 'decoders'

export const DECODERS = {
  basis: {
    // KTX2Loader.setTranscoderPath()
    path: `./${DECODERS_DIR}/basis/`,
    from: 'basis',
    files: ['basis_transcoder.js', 'basis_transcoder.wasm'],
  },
  draco: {
    // DRACOLoader.setDecoderPath(); the glTF-only build, wasm variant (every WebGL browser has WebAssembly)
    path: `./${DECODERS_DIR}/draco/`,
    from: 'draco/gltf',
    files: ['draco_wasm_wrapper.js', 'draco_decoder.wasm'],
  },
}
