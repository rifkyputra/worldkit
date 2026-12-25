import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import * as esbuild from 'esbuild'

import { pageBuildOptions, particlesBuildOptions } from '../scripts/client-options.mjs'

// Builds the browser client in memory (nothing is written) and checks what ends up in the entry chunk.

const outdir = path.join(os.tmpdir(), 'worldkit-client-bundle-test')
const fast = { minify: false, sourcemap: false, write: false, logLevel: 'silent' }

const SERVER_ONLY = [
  '@anthropic-ai/sdk',
  '@aws-sdk/client-s3',
  'livekit-server-sdk',
  'better-sqlite3',
  'openai',
  'knex',
  'pg',
]

function pkgOf(input) {
  const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)
  return m ? m[1] : null
}

function packagesIn(output) {
  return new Set(Object.keys(output.inputs).map(pkgOf).filter(Boolean))
}

// every output file the entry loads before it runs (static imports, followed transitively)
function staticClosure(metafile, entryFile) {
  const seen = new Set([entryFile])
  const queue = [entryFile]
  while (queue.length) {
    const file = queue.shift()
    for (const imp of metafile.outputs[file].imports) {
      if (imp.kind !== 'import-statement' || imp.external || seen.has(imp.path)) continue
      seen.add(imp.path)
      queue.push(imp.path)
    }
  }
  return seen
}

function entryOutput(metafile, entryPoint) {
  return Object.keys(metafile.outputs).find(file => metafile.outputs[file].entryPoint === entryPoint)
}

test('client bundle: voice and hls load lazily, no server packages', async () => {
  const [page, particles] = await Promise.all([
    esbuild.build({ ...pageBuildOptions({ dev: false, outdir }), ...fast }),
    esbuild.build({ ...particlesBuildOptions({ dev: false, outdir }), ...fast }),
  ])
  const meta = page.metafile
  const entry = entryOutput(meta, 'src/client/index.js')
  assert.ok(entry, 'page entry output exists')

  const eager = new Set()
  for (const file of staticClosure(meta, entry)) {
    for (const pkg of packagesIn(meta.outputs[file])) eager.add(pkg)
  }
  assert.ok(eager.has('three'), 'sanity: three is in the eager bundle')
  assert.ok(!eager.has('livekit-client'), 'livekit-client is not loaded eagerly')
  assert.ok(!eager.has('hls.js'), 'hls.js is not loaded eagerly')

  // both still ship, each in a chunk reached by dynamic import
  const lazyTargets = new Set(
    Object.values(meta.outputs).flatMap(o => o.imports.filter(i => i.kind === 'dynamic-import').map(i => i.path))
  )
  for (const pkg of ['livekit-client', 'hls.js']) {
    const chunk = Object.keys(meta.outputs).find(file => packagesIn(meta.outputs[file]).has(pkg))
    assert.ok(chunk, `${pkg} is bundled`)
    assert.ok(lazyTargets.has(chunk), `${pkg} chunk is loaded with import()`)
  }

  // nothing server-only in any client output
  for (const metafile of [meta, particles.metafile]) {
    for (const [file, output] of Object.entries(metafile.outputs)) {
      for (const pkg of SERVER_ONLY) {
        assert.ok(!packagesIn(output).has(pkg), `${pkg} must not be in ${file}`)
      }
    }
  }

  // the classic particles worker stays one file with no imports
  const worker = entryOutput(particles.metafile, 'src/client/particles.js')
  assert.deepEqual(particles.metafile.outputs[worker].imports, [])
})
