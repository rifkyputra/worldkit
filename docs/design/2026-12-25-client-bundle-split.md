# Smaller client bundle

Goal: a visitor downloads and parses less JavaScript before the world appears, because voice and HLS video code
loads only when a world actually uses them.

Status: implemented, in review (PERS-106, parent PERS-103). Branch `perf/client-bundle-split` from `main` @ 4e104e4.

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
   contexts share the same options from `scripts/client-options.mjs`, which the bundle test also uses. The HTML step waits until both have built, and `build/meta.json` holds the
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

`scripts/build.mjs` (client block), the new `scripts/client-options.mjs`, `src/core/systems/ClientLiveKit.js`,
the hls import and the two video load branches of `src/core/systems/ClientLoader.js`,
`src/client/components/CurvePreview.js`, `src/core/extras/curveManager.js`, the `dependencies` block of
`package.json` and `package-lock.json`, `docs/scripting/nodes/types/Video.md`, a comment in `.env.example`, and
the new `tests/client-bundle.test.js`.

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

## Results

Measured with Node 22.11.0, `npm run build`, gzip level 9, on `main` @ 4e104e4 and on this branch.

| Output | Loaded | Raw before | Raw after | Gzip before | Gzip after |
| --- | --- | ---: | ---: | ---: | ---: |
| `index-[hash].js` | at start | 4,851,371 | 3,888,430 | 1,261,522 | 982,744 |
| `chunk-[hash].js` (Node polyfills shared with the lazy chunks) | at start | | 33,563 | | 11,058 |
| Total at start (page JS) | | 4,851,371 | 3,921,993 | 1,261,522 | 993,802 |
| `particles-[hash].js` (worker, byte for byte unchanged) | when particles run | 360,630 | 360,630 | 87,982 | 87,982 |
| `livekit-client.esm-[hash].js` | when voice is on | in entry | 385,434 | in entry | 101,791 |
| `hls-[hash].js` | first `.m3u8` video | in entry | 528,432 | in entry | 161,271 |
| `module-[hash].js` | never in a browser | | 1,713 | | 795 |

The JavaScript a visitor loads before the world starts drops by 929,378 bytes raw (19%) and 267,720 bytes gzip
(21%). `module-[hash].js` comes from the Node-only branch of the PhysX loader (`src/core/physx-js-webidl.js:100`,
`await import('module')` inside `if (ENVIRONMENT_IS_NODE)`), so browsers never request it.

Top 10 modules in the start-up JS after the change: `physx-js-webidl.js` 1,142,164, `three.core.js` 359,102,
`three.module.js` 322,427, `react-dom` client 170,581, `postprocessing` 155,876, `n8ao` 141,602,
`@pixiv/three-vrm` 140,774, `yoga-layout` wasm 122,670, `lodash` 75,559, `moment` 62,326.

The d3 change saves little, as expected from the tree-shaking note above: d3 code goes from 62,430 to 60,579 bytes
(`d3-brush` and `d3-zoom` drop out). Its value is that the dependency list now says what the editor uses.
`lodash` (CommonJS, 75 KB) is pulled in by `curveManager.js` and `AvatarPreview.js`; switching both to `lodash-es`
is a possible follow-up, not done here.

`build/world-client.js` (unminified library build) keeps its single-file layout. Its code without the inline
source map goes from 7,391,942 to 7,463,923 bytes raw (1,252,548 to 1,255,872 gzip), because esbuild wraps the
now lazily evaluated modules in init functions and indents them. It no longer contains `livekit-server-sdk`.

## Test plan

- `tests/client-bundle.test.js` builds both client entries in memory with the shared options (`write: false`,
  no minify) and checks the metafile against the criteria above. It runs in about one second.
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
