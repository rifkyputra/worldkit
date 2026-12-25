# Smaller client bundle

Goal: a visitor downloads and parses less JavaScript before the world appears, because voice and HLS video code
loads only when a world actually uses them.

Status: proposed (PERS-106, parent PERS-103). Branch `perf/client-bundle-split` from `main` @ 4e104e4.

## Problem

The page loads one client entry, `build/public/index-[hash].js`. On `main` it is 4.85 MB raw and 1.26 MB gzip.
About 0.92 MB raw of it is `hls.js` and `livekit-client`, which only matter when a world plays an HLS stream or the
server is set up for LiveKit voice. Most worlds use neither, yet every visitor downloads and parses both before the
world starts.

## Non-goals

Minifier changes, React or Three upgrades, WebGPU, rewriting UI components, removing features, and splitting the
editor UI into lazy chunks.

## Current behaviour

- `scripts/build.mjs:27-50` builds `src/client/index.js` and `src/client/particles.js` in one esbuild context with
  `format: 'esm'`, `bundle: true`, `metafile: true` and no `splitting`. The `onEnd` plugin (lines 52-77) writes the
  two hashed file names into `index.html` as page-relative paths (`./index-[hash].js`), and line 87 writes the
  metafile to `build/meta.json`.
- `src/core/systems/Particles.js:22` starts `particles-[hash].js` as a classic worker (`new Worker(path)`), so the
  particles output must stay one self-contained file with no `import` statements.
- `src/core/systems/ClientLiveKit.js:1` statically imports `livekit-client`. The room is only created in
  `deserialize()` (line 52), which `ClientNetwork.js:152` calls with `data.livekit`, and the server only sends
  that when LiveKit is configured.
- `src/core/systems/ClientLiveKit.js:6` imports `TrackSource` from `livekit-server-sdk` and never uses it. This
  pulls a server package into the client bundle (168 bytes today, but it is the wrong dependency direction).
- `src/core/systems/ClientLoader.js:14` statically imports `hls.js/dist/hls.js`. It is only used in
  `createVideoFactory` (line 391) when the URL ends with `.m3u8` and the browser cannot play HLS natively.
- `src/client/components/CurvePreview.js:3` and `src/core/extras/curveManager.js:2` use `import * as d3 from 'd3'`.
  Both are editor UI (`Menu.js`, `Fields.js`, `CurvePane.js`). The brief suggested curveManager may run in the
  particles worker; it does not: `particles.js` only imports `extras/general` and `extras/three`. esbuild already
  tree-shakes the namespace import, so d3 costs about 65 KB raw across its sub-packages, mostly
  `d3-selection` and `d3-transition`.
- `@anthropic-ai/sdk`, `@aws-sdk/client-s3` and `better-sqlite3` do not appear in the client metafile. Only
  `livekit-server-sdk` leaks, through the import above.
- `scripts/build-client.mjs:21-44` builds the embeddable `build/world-client.js` library as one `outfile` with
  React, Three and SES external.

Measured on `main` @ 4e104e4 with Node 22.11.0 (`npm run build`, gzip level 9):

| Output | Raw | Gzip |
| --- | ---: | ---: |
| `index-[hash].js` | 4,851,371 | 1,261,522 |
| `particles-[hash].js` | 360,630 | 87,982 |

Top 10 modules in the main entry by bytes in output: `src/core/physx-js-webidl.js` 1,143,259,
`hls.js/dist/hls.js` 535,579, `three/build/three.core.js` 512,282 (shared with particles),
`three/build/three.module.js` 468,946, `livekit-client` 380,269, `react-dom` client 170,695, `postprocessing`
155,876, `n8ao` 141,610, `@pixiv/three-vrm` 141,000, `yoga-layout` wasm 122,689.

## Proposed change

1. Build the main entry with `splitting: true` (it is already ESM). esbuild then writes each dynamic `import()`
   target as a separate `chunk-[hash].js` and imports it with a path relative to the importing file, so it keeps
   working when the world is served under a base path.
