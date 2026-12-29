import 'ses'
import '../core/lockdown'
import './bootstrap'

import fs from 'fs-extra'
import path from 'path'
import Fastify from 'fastify'
import ws from '@fastify/websocket'
import cors from '@fastify/cors'
import compress from '@fastify/compress'
import statics from '@fastify/static'
import multipart from '@fastify/multipart'

import { createServerWorld } from '../core/createServerWorld'
import { loadConfig, resolveWorldDir } from './config'
import { readJWT } from '../core/utils-server'
import { Ranks } from '../core/extras/ranks'
import { declaresDraco, DRACO_UNSUPPORTED } from '../core/extras/draco'
import { getDB } from './db'
import { Storage } from './Storage'
import { assets } from './assets'
import { collections } from './collections'
import { cleaner } from './cleaner'
import { syncSceneHyp } from './scene'

// validate + normalize all env once; fail-fast on insecure settings
const config = loadConfig()

const rootDir = path.join(__dirname, '../')
const worldDir = resolveWorldDir(rootDir, config.world)
const port = config.port

const fastify = Fastify({ logger: { level: 'error' } })

// create world folder if needed
await fs.ensureDir(worldDir)

// init assets
await assets.init({ rootDir, worldDir })

// init collections
await collections.init({ rootDir, worldDir })

// init db
const db = await getDB({ worldDir })

// scene-as-code: replace the $scene app when SCENE_HYP's content changed
if (config.sceneHyp) {
  const scenePath = path.resolve(rootDir, config.sceneHyp)
  const result = await syncSceneHyp({ db, assets, buffer: await fs.readFile(scenePath) })
  console.log(
    result.changed
      ? `[scene] installed ${scenePath} as $scene v${result.version}`
      : `[scene] ${scenePath} unchanged`
  )
}

// init cleaner
await cleaner.init({ db })

// init storage
const storage = new Storage(path.join(worldDir, '/storage.json'))

// create world
const world = createServerWorld()
world.networkRate = 1 / config.networkHz
await world.init({
  assetsDir: assets.dir,
  assetsUrl: assets.url,
  db,
  assets,
  storage,
  collections: collections.list,
  config,
})

fastify.register(cors)
fastify.register(compress)
fastify.get('/', async (req, reply) => {
  const title = world.settings.title || 'World'
  const desc = world.settings.desc || ''
  const image = world.resolveURL(world.settings.image?.url) || ''
  const url = process.env.ASSETS_BASE_URL
  const filePath = path.join(__dirname, 'public', 'index.html')
  let html = fs.readFileSync(filePath, 'utf-8')
  html = html.replaceAll('{url}', url)
  html = html.replaceAll('{title}', title)
  html = html.replaceAll('{desc}', desc)
  html = html.replaceAll('{image}', image)
  reply.type('text/html').send(html)
})
fastify.register(statics, {
  root: path.join(__dirname, 'public'),
  prefix: '/',
  decorateReply: false,
  setHeaders: res => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('Expires', '0')
  },
})
if (world.assetsDir) {
  fastify.register(async scope => {
    // Builders upload app scripts, which clients fetch as text. Send them as plain text and forbid guessing the
    // type, so no page can run one with a <script> tag. (`setHeaders` below cannot do this: the static plugin
    // sets its own content type after it.)
    scope.addHook('onSend', async (req, reply, payload) => {
      reply.header('X-Content-Type-Options', 'nosniff')
      if (/javascript/.test(reply.getHeader('content-type'))) reply.type('text/plain; charset=utf-8')
      return payload
    })
    scope.register(statics, {
      root: world.assetsDir,
      prefix: '/assets/',
      decorateReply: false,
      setHeaders: res => {
        // all assets are hashed & immutable so we can use aggressive caching
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable') // 1 year
        res.setHeader('Expires', new Date(Date.now() + 31536000000).toUTCString()) // older browsers
      },
    })
  })
}
fastify.register(multipart, {
  limits: {
    fileSize: config.maxUploadSizeBytes,
  },
})

// Resolve the requesting user's identity + rank from a JWT (Authorization: Bearer <token> or
// ?token=<token>). Returns null when there is no valid token.
async function resolveUser(req) {
  let token = null
  const auth = req.headers['authorization']
  if (auth && auth.startsWith('Bearer ')) token = auth.slice(7)
  if (!token && req.query && req.query.token) token = req.query.token
  if (!token) return null
  const payload = await readJWT(token)
  if (!payload?.userId) return null
  const user = await db('users').where('id', payload.userId).first()
  if (!user) return null
  return { userId: user.id, rank: user.rank ?? 0 }
}
fastify.register(ws)
fastify.register(worldNetwork)

