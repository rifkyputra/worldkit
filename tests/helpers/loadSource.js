import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as esbuild from 'esbuild'

/**
 * Most source files use extensionless imports, which Node cannot load, so bundle them first.
 * `contents` is a module that re-exports what the test needs, with paths relative to the repo root.
 */
export async function loadSource(contents) {
  const dir = await mkdtemp(join(tmpdir(), 'wk-test-'))
  try {
    const outfile = join(dir, 'source.mjs')
    await esbuild.build({
      stdin: { contents, resolveDir: process.cwd() },
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      // bundled CommonJS packages still call require() for Node built-ins
      banner: {
        js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);",
      },
      loader: { '.js': 'jsx' },
      jsx: 'automatic',
      logLevel: 'error',
    })
    return await import(pathToFileURL(outfile))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
