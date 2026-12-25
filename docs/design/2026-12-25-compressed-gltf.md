# Compressed glTF: meshopt, KTX2 and Draco

Goal: world builders can upload glTF models compressed with meshopt, KTX2 (Basis Universal) textures or Draco, so
worlds download less and use less GPU memory, with every decoder served by the worldkit server itself.

Status: proposed (PERS-105, parent PERS-103). Branch `feat/compressed-gltf` from `main` @ 4e104e4.

## Problem

Tools such as gltf-transform shrink a typical model by 5 to 10 times, mostly by compressing its textures to KTX2 and
its geometry with meshopt. Today a compressed GLB fails to load in the browser and on the server, so builders have to
upload the large originals.

## Non-goals

Compressing uploads on the server, WebGPU, texture streaming, `BatchedMesh`, and any change to Stage instancing.

## Current behaviour

- `src/core/systems/ClientLoader.js:3` imports three's `GLTFLoader` and line 33 creates it. It never calls
  `setMeshoptDecoder`, `setKTX2Loader` or `setDRACOLoader`, so three throws for any model that requires one of these
  extensions.
- `src/core/systems/ServerLoader.js:5` uses the vendored copy `src/core/libs/gltfloader/GLTFLoader.js` (line 27). It
  has the same setters (lines 275, 282, 289) and throws when a decoder is missing (lines 1423, 1644, 1938).
  `ServerLoader.load()` calls `parse()` without an error callback (lines 112 and 131), so an error raised while
  parsing, such as a missing meshopt decoder, leaves the load promise pending forever instead of rejecting.
- The server already fails to load ordinary PNG and JPEG textures, because Node has no image decoder. It logs
  "Couldn't load texture" and keeps the geometry. The server only needs geometry, for colliders.
- `src/core/extras/geometryToPxMesh.js:57` copies `position.array` straight into the PhysX float heap. Meshopt
  files are almost always quantized (`KHR_mesh_quantization`), so their positions are normalized `Int16Array` data.
  Without a fix, colliders built from them would be garbage. The brief did not mention this; it is required for
  "colliders build from meshopt models".
- Built-in client files load page-relative (`./x`, see `src/core/World.js:231` and `src/client/public/index.html`),
  so a world can run under a path such as `/lounge/`.
- Uploads (`src/server/config.js:14`) already allow `glb`. A compressed model is still a `.glb`, so the allowlist
  needs no change. Decoder files are build output served from `build/public` by `@fastify/static`, never uploaded.

## Proposed change

