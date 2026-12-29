import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { loadSource } from './helpers/loadSource.js'

let ClientNetwork, ClientBuilder, exportApp

before(async () => {
  ;({ ClientNetwork, ClientBuilder, exportApp } = await loadSource(`
    export { ClientNetwork } from './src/core/systems/ClientNetwork.js'
    export { ClientBuilder } from './src/core/systems/ClientBuilder.js'
    export { exportApp } from './src/core/extras/appTools.js'
  `))
})

function makeClient(t, refuse) {
  const uploads = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/upload-check')) return Response.json({ exists: false })
    const { name } = options.body.get('file')
    uploads.push(name)
    if (refuse?.(name)) return Response.json({ error: `refused ${name}` }, { status: 415 })
    return Response.json({ ok: true })
  })
  const messages = []
  const network = new ClientNetwork({ chat: { add: msg => messages.push(msg.body) } })
  network.apiUrl = 'http://world/api'
  return { network, uploads, messages }
}

const script = () => new File(['app.on("update", () => {})'], 'script.js', { type: 'text/plain' })

test('F-G: a refused upload of any type is shown to the builder and throws', async t => {
  const { network, messages } = makeClient(t, () => true)
  await assert.rejects(network.upload(script()), /refused script\.js/)
  await assert.rejects(network.upload(new File(['x'], 'picture.png')), /refused picture\.png/)
  assert.deepEqual(messages, ['refused script.js', 'refused picture.png'])
})

test('an accepted upload shows nothing', async t => {
  const { network, uploads, messages } = makeClient(t)
  await network.upload(script())
  assert.deepEqual(uploads, ['script.js'])
  assert.deepEqual(messages, [])
})

for (const refused of [true, false]) {
  test(`F-G: replacing the scene with a ${refused ? 'refused' : 'good'} script`, async t => {
    t.mock.method(console, 'error', () => {})
    const { network } = makeClient(t, () => refused)
    const sent = []
    network.send = (name, data) => sent.push([name, data])
    const scene = { id: '$scene', version: 3, script: 'asset://old.js' }
    const modified = []
    const world = {
      network,
      loader: { insert() {} },
      ui: { confirm: async () => true },
      blueprints: { getScene: () => scene, modify: change => modified.push(change) },
    }
    network.world.blueprints = world.blueprints
    const hyp = await exportApp({ name: 'Scene', script: 'asset://new.js', props: {}, scene: true }, async () =>
      script()
    )
    await ClientBuilder.prototype.addApp.call({ world }, hyp)
    assert.equal(modified.length, refused ? 0 : 1)
    assert.equal(sent.length, refused ? 0 : 1)
    if (!refused) assert.equal(sent[0][1].script, 'asset://new.js')
  })
}
