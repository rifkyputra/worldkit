import 'dotenv-flow/config'
import fs from 'fs-extra'
import { copyDecoders } from './copy-decoders.mjs'
import path from 'path'
import { fork, execSync } from 'child_process'
import * as esbuild from 'esbuild'
import { fileURLToPath } from 'url'
import { pageBuildOptions, particlesBuildOptions } from './client-options.mjs'

const dev = process.argv.includes('--dev')
const dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(dirname, '../')
const buildDir = path.join(rootDir, 'build')

// await fs.emptyDir(buildDir)
await fs.emptyDir(path.join(buildDir, 'public'))

// glTF decoders (KTX2, Draco) for public/decoders: the client loads them page-relative, only when a model needs them
await copyDecoders(path.join(buildDir, 'public'))

/**
 * Build Client
 */

const clientPublicDir = path.join(rootDir, 'src/client/public')
const clientBuildDir = path.join(rootDir, 'build/public')
const clientHtmlSrc = path.join(rootDir, 'src/client/public/index.html')
const clientHtmlDest = path.join(rootDir, 'build/public/index.html')

{
  // latest metafile of each context, the html is written once both exist
  const metafiles = {}
  const finalize = async () => {
    if (!metafiles.page || !metafiles.particles) return
    // copy over public files
    await fs.copy(clientPublicDir, clientBuildDir)
    // copy physx wasm to public
    const physxWasmSrc = path.join(rootDir, 'src/core/physx-js-webidl.wasm')
    const physxWasmDest = path.join(rootDir, 'build/public/physx-js-webidl.wasm')
    await fs.copy(physxWasmSrc, physxWasmDest)
    // find js output files
    const jsPath = Object.keys(metafiles.page.outputs)
      .find(file => file.includes('/index-') && file.endsWith('.js'))
      .split('build/public/')[1]
    const particlesPath = Object.keys(metafiles.particles.outputs)
      .find(file => file.includes('/particles-') && file.endsWith('.js'))
      .split('build/public/')[1]
    // inject into html and copy over
    let htmlContent = await fs.readFile(clientHtmlSrc, 'utf-8')
    htmlContent = htmlContent.replace('{jsPath}', `./${jsPath}`)
    htmlContent = htmlContent.replace('{particlesPath}', `./${particlesPath}`)
    htmlContent = htmlContent.replaceAll('{buildId}', Date.now())
    await fs.writeFile(clientHtmlDest, htmlContent)
    // merged metafile for bundle analysis
    const metafile = {
      inputs: { ...metafiles.page.inputs, ...metafiles.particles.inputs },
      outputs: { ...metafiles.page.outputs, ...metafiles.particles.outputs },
    }
    await fs.writeFile(path.join(buildDir, 'meta.json'), JSON.stringify(metafile, null, 2))
  }
  const onBuilt = name => ({
    name: `client-finalize-${name}`,
    setup(build) {
      build.onEnd(async result => {
        if (!result.metafile) return
        metafiles[name] = result.metafile
        await finalize()
      })
    },
  })
  const pageCtx = await esbuild.context(pageBuildOptions({ dev, outdir: clientBuildDir, plugins: [onBuilt('page')] }))
  const particlesCtx = await esbuild.context(
    particlesBuildOptions({ dev, outdir: clientBuildDir, plugins: [onBuilt('particles')] })
  )
  if (dev) {
    await Promise.all([pageCtx.watch(), particlesCtx.watch()])
  } else {
    await Promise.all([pageCtx.rebuild(), particlesCtx.rebuild()])
    await Promise.all([pageCtx.dispose(), particlesCtx.dispose()])
  }
}

/**
 * Build Server
 */

let spawn

{
  const serverCtx = await esbuild.context({
    entryPoints: ['src/server/index.js'],
    outfile: 'build/index.js',
    platform: 'node',
    format: 'esm',
    bundle: true,
    treeShaking: true,
    minify: false,
    sourcemap: true,
    packages: 'external',
    define: {
      'process.env.CLIENT': 'false',
      'process.env.SERVER': 'true',
    },
    plugins: [
      {
        name: 'server-finalize-plugin',
        setup(build) {
          build.onEnd(async result => {
            // copy over physx js
            const physxIdlSrc = path.join(rootDir, 'src/core/physx-js-webidl.js')
            const physxIdlDest = path.join(rootDir, 'build/physx-js-webidl.js')
            await fs.copy(physxIdlSrc, physxIdlDest)
            // copy over physx wasm
            const physxWasmSrc = path.join(rootDir, 'src/core/physx-js-webidl.wasm')
            const physxWasmDest = path.join(rootDir, 'build/physx-js-webidl.wasm')
            await fs.copy(physxWasmSrc, physxWasmDest)
            // start the server or stop here
            if (dev) {
              // (re)start server
              spawn?.kill('SIGTERM')
              spawn = fork(path.join(rootDir, 'build/index.js'))
            } else {
              process.exit(0)
            }
          })
        },
      },
    ],
    loader: {},
  })
  if (dev) {
    await serverCtx.watch()
  } else {
    await serverCtx.rebuild()
  }
}
