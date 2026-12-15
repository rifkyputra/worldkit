// Read or set the world's spawn and settings from the command line (deploys, scripted worlds).
//
//   npm run world:config -- get [spawn|settings]
//   npm run world:config -- set spawn '{"position":[0,1,0],"quaternion":[0,0,0,1]}'
//   npm run world:config -- set settings '{"title":"My world","playerLimit":20}'
//   npm run world:config -- set settings @settings.json
//
// The server keeps settings and spawn in memory and writes them back, so `set` refuses while a server
// answers on 127.0.0.1:$PORT. Stop it first, or pass --force. The probe cannot see a server bound to another
// address (HOST set to a LAN IP) or on another machine sharing a Postgres DB_URI: stop those yourself.
// The world must have booted once (tables exist).
import dotenvFlow from 'dotenv-flow'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveWorldDir } from '../src/server/config.js'
import { createKnex } from '../src/server/dbConnect.js'
import { mergeSettings, parseSpawn, readConfig, writeConfig } from '../src/server/worldConfig.js'

dotenvFlow.config({ silent: true }) // .env is optional here: WORLD/PORT/DB_URI may come from the shell

const KEYS = ['spawn', 'settings']
const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../')
const args = process.argv.slice(2)
const force = args.includes('--force')
const [command, key, raw] = args.filter(a => a !== '--force')

function fail(message, code = 2) {
  console.error(`[world:config] ${message}`)
  process.exit(code)
}

function readValue(text) {
  if (text === undefined) fail('missing value (JSON or @file)')
  // npm runs scripts from the package root; read @file relative to where the command was typed (INIT_CWD)
  const json = text.startsWith('@') ? fs.readFileSync(path.resolve(process.env.INIT_CWD || process.cwd(), text.slice(1)), 'utf8') : text
  try {
    return JSON.parse(json)
  } catch (err) {
    fail(`value is not valid JSON: ${err.message}`)
  }
}

async function serverRunning() {
  const port = process.env.PORT || 3000
  try {
    await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })
    return true
  } catch {
    return false
  }
}

if (!['get', 'set'].includes(command) || (key !== undefined && !KEYS.includes(key)) || (command === 'set' && !key)) {
  fail('usage: world:config get [spawn|settings] | set <spawn|settings> <json|@file> [--force]')
}

const worldDir = resolveWorldDir(rootDir, process.env.WORLD || 'world')
if (!process.env.DB_URI && !fs.existsSync(path.join(worldDir, 'db.sqlite'))) {
  fail(`no world database at ${worldDir}; start the server once to create it`)
}

const db = createKnex({ worldDir })
try {
  if (!(await db.schema.hasTable('config'))) fail('world database has no config table; start the server once')
  if (command === 'get') {
    const out = {}
    for (const k of key ? [key] : KEYS) out[k] = await readConfig(db, k)
    console.log(JSON.stringify(key ? out[key] : out, null, 2))
  } else {
    let next
    try {
      next = key === 'spawn' ? parseSpawn(readValue(raw)) : mergeSettings((await readConfig(db, 'settings')) || {}, readValue(raw))
    } catch (err) {
      fail(err.message)
    }
    if (!force && (await serverRunning())) {
      fail(`a server answers on port ${process.env.PORT || 3000}; stop it first (it would overwrite this) or pass --force`, 3)
    }
    await writeConfig(db, key, next)
    console.log(JSON.stringify({ [key]: next }))
  }
} finally {
  await db.destroy()
}