const publicEnvs = {}
for (const key in process.env) {
  if (key.startsWith('PUBLIC_')) {
    const value = process.env[key]
    publicEnvs[key] = value
  }
}
const envsCode = `
  if (!globalThis.env) globalThis.env = {}
  globalThis.env = ${JSON.stringify(publicEnvs)}
`
fastify.get('/env.js', async (req, reply) => {
  reply.type('application/javascript').send(envsCode)
})

const MODEL_EXTS = new Set(['glb', 'gltf', 'vrm'])

fastify.post('/api/upload', async (req, reply) => {
  // Must be an authenticated user. Upstream accepted uploads from anyone.
  const user = await resolveUser(req)
  if (!user) return reply.code(401).send({ error: 'unauthorized' })

  const mp = await req.file()
  if (!mp) return reply.code(400).send({ error: 'no file' })

  // Extension allowlist (no DOM-executable types that could be served as XSS).
  const ext = (mp.filename.split('.').pop() || '').toLowerCase()
  if (!config.uploadExtAllowlist.has(ext)) {
    return reply.code(415).send({ error: `unsupported file type: .${ext}` })
  }

  // Permission: a builder may upload anything allowed; a non-builder may only upload a VRM, and
  // only when the world allows custom avatars. Mirrors the client-side rule, enforced server-side.
  const isBuilder = user.rank >= Ranks.BUILDER
  const vrmAllowedForVisitor = ext === 'vrm' && world.settings.customAvatars
  if (!isBuilder && !vrmAllowedForVisitor) {
    return reply.code(403).send({ error: 'forbidden' })
  }

  // Collect into a buffer (fastify-multipart enforces the byte cap and sets truncated on overflow).
  const chunks = []
  for await (const chunk of mp.file) {
    chunks.push(chunk)
  }
  if (mp.file.truncated) {
    return reply.code(413).send({ error: `file too large (> ${config.maxUploadSizeMb}mb)` })
  }
  const buffer = Buffer.concat(chunks)
  // Draco is not supported (meshopt is): refuse it here instead of storing a model that cannot load.
  if (MODEL_EXTS.has(ext) && declaresDraco(buffer)) {
    return reply.code(415).send({ error: DRACO_UNSUPPORTED })
  }
  const file = new File([buffer], mp.filename, {
    type: mp.mimetype || 'application/octet-stream',
  })
  await assets.upload(file)
  return reply.code(200).send({ ok: true })
})

fastify.get('/api/upload-check', async (req, reply) => {
  const exists = await assets.exists(req.query.filename)
  return { exists }
})

fastify.get('/health', async (request, reply) => {
  try {
    // Basic health check
    const health = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    }

    return reply.code(200).send(health)
  } catch (error) {
    console.error('Health check failed:', error)
    return reply.code(503).send({
      status: 'error',
      timestamp: new Date().toISOString(),
    })
  }
})

fastify.get('/status', async (request, reply) => {
  try {
    const status = {
      uptime: Math.round(world.time),
      protected: !config.openWorld,
      connectedCount: world.network.sockets.size,
      commitHash: process.env.COMMIT_HASH,
    }
    // The per-player id/name/position list leaks presence data, so it is only exposed when the
    // operator explicitly opts in with STATUS_PUBLIC=true.
    if (process.env.STATUS_PUBLIC === 'true') {
      status.connectedUsers = []
      for (const socket of world.network.sockets.values()) {
        status.connectedUsers.push({
          id: socket.player.data.userId,
          position: socket.player.position.value.toArray(),
          name: socket.player.data.name,
        })
      }
    }

    return reply.code(200).send(status)
  } catch (error) {
    console.error('Status failed:', error)
    return reply.code(503).send({
      status: 'error',
      timestamp: new Date().toISOString(),
    })
  }
})

fastify.setErrorHandler((err, req, reply) => {
  console.error(err)
  reply.status(500).send()
})

try {
  await fastify.listen({ port, host: config.host })
} catch (err) {
  console.error(err)
  console.error(`failed to launch on port ${port}`)
  process.exit(1)
}

async function worldNetwork(fastify) {
  fastify.get('/ws', { websocket: true }, (ws, req) => {
    world.network.onConnection(ws, req.query, { ip: req.ip })
  })
}

console.log(`server listening on port ${port}`)

// Graceful shutdown
process.on('SIGINT', async () => {
  await fastify.close()
  process.exit(0)
})

process.on('SIGTERM', async () => {
  await fastify.close()
  process.exit(0)
})