2. Build `particles.js` in its own esbuild context without splitting, so the classic worker stays one file. Both
   contexts share the same options. The HTML step waits until both have built, and `build/meta.json` holds the
   merged metafile as before.
3. `ClientLiveKit.deserialize()` loads `livekit-client` with `import()` before it creates the room. The module is
   kept on the system and used by `destroy()` and `PlayerVoice`. If the system is destroyed while the import is in
   flight, no room is created. Drop the unused `livekit-server-sdk` import.
4. `ClientLoader` loads `hls.js` with `import()` only when a video URL ends with `.m3u8`, once per page, and hands
   the class to `createVideoFactory`. If the chunk fails to load, the error is logged and the video falls back to
   `elem.src`, which is what browsers with native HLS use anyway.
5. Replace `import * as d3 from 'd3'` with named imports from `d3-scale`, `d3-shape`, `d3-array`, `d3-selection`,
   `d3-axis` and `d3-drag`, plus a side-effect import of `d3-transition` where `.transition()` is used. Add these
   as direct dependencies at the versions already in the lock file and remove `d3`.
6. Leave `build-client.mjs` alone. Without splitting, esbuild inlines dynamic imports, so the library output keeps
   its single-file layout. Splitting it would change what embedders have to host.

## Alternatives considered

- Start the particles worker as a module worker (`{ type: 'module' }`) and build it in the split context. It
  shares Three code with the page, but changes how the worker starts and needs module worker support. A second
  build context changes nothing at runtime.
- Mark `livekit-client` and `hls.js` as external and load them from a CDN. That breaks self-hosting.
- Lazy-load the whole editor (curve tools, menus) as a chunk. It saves more, but means rewriting how UI components
  are imported, which is out of scope.

## Affected parts

`scripts/build.mjs` (client block), `src/core/systems/ClientLiveKit.js`, the hls lines of
`src/core/systems/ClientLoader.js`, `src/client/components/CurvePreview.js`, `src/core/extras/curveManager.js`,
the `dependencies` block of `package.json` and `package-lock.json`, `docs/supported-files/` (where HLS video is
described), a new `tests/client-bundle.test.js`.

## Risks and rollback

- Voice and HLS start a little later the first time, by one extra request for their chunk. Voice already waits
  for the first user gesture before it connects, so this is usually hidden.
- A deployment that copies only `index-[hash].js` and `particles-[hash].js` instead of the whole `build/public`
  folder would miss the new chunk files. The server already serves the whole folder.
- Rollback: revert the commits. No data or config changes.

## Acceptance criteria

- `livekit-client`, `hls.js` and `livekit-server-sdk` are not in the main entry or any chunk it imports statically.
- `livekit-client` and `hls.js` are each in a chunk that the main entry reaches only by dynamic import.
- The main entry is smaller raw and gzip than on `main`, and the measured table is in this doc and the PR.
- No server-only package (`@anthropic-ai/sdk`, `@aws-sdk/client-s3`, `livekit-server-sdk`, `better-sqlite3`,
  `openai`, `knex`, `pg`) appears in any client output.
- The page and the lazy chunks are served under `/` by the built server.
- Voice, HLS video and the curve editor behave as before.

## Test plan

- `tests/client-bundle.test.js` builds the client entry in memory with esbuild (same options as `build.mjs`,
  `write: false`) and checks the metafile against the criteria above. If it takes too long it reads
  `build/meta.json` instead.
- `npm test`, `npm run build`, `npm run lint`.
- Start the built server and `curl` the page, the main entry and each lazy chunk.
- Not testable on the build machine: voice against a real LiveKit server and HLS playback in a browser. The
  browser e2e needs `agent-browser`.

## Implementation steps

1. This doc.
2. Build config: particles context, splitting for the main entry, merged metafile.
3. Lazy `livekit-client`, drop `livekit-server-sdk` from the client.
4. Lazy `hls.js`.
5. d3 sub-packages.
6. Test, measurements, docs.
