import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/server/config.js'

const STRONG = 'a'.repeat(40)

function baseEnv(overrides = {}) {
  return {
    WORLD: 'world',
    PORT: '3000',
    JWT_SECRET: STRONG,
    ADMIN_CODE: 'letmein',
    ASSETS: 'local',
    ASSETS_BASE_URL: 'http://localhost:3000/assets',
    PUBLIC_WS_URL: 'ws://localhost:3000/ws',
    PUBLIC_API_URL: 'http://localhost:3000/api',
    PUBLIC_MAX_UPLOAD_SIZE: '12',
    ...overrides,
  }
}

function withEnv(env, fn) {
  const saved = { ...process.env }
  // clear the keys we care about, then apply
  for (const k of Object.keys(baseEnv())) delete process.env[k]
  for (const k of ['SCENE_HYP', 'OPEN_WORLD', 'PHYSICS', 'TICK_HZ', 'NETWORK_HZ', 'HOST']) delete process.env[k]
  Object.assign(process.env, env)
  try {
    return fn()
  } finally {
    for (const k of Object.keys(process.env)) delete process.env[k]
    Object.assign(process.env, saved)
  }
}

test('weak JWT_SECRET refuses to boot (finding #7)', () => {
  withEnv(baseEnv({ JWT_SECRET: 'hyper' }), () => {
    assert.throws(() => loadConfig(), /JWT_SECRET/)
  })
  withEnv(baseEnv({ JWT_SECRET: 'short' }), () => {
    assert.throws(() => loadConfig(), /JWT_SECRET/)
  })
})

test('empty ADMIN_CODE without OPEN_WORLD refuses to boot', () => {
  withEnv(baseEnv({ ADMIN_CODE: '' }), () => {
    assert.throws(() => loadConfig(), /ADMIN_CODE/)
  })
})

test('OPEN_WORLD=true allows an empty ADMIN_CODE', () => {
  withEnv(baseEnv({ ADMIN_CODE: '', OPEN_WORLD: 'true' }), () => {
    const c = loadConfig()
    assert.equal(c.openWorld, true)
    assert.equal(c.adminCode, '')
  })
})

test('valid config normalizes defaults', () => {
  withEnv(baseEnv(), () => {
    const c = loadConfig()
    assert.equal(c.host, '127.0.0.1')
    assert.equal(c.physics, true)
    assert.equal(c.tickHz, 30)
    assert.equal(c.networkHz, 8)
    assert.equal(c.maxUploadSizeBytes, 12 * 1024 * 1024)
    assert.ok(c.uploadExtAllowlist.has('glb'))
    assert.equal(c.uploadExtAllowlist.has('html'), false)
    assert.equal(c.uploadExtAllowlist.has('svg'), false)
  })
})

test('PHYSICS=off disables physics', () => {
  withEnv(baseEnv({ PHYSICS: 'off' }), () => {
    assert.equal(loadConfig().physics, false)
  })
})

test('s3 assets require ASSETS_S3_URI', () => {
  withEnv(baseEnv({ ASSETS: 's3' }), () => {
    assert.throws(() => loadConfig(), /ASSETS_S3_URI/)
  })
})

test('SCENE_HYP: unset is null, .hyp accepted, other extensions rejected', () => {
  withEnv(baseEnv(), () => assert.equal(loadConfig().sceneHyp, null))
  withEnv(baseEnv({ SCENE_HYP: 'worlds/lounge/scene.hyp' }), () => {
    assert.equal(loadConfig().sceneHyp, 'worlds/lounge/scene.hyp')
  })
  withEnv(baseEnv({ SCENE_HYP: 'scene.glb' }), () => assert.throws(() => loadConfig(), /SCENE_HYP/))
})

test('WORLD: absolute is used as-is, relative joins the project root', async () => {
  const { resolveWorldDir } = await import('../src/server/config.js')
  assert.equal(resolveWorldDir('/srv/worldkit/', '/var/lib/lounge/world'), '/var/lib/lounge/world')
  assert.equal(resolveWorldDir('/srv/worldkit/', 'world'), '/srv/worldkit/world')
  assert.equal(resolveWorldDir('/srv/worldkit/', '../world'), '/srv/world')
})

test('F-F: scripts can be uploaded, types a browser runs as a page cannot', () => {
  const { uploadExtAllowlist } = withEnv(baseEnv(), () => loadConfig())
  assert.ok(uploadExtAllowlist.has('js'))
  for (const ext of ['html', 'htm', 'svg', 'xml', 'mjs', 'css']) assert.equal(uploadExtAllowlist.has(ext), false, ext)
})
