/**
 * Central server configuration.
 *
 * Reads and validates process.env once, fail-fast on insecure settings, and exposes a typed,
 * normalized config object. See docs/design/2026-12-15-hardened-hyperfy-fork.md.
 */

import path from 'node:path'

const WEAK_JWT_SECRETS = new Set(['', 'hyper', 'secret', 'changeme', 'password', 'jwt', 'dev'])

// Extensions a builder is allowed to upload. DOM-executable types (html, svg, …) are excluded
// on purpose: assets are served and must never become an XSS vector. App scripts (js) are allowed because
// the server sends them as plain text (see `/assets/` in index.js), which no page can run.
const UPLOAD_EXT_ALLOWLIST = new Set([
  // models / avatars / worlds
  'glb', 'gltf', 'vrm', 'hyp',
  // images
  'png', 'jpg', 'jpeg', 'webp',
  // audio
  'mp3', 'ogg', 'wav',
  // video
  'mp4', 'webm',
  // environment
  'hdr',
  // app scripts
  'js',
])

function req(name) {
  const v = process.env[name]
  if (v === undefined || v === '') throw new Error(`[config] ${name} must be set`)
  return v
}

function int(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = parseInt(raw, 10)
  if (!Number.isFinite(n)) throw new Error(`[config] ${name} must be an integer`)
  return n
}

function bool(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  return raw === 'true' || raw === '1'
}

export function loadConfig() {
  const world = req('WORLD')
  const port = int('PORT', undefined)
  if (port === undefined) throw new Error('[config] PORT must be set')

  // Bind to loopback by default. Operators put a reverse proxy / tunnel in front and opt into a
  // public bind explicitly, instead of upstream's hardcoded 0.0.0.0.
  const host = process.env.HOST || '127.0.0.1'

  const jwtSecret = req('JWT_SECRET')
  if (WEAK_JWT_SECRETS.has(jwtSecret.toLowerCase()) || jwtSecret.length < 16) {
    throw new Error(
      '[config] JWT_SECRET is weak or a known default. Set a random secret of at least 16 chars ' +
        '(e.g. `openssl rand -hex 32`).'
    )
  }

  // Admin model: upstream treated an empty ADMIN_CODE as "everyone is admin", silently. We refuse
  // to boot open unless the operator opts in with OPEN_WORLD=true.
  const openWorld = bool('OPEN_WORLD', false)
  const adminCode = process.env.ADMIN_CODE || ''
  if (!adminCode && !openWorld) {
    throw new Error(
      '[config] ADMIN_CODE is empty. Set ADMIN_CODE to a secret, or set OPEN_WORLD=true to ' +
        'intentionally run a world where every visitor is an admin.'
    )
  }

  const assets = req('ASSETS')
  if (assets !== 'local' && assets !== 's3') {
    throw new Error(`[config] ASSETS must be 'local' or 's3'`)
  }
  const assetsBaseUrl = req('ASSETS_BASE_URL')
  const assetsS3Uri = process.env.ASSETS_S3_URI || ''
  if (assets === 's3' && !assetsS3Uri) {
    throw new Error('[config] ASSETS_S3_URI must be set when ASSETS=s3')
  }

  const publicWsUrl = req('PUBLIC_WS_URL')
  if (!publicWsUrl.startsWith('ws')) {
    throw new Error('[config] PUBLIC_WS_URL must start with ws:// or wss://')
  }
  req('PUBLIC_API_URL')
  const maxUploadSize = int('PUBLIC_MAX_UPLOAD_SIZE', undefined)
  if (maxUploadSize === undefined) throw new Error('[config] PUBLIC_MAX_UPLOAD_SIZE must be set')

  // Optional scene-as-code: a .hyp file that replaces the $scene app whenever its content changes.
  const sceneHyp = process.env.SCENE_HYP || null
  if (sceneHyp && !sceneHyp.toLowerCase().endsWith('.hyp')) {
    throw new Error('[config] SCENE_HYP must point to a .hyp file')
  }

  return {
    world,
    sceneHyp,
    port,
    host,
    jwtSecret,
    adminCode,
    openWorld,
    saveInterval: int('SAVE_INTERVAL', 60),
    assets,
    assetsBaseUrl,
    assetsS3Uri,
    maxUploadSizeMb: maxUploadSize,
    maxUploadSizeBytes: maxUploadSize * 1024 * 1024,
    uploadExtAllowlist: UPLOAD_EXT_ALLOWLIST,
    // JWT lifetime; 0 disables expiry (not recommended).
    jwtTtlSeconds: int('JWT_TTL_SECONDS', 60 * 60 * 24 * 30), // 30 days
    // Optimization knobs.
    physics: process.env.PHYSICS !== 'off',
    tickHz: int('TICK_HZ', 30),
    networkHz: int('NETWORK_HZ', 8),
    // Rate limiting (per socket / per IP). 0 disables a limit.
    maxMessagesPerSec: int('MAX_MESSAGES_PER_SEC', 120),
    maxConnectionsPerIp: int('MAX_CONNECTIONS_PER_IP', 8),
  }
}

/**
 * The world folder: an absolute WORLD is used as-is, a relative one is taken from the project root.
 */
export function resolveWorldDir(rootDir, world) {
  return path.resolve(rootDir, world)
}

export { WEAK_JWT_SECRETS, UPLOAD_EXT_ALLOWLIST }
