# Remove Draco support

Goal: worldkit supports one geometry compression, meshopt, on the server and in the browser, and refuses a
Draco-compressed model at upload with a message that tells the builder how to convert it.

Status: proposed (PERS-110). Branch `feat/remove-draco` from `main` @ 987433d. This supersedes the Draco part of
`2026-12-25-compressed-gltf.md`; its meshopt and KTX2 parts stay as they are.

## Problem

PR #14 made Draco models render in the browser, but the server cannot decode them. On the server such a model has no
colliders and its script does not run, while visitors still see it. A model that half-works is a trap for builders.
Meshopt covers the same need, works on both sides, and one gltf-transform command converts a Draco file to meshopt.

## Non-goals

Decoding Draco anywhere, converting uploads on the server, migrating Draco models already stored in a world, and the
script editor upload bug (PERS-109: refused `.js` uploads are silent). Other kinds of refused uploads stay silent.

## Current behaviour

- `src/core/extras/gltfDecoders.js:18-23` lists the Draco decoder files; `scripts/copy-decoders.mjs` copies every
  entry into `decoders/` (called from `scripts/build.mjs:19` and `scripts/build-client.mjs:48`).
- `src/core/systems/ClientLoader.js:5,57,60,386` imports three's `DRACOLoader`, points it at `./decoders/draco/`,
  hands it to the `GLTFLoader` and disposes it.
- `src/core/libs/gltfloader/serverGLTF.js:14-31,43` gives the server loader a Draco stand-in that rejects with
  `DRACO_SERVER_ERROR`, so a Draco model fails on the server with a clear message instead of hanging.
- `src/server/index.js:151-187` (`POST /api/upload`) checks the extension allowlist (line 161, `glb`, `gltf`,
  `vrm` and `hyp` are allowed), the rank, and the size cap, then stores the file. It never looks inside a model.
- `src/core/systems/ClientNetwork.js:54-76` (`upload`) ignores the response, so every refusal is silent.
- `.hyp` imports (`src/core/systems/ClientBuilder.js:1064`, `importApp` in `src/core/extras/appTools.js:80`)
  unpack the file in the browser and upload each embedded asset through `upload()` on its own, so the server
  never sees a `.hyp` from this path.
- Without any Draco loader, three throws `No DRACOLoader instance provided.` for a file that lists the extension,
  which the loaders turn into a rejected load and the app shows the crash block. The message does not help a builder.

## Proposed change

1. **One Draco module.** A new pure module `src/core/extras/draco.js` holds:
   - `DRACO_UNSUPPORTED`, the one message used everywhere: Draco is not supported, convert with
     `npx @gltf-transform/cli meshopt in.glb out.glb`;
   - `dracoRefuser`, a stand-in with the two methods the glTF loaders call (`preload`, `decodeDracoFile`), which
     fails the load with that message;
   - `declaresDraco(bytes)`, which reads only the GLB header and the JSON chunk (or the whole file when it is JSON,
     as three also accepts JSON in any file), with a size limit on the JSON, and returns true when
     `extensionsUsed` or `extensionsRequired` names `KHR_draco_mesh_compression`. It never throws. Garbage,
     truncated or oversized input returns false, so it is passed on and stored exactly as today.
2. **Client loader.** `ClientLoader` drops `DRACOLoader` and sets `dracoRefuser` instead, so a Draco model already
   stored in a world fails at once with the clear message and shows the crash block.
3. **Decoder files.** The `draco` entry leaves `gltfDecoders.js`, so the build no longer copies Draco files and
   `/decoders/draco/` is gone. KTX2 and meshopt stay exactly as they are.
4. **Server loader.** `serverGLTF.js` uses the shared `dracoRefuser`, so a stored Draco model fails as before,
   with the new message.
5. **Upload check.** `POST /api/upload` runs `declaresDraco` on the buffer it already holds (the multipart cap bounds
   it) for `glb`, `gltf` and `vrm`, and answers `415 { error: DRACO_UNSUPPORTED }` before storing anything.
   `.hyp` files are not unpacked on the server: the browser uploads their models one by one, which the check covers.
   A `.hyp` uploaded on its own (for example as a file prop) is only stored; when its app is imported later, its
   models go through the same check.
6. **Client message.** `upload()` reads the response. When the server refuses a model file (`glb`, `gltf`, `vrm`),
   it posts the server's message as a chat notice (the way the builder already reports "File size too large") and
   throws, so the caller does not tell other clients about a model the server does not have. Refusals of other
   file kinds keep today's silent behaviour until PERS-109 decides how scripts upload. The two drop paths that
   spawn a placeholder app before uploading (`addModel`, placing a dropped VRM) remove it again on refusal, and the
   `.hyp` path, which already removes its app, now also removes it for other clients.
7. **Docs and changelog.** `docs/supported-files/models.md` names meshopt as the supported geometry compression,
   says Draco is refused, and shows the convert command and the Blender path. A CHANGELOG line goes under
   `[Unreleased]`.

## Alternatives considered

- Decode Draco on the server with `draco3d`. A new dependency for a format with a better alternative; Rifky chose
  to remove Draco instead on 2026-12-25.
- Keep the Draco decoder for models already stored in a world. That keeps the half-working state alive.
- Make `upload()` throw for every refused file. That also changes the script editor flow, which is PERS-109.
- Refuse any GLB the check cannot read. Safer in theory, but it adds a new refusal for files that upload today, and
  a file the check cannot read is also one three cannot load as Draco.

## Affected parts

New `src/core/extras/draco.js`; `src/core/extras/gltfDecoders.js`, `src/core/systems/ClientLoader.js`,
`src/core/libs/gltfloader/serverGLTF.js`, `src/core/systems/ServerLoader.js` (comment), `src/server/index.js`,
`src/core/systems/ClientNetwork.js`, `src/core/systems/ClientBuilder.js`, comments in the build scripts,
`docs/supported-files/models.md`, `CHANGELOG.md`, `tests/compressed-gltf.test.js` and a new `tests/draco.test.js`.

## Risks and rollback

This changes behaviour on purpose: a Draco model no longer renders in the browser. Worlds that stored one since #14
(merged today) now show the crash block for it in the browser too, with a message that says how to convert it.
The upload check only reads the JSON of model files that are already in memory, so it adds no new exposure. If
the check misses a file (oversized JSON), the model fails to load on both sides, like any broken file. Rollback:
revert the commits.

## Acceptance criteria

- Uploading a Draco GLB, glTF or VRM as a builder returns 415 with the message that names the convert command, and
  nothing is stored.
- A meshopt GLB and an uncompressed GLB still upload.
- The builder sees the refusal message in the browser, and the placeholder app disappears.
- A stored Draco model fails on the server and in the browser with the clear message, no hang, no crash.
- `/decoders/draco/` is gone from the build; `/decoders/basis/` still serves.

## Test plan

Node unit tests (`tests/draco.test.js`): `declaresDraco` on the Draco fixture, a meshopt fixture, an uncompressed
GLB, `.gltf` JSON with the extension in `extensionsUsed` only and in `extensionsRequired` only, and truncated,
garbage, empty and oversized input, which all return false without throwing. The server loader test keeps checking
that the Draco fixture rejects with the message. The decoder test checks there is no Draco entry. Then `npm test`,
`npm run build`, `npm run lint`, and the built server with `curl`: Draco upload refused, meshopt upload stored,
`/decoders/draco/` 404, `/decoders/basis/` 200. The browser e2e needs `agent-browser`, which is not installed here.

## Implementation steps

1. Draco module and its tests.
2. Client and server loaders, decoder list.
3. Upload check and client message.
4. Docs, changelog, proof.
