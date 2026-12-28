// Starts a fresh world for one round of the builder check. See docs/builder-check/README.md.
// The world lives in a temp folder and is deleted when the server stops.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { fileURLToPath } from 'url'
import { readPacket, writePacket } from '../src/core/packets.js'

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../')
const serverPath = path.join(rootDir, 'build/index.js')
const port = process.env.PORT || '3000'
const origin = `localhost:${port}`

// spread out so that the player, who starts at 0,0,0, doesn't stand in front of any of them
const apps = [
  { id: 'switch', blueprint: 'switch', position: [1.2, 0, -4] },
  { id: 'lamp-left', blueprint: 'lamp', position: [-2.2, 0, -5] },
  { id: 'lamp-right', blueprint: 'lamp', position: [3.2, 0, -5] },
]

if (!fs.existsSync(serverPath)) {
  console.error('No build found. Run `npm run build` first.')
  process.exit(1)
}

// the scripts create everything they show, but an app still needs a model: a GLB with one empty node
function emptyGlb() {
  let json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Root' }],
  })
  json = json.padEnd(Math.ceil(json.length / 4) * 4)
  const header = Buffer.alloc(20)
  header.write('glTF', 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(20 + json.length, 8)
  header.writeUInt32LE(json.length, 12)
  header.write('JSON', 16)
  return Buffer.concat([header, Buffer.from(json)])
}

/** Place the switch and the lamps the way a builder's browser does. */
function placeApps() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${origin}/ws`)
    ws.binaryType = 'arraybuffer'
    const send = (name, data) => ws.send(writePacket(name, data))
    const timer = setTimeout(() => reject(new Error('the server did not answer')), 15000)
    ws.onerror = () => reject(new Error('could not connect'))
    ws.onmessage = event => {
      const [method] = readPacket(new Uint8Array(event.data))
      if (method === 'onSnapshot') {
        for (const [id, name] of [
          ['switch', 'Switch'],
          ['lamp', 'Lamp'],
        ]) {
          send('blueprintAdded', {
            id,
            version: 0,
            name,
            model: 'asset://empty.glb',
            script: `asset://group-${id}.js`,
            props: {},
          })
        }
        for (const app of apps) {
          send('entityAdded', {
            type: 'app',
            quaternion: [0, 0, 0, 1],
            scale: [1, 1, 1],
            mover: null,
            uploader: null,
            pinned: false,
            state: {},
            ...app,
          })
        }
        // packets are handled in order, so the answer means the apps are placed
        send('ping', 0)
      }
      if (method === 'onPong') {
        clearTimeout(timer)
        ws.close()
        resolve()
      }
    }
  })
}

const worldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worldkit-builder-check-'))
const assetsDir = path.join(worldDir, 'assets')
fs.mkdirSync(assetsDir)
fs.writeFileSync(path.join(assetsDir, 'empty.glb'), emptyGlb())
for (const name of ['group-switch.js', 'group-lamp.js']) {
  fs.copyFileSync(path.join(rootDir, 'examples', name), path.join(assetsDir, name))
}

const server = spawn(process.execPath, [serverPath], {
  cwd: rootDir,
  stdio: ['ignore', 'pipe', 'inherit'],
  // every setting is given here so that a local .env can't point the check at a real world
  env: {
    ...process.env,
    WORLD: worldDir,
    HOST: '127.0.0.1',
    PORT: port,
    JWT_SECRET: randomBytes(32).toString('hex'),
    ADMIN_CODE: '',
    OPEN_WORLD: 'true',
    SAVE_INTERVAL: '0',
    CLEAN: 'false',
    SCENE_HYP: '',
    DB_URI: 'local',
    ASSETS: 'local',
    ASSETS_BASE_URL: `http://${origin}/assets`,
    PUBLIC_API_URL: `http://${origin}/api`,
    PUBLIC_WS_URL: `ws://${origin}/ws`,
    PUBLIC_MAX_UPLOAD_SIZE: '12',
  },
})
server.on('exit', code => {
  fs.rmSync(worldDir, { recursive: true, force: true })
  process.exit(code ?? 0)
})
// Ctrl+C reaches the server too; stay alive until it has stopped so the folder can be deleted
process.on('SIGINT', () => {})
process.on('SIGTERM', () => server.kill())

let started = false
server.stdout.on('data', async chunk => {
  if (started || !chunk.includes('server listening')) return
  started = true
  try {
    await placeApps()
    console.log(`Fresh world ready: http://${origin}\nPress Ctrl+C to stop and delete it.`)
  } catch (err) {
    console.error(`Could not prepare the world: ${err.message}`)
    server.kill()
  }
})
