#!/usr/bin/env node
/**
 * worldkit real-browser smoke e2e
 * ================================
 *
 * Drives a REAL headless Chromium (via the `agent-browser` CLI) against a running
 * worldkit server and proves the PR1 upload-authorization path end to end:
 *
 *   1. Client bundle loads, opens the WebSocket to /ws, receives the world
 *      snapshot, and stores a non-empty JWT in localStorage under `authToken`.
 *   2. POST /api/upload with NO Authorization header            -> 401
 *   3. POST /api/upload as a VISITOR uploading a .glb           -> 403
 *   4. Become admin via the in-world chat command `/admin <ADMIN_CODE>`,
 *      then POST /api/upload as a BUILDER/admin uploading a .glb -> 200
 *
 * All uploads run inside the PAGE context using the real `authToken` taken from
 * the browser's localStorage, so they exercise the same origin/token the real
 * client uses.
 *
 * PREREQUISITES
 * -------------
 *   - `agent-browser` on PATH (npm i -g agent-browser && agent-browser install).
 *   - A worldkit server already running on PORT, started with .env.e2e, e.g.:
 *
 *       export PATH=/tmp/hyperfy-node/node-v22.11.0-darwin-arm64/bin:$PATH
 *       cd <repo> && set -a && . ./.env.e2e && set +a
 *       node build/index.js > /tmp/wk-e2e-server.log 2>&1 &
 *
 *     (This script does NOT start/stop the server — it only drives the browser.
 *      It reads PORT + ADMIN_CODE from the environment, falling back to .env.e2e,
 *      then to PORT=3930 / ADMIN_CODE=e2e-admin.)
 *
 * USAGE
 * -----
 *       node tests/e2e/smoke.mjs
 *
 *   Optional env overrides: PORT, ADMIN_CODE, WK_BASE_URL, WK_ARTIFACT_DIR.
 *   Exit code 0 = all assertions passed, non-zero = at least one failed.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(HERE, '..', '..')

// --- config resolution: env -> .env.e2e -> defaults -------------------------
function readEnvFile(path) {
  const out = {}
  if (!existsSync(path)) return out
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}
const fileEnv = readEnvFile(join(REPO_ROOT, '.env.e2e'))
const PORT = process.env.PORT || fileEnv.PORT || '3930'
const ADMIN_CODE = process.env.ADMIN_CODE || fileEnv.ADMIN_CODE || 'e2e-admin'
const BASE_URL = process.env.WK_BASE_URL || `http://localhost:${PORT}/`
const ARTIFACT_DIR = process.env.WK_ARTIFACT_DIR || join(HERE, 'artifacts')
mkdirSync(ARTIFACT_DIR, { recursive: true })

// --- agent-browser helpers --------------------------------------------------
// A FRESH session per run (unless AGENT_BROWSER_SESSION is set) so each run gets
// an empty localStorage and therefore a brand-new anonymous VISITOR user on the
// server. Reusing a session would reconnect as the previous (now admin) user and
// the `/admin` toggle + the 403 visitor check would no longer hold.
const SESSION = process.env.AGENT_BROWSER_SESSION || `wke2e-${Date.now().toString(36)}`

function ab(args, { input } = {}) {
  const res = spawnSync('agent-browser', ['--session', SESSION, ...args], {
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (res.status !== 0) {
    throw new Error(
      `agent-browser ${args.join(' ')} failed (exit ${res.status}):\n${res.stderr || res.stdout}`
    )
  }
  return res.stdout
}

// Run JS in the page and parse the JSON agent-browser prints for an object result.
function evalJson(js) {
  const out = ab(['eval', '--stdin'], { input: js })
  // agent-browser prints the (pretty) JSON value of the expression.
  const start = out.indexOf('{')
  const end = out.lastIndexOf('}')
  if (start === -1 || end === -1) {
    throw new Error(`could not parse eval output:\n${out}`)
  }
  return JSON.parse(out.slice(start, end + 1))
}

// --- assertion bookkeeping --------------------------------------------------
const results = []
function record(name, pass, detail) {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`)
}

// --- the test ---------------------------------------------------------------
console.log(`worldkit smoke e2e  session=${SESSION}  base=${BASE_URL}`)

// 1) load + handshake
ab(['open', BASE_URL])
ab([
  'wait',
  '--fn',
  "(()=>{try{return !!localStorage.getItem('authToken')}catch(e){return false}})()",
])
const info = evalJson(`(() => {
  const raw = localStorage.getItem('authToken');
  let token = raw; try { token = JSON.parse(raw); } catch(e) {}
  const parts = (token||'').split('.');
  let payload = null; try { payload = JSON.parse(atob(parts[1])); } catch(e) {}
  return { looksJwt: parts.length === 3, hasUserId: !!(payload && payload.userId),
           api: (globalThis.env && globalThis.env.PUBLIC_API_URL) || null };
})()`)
record(
  '1. client loads + WS handshake (non-empty JWT in localStorage)',
  info.looksJwt && info.hasUserId && !!info.api,
  `jwt=${info.looksJwt} userId=${info.hasUserId} api=${info.api}`
)
ab(['screenshot', join(ARTIFACT_DIR, '01-loaded.png')])

// 2) + 3a) unauth 401, visitor glb 403
const up = evalJson(`(async () => {
  const api = globalThis.env.PUBLIC_API_URL;
  let raw = localStorage.getItem('authToken'); let token = raw; try { token = JSON.parse(raw); } catch(e){}
  const mkForm = (name, type) => { const f = new FormData();
    f.append('file', new File([new Uint8Array([1,2,3,4])], name, {type})); return f; };
  const r1 = await fetch(api + '/upload', { method:'POST', body: mkForm('dummy.glb','model/gltf-binary') });
  const r2 = await fetch(api + '/upload', { method:'POST', headers:{Authorization:'Bearer '+token}, body: mkForm('dummy.glb','model/gltf-binary') });
  return { noAuth: r1.status, visitorGlb: r2.status };
})()`)
record('2. unauthenticated upload rejected', up.noAuth === 401, `HTTP ${up.noAuth} (want 401)`)
record('3a. visitor .glb upload rejected', up.visitorGlb === 403, `HTTP ${up.visitorGlb} (want 403)`)

// 3b) become admin via chat, then builder glb -> 200
ab(['press', '/']) // opens + focuses the in-world chat input, types a leading '/'
ab(['type', '.side-chatbox-input', `admin ${ADMIN_CODE}`])
ab(['press', 'Enter'])
ab(['wait', '--text', 'Admin granted!'])
ab(['screenshot', join(ARTIFACT_DIR, '02-admin-granted.png')])

const adminUp = evalJson(`(async () => {
  const api = globalThis.env.PUBLIC_API_URL;
  let raw = localStorage.getItem('authToken'); let token = raw; try { token = JSON.parse(raw); } catch(e){}
  const f = new FormData();
  f.append('file', new File([new Uint8Array([103,108,84,70,1,2,3,4])], 'e2e-admin-upload.glb', {type:'model/gltf-binary'}));
  const r = await fetch(api + '/upload', { method:'POST', headers:{Authorization:'Bearer '+token}, body: f });
  const body = await r.text();
  return { status: r.status, body };
})()`)
record(
  '3b. admin/builder .glb upload accepted',
  adminUp.status === 200,
  `HTTP ${adminUp.status} body=${adminUp.body} (want 200)`
)

// 4) no uncaught page errors
const consoleOut = ab(['console'])
const uncaught = consoleOut
  .split('\n')
  .filter(l => /\[error\]|uncaught|unhandled|\bexception\b/i.test(l))
record('4. no uncaught page errors in console', uncaught.length === 0, uncaught.join(' | ') || '(clean)')

// --- summary ----------------------------------------------------------------
const failed = results.filter(r => !r.pass)
console.log(
  `\n==== ${failed.length === 0 ? 'PASS' : 'FAIL'}: ${results.length - failed.length}/${results.length} assertions ====`
)
console.log(`artifacts: ${ARTIFACT_DIR}`)
// Clean up the per-run browser session (ignore errors).
try {
  ab(['close'])
} catch {}
process.exit(failed.length === 0 ? 0 : 1)