1. **Decoder files.** A small pure module `src/core/extras/gltfDecoders.js` lists the decoder files to ship and the
   page-relative paths the client loads them from: `./decoders/basis/` (`basis_transcoder.js`, `.wasm`) and
   `./decoders/draco/` (`draco_wasm_wrapper.js`, `draco_decoder.wasm`, from three's glTF-only Draco build). A new
   `scripts/copy-decoders.mjs` copies them from `node_modules/three/examples/jsm/libs/` into the output.
   `scripts/build.mjs` calls it once, right after it empties `build/public` (into `build/public/decoders/`), and
   `scripts/build-client.mjs` calls it before it builds the library (into `build/decoders/`, next to `world-client.js`).
   Each script gets one short block, away from the esbuild options the bundle-split work changes.
2. **Client.** `ClientLoader` sets three's `MeshoptDecoder` (pure JS with embedded wasm, about 25 KB in the bundle),
   a `DRACOLoader` and a `KTX2Loader` pointed at those paths. `KTX2Loader.detectSupport()` needs the renderer, so it
   runs in `start()`, after `ClientGraphics.init()` and before any model loads. Both loaders fetch their files only
   when a model actually uses the extension (`DRACOLoader.preload()` runs in the Draco extension's constructor;
   `KTX2Loader.init()` runs on the first KTX2 texture). `destroy()` disposes them.
3. **Server.** A new `src/core/libs/gltfloader/serverGLTF.js` builds the vendored loader for Node:
   - sets the global stubs `ServerLoader` sets today, plus `MeshoptDecoder`;
   - sets a KTX2 stand-in that returns an empty `Texture`, because the server never draws textures; geometry loads
     as before;
   - sets a Draco stand-in that rejects with a clear message. Three's `DRACOLoader` needs Web Workers and Blob
     URLs, which Node lacks, and decoding in Node would need a new dependency (`draco3d`). So a Draco model renders
     in the browser, but on the server its load fails like any other failed model: the server logs
     `Could not load asset://<hash>.glb: Draco-compressed geometry cannot be decoded on the server ...`, the app
     shows the crash block there, so it has no server colliders and its script does not run on the server. The
     docs recommend meshopt;
   - `parseGLB()` wraps `parse()` in a promise with an error callback, which fixes the pending-forever loads.
4. **Colliders.** `geometryToPxMesh` gets its float positions from a small helper,
   `src/core/extras/float32Positions.js`, which returns the array untouched when it is already plain `Float32Array`
   data and otherwise reads each vertex with `getX/getY/getZ` (this handles quantized, normalized and interleaved
   attributes). It replaces the existing interleaved-only branch.
5. **Docs.** `docs/supported-files/models.md` lists the supported compression and gets an "Optimizing models"
   section with tested commands. It recommends `gltf-transform etc1s` (textures, needs KTX-Software) then
   `gltf-transform meshopt` (geometry), and warns against `gltf-transform optimize` with default options, which in
   testing deleted empty nodes (snap points, markers), joined meshes and merged materials that share settings but not
   names, all of which scripts can look up by name. It also explains that quantization moves part of a mesh's size
   and offset into its node's scale and position.

## Alternatives considered

- Load decoders from a CDN (three's examples default to gstatic or jsDelivr). Rejected: worldkit must be
  self-hostable and never load code from a third party.
- Add `draco3d` so the server decodes Draco. It is a new dependency for a format with a better alternative.
  Left as an open decision for Rifky.
- Copy the whole `libs/draco` folder. It is 3.6 MB, mostly the encoder, which a viewer never needs.
- Bundle the KTX2 transcoder into the main JS. Rejected: it would download for every visitor, even in worlds
  without KTX2 models.

## Affected parts

`src/core/systems/ClientLoader.js`, `src/core/systems/ServerLoader.js`, new `src/core/libs/gltfloader/serverGLTF.js`,
new `src/core/extras/gltfDecoders.js`, new `src/core/extras/float32Positions.js`, `src/core/extras/geometryToPxMesh.js`
(outside the brief's file list, owned by no other worker), new `scripts/copy-decoders.mjs`, one block each in
`scripts/build.mjs` and `scripts/build-client.mjs` (also edited by the bundle-split worker),
`docs/supported-files/models.md`, new `tests/compressed-gltf.test.js` and fixtures in `tests/fixtures/`.

## Risks and rollback

Uncompressed models load exactly as before: the decoders are only used when a file requires them, and the collider
helper returns float arrays untouched. A model that never finished loading on the server now rejects and shows the
crash block, which is the existing behaviour for failed loads. The build output grows by about 0.8 MB of decoder
files that are fetched only on demand. Rollback: revert the commits.

## Acceptance criteria

- A meshopt, a KTX2 and a Draco GLB each render in the browser.
- On the server a meshopt model (with or without KTX2 textures) loads with correct geometry and colliders; a Draco
  model fails with one clear log line and no hang or process crash.
- `GET ./decoders/basis/basis_transcoder.wasm` and `./decoders/draco/draco_decoder.wasm` return `application/wasm`
  from the worldkit server, also when the world is served under a path.
- The decoder files are only requested when a model uses that extension.

## Test plan

Node (`tests/compressed-gltf.test.js`): load a committed meshopt + KTX2 fixture (a few KB, made with the documented
commands) through the server loader and check node names, geometry and dequantized extents; check a Draco fixture
rejects with the clear message; test the float-positions helper on float, quantized and interleaved attributes; check
every listed decoder file exists in three and is copied by the copy step. Then `npm test`, `npm run build`,
`npm run lint`, start the built server and `curl` the decoder files, directly and through a local path-prefix proxy.
The browser e2e (`tests/e2e/smoke.mjs`) needs `agent-browser`, which is not installed on the build machine.

## Implementation steps

1. Decoder list, copy script, build hooks and their test.
2. Client loader wiring.
3. Server loader module, collider helper, fixtures and tests.
4. Docs and proof.
