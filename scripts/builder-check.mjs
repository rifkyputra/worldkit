// Starts a fresh world for one round of the builder check. See docs/builder-check/README.md.
// The world lives in a temp folder and is deleted when the server stops.
// With --share it also opens a temporary public link through cloudflared, for a builder elsewhere.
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
const share = process.argv.includes('--share')
// Builders can run scripts on the server, and those can reach this computer's network. A shared world
// therefore gives building rights only to people with the code, not to everyone who has the link.
const adminCode = share ? randomBytes(6).toString('hex') : ''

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
    const ws = new WebSocket(`ws://localhost:${port}/ws`)
    ws.binaryType = 'arraybuffer'
    const send = (name, data) => ws.send(writePacket(name, data))
    const timer = setTimeout(() => reject(new Error('the server did not answer')), 15000)
    ws.onerror = () => reject(new Error('could not connect'))
    ws.onmessage = event => {
      const [method] = readPacket(new Uint8Array(event.data))
      if (method === 'onSnapshot') {
        if (adminCode) send('command', { args: ['admin', adminCode] })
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

/** Open a temporary public link. The address is random and stops working when cloudflared stops. */
function openTunnel() {
  return new Promise((resolve, reject) => {
    const args = ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`]
    const tunnel = spawn('cloudflared', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    const timer = setTimeout(() => fail('no address after 30 seconds'), 30000)
    const fail = reason => {
      clearTimeout(timer)
      tunnel.kill()
      reject(new Error(reason))
    }
    let log = ''
    tunnel.on('error', () => fail('cloudflared is not installed'))
    tunnel.on('exit', () => fail('cloudflared stopped'))
    tunnel.stderr.on('data', chunk => {
      log += chunk
      const url = log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0]
      if (!url || !log.includes('Registered tunnel connection')) return
      clearTimeout(timer)
      tunnel.stderr.removeAllListeners('data').resume()
      resolve({ tunnel, url })
    })
  })
}

let origin = `http://localhost:${port}`
let tunnel
if (share) {
  try {
    const opened = await openTunnel()
    origin = opened.url
    tunnel = opened.tunnel
  } catch (err) {
    console.error(`Could not open a public link: ${err.message}`)
    process.exit(1)
  }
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
    ADMIN_CODE: adminCode,
    OPEN_WORLD: share ? 'false' : 'true',
    SAVE_INTERVAL: '0',
    CLEAN: 'false',
    SCENE_HYP: '',
    DB_URI: 'local',
    ASSETS: 'local',
    ASSETS_BASE_URL: `${origin}/assets`,
    PUBLIC_API_URL: `${origin}/api`,
    PUBLIC_WS_URL: `${origin.replace('http', 'ws')}/ws`,
    PUBLIC_MAX_UPLOAD_SIZE: '12',
  },
})
server.on('exit', code => {
  tunnel?.kill()
  fs.rmSync(worldDir, { recursive: true, force: true })
  process.exit(code ?? 0)
})
tunnel?.on('exit', () => server.kill())
// Ctrl+C reaches the server too; stay alive until it has stopped so the folder can be deleted
process.on('SIGINT', () => {})
process.on('SIGTERM', () => server.kill())

let started = false
server.stdout.on('data', async chunk => {
  if (started || !chunk.includes('server listening')) return
  started = true
  try {
    await placeApps()
    console.log(`Fresh world ready: ${origin}`)
    if (share) console.log(`To allow building, press Enter in the world and send: /admin ${adminCode}`)
    console.log('Press Ctrl+C to stop and delete it.')
  } catch (err) {
    console.error(`Could not prepare the world: ${err.message}`)
    server.kill()
  }
})
