import { polyfillNode } from 'esbuild-plugin-polyfill-node'

/**
 * esbuild options for the browser client, shared by scripts/build.mjs and tests/client-bundle.test.js.
 *
 * The page entry is split so dynamic import() targets (voice, hls) become lazy chunks.
 * The particles entry runs as a classic worker, so it must stay one self-contained file.
 */

function baseOptions({ dev, outdir }) {
  return {
    entryNames: '/[name]-[hash]',
    outdir,
    platform: 'browser',
    format: 'esm',
    bundle: true,
    treeShaking: true,
    minify: !dev,
    sourcemap: true,
    metafile: true,
    jsx: 'automatic',
    jsxImportSource: '@firebolt-dev/jsx',
    define: {
      'process.env.NODE_ENV': dev ? '"development"' : '"production"',
    },
    loader: {
      '.js': 'jsx',
    },
    alias: {
      react: 'react', // always use our own local react (jsx)
    },
  }
}

export function pageBuildOptions({ dev, outdir, plugins = [] }) {
  return {
    ...baseOptions({ dev, outdir }),
    entryPoints: ['src/client/index.js'],
    splitting: true,
    plugins: [polyfillNode({}), ...plugins],
  }
}

export function particlesBuildOptions({ dev, outdir, plugins = [] }) {
  return {
    ...baseOptions({ dev, outdir }),
    entryPoints: ['src/client/particles.js'],
    plugins: [polyfillNode({}), ...plugins],
  }
}
