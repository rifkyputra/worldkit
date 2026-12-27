import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { loadSource } from './helpers/loadSource.js'

let src

before(async () => {
  src = await loadSource(`
    export { App } from './src/core/entities/App.js'
    export { Apps } from './src/core/systems/Apps.js'
    export { Entities } from './src/core/systems/Entities.js'
    export { Events } from './src/core/systems/Events.js'
    export { Groups } from './src/core/systems/Groups.js'
    export { createNode } from './src/core/extras/createNode.js'
  `)
})

// A world with the real app, group and event code, and stubs for loading and the network.
function makeWorld() {
  const scripts = {}
  const packets = []
  const world = {
    network: { id: 0, isServer: true, isClient: false, send: (...args) => packets.push(args) },
    networkRate: 1 / 8,
    setHot() {},
    emit() {},
    blueprints: { get: id => ({ id, version: 0, model: 'asset://m.glb', script: id, props: {}, name: id }) },
    loader: {
      get: (type, url) => (type === 'script' ? { exec: scripts[url] } : { toNodes: () => src.createNode('group') }),
    },
  }
  world.apps = new src.Apps(world)
  world.events = new src.Events(world)
  world.groups = new src.Groups(world)
  world.entities = new src.Entities(world)
  const add = (id, script, groups) => {
    scripts[id] = script
    return world.entities.add({
      id,
      type: 'app',
      blueprint: id,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      scale: [1, 1, 1],
      mover: null,
      uploader: null,
      state: {},
      groups,
    })
  }
  const lookup = name => [...world.groups.getIds(name)]
  // sends from the script of an app of its own
  const send = (...args) => {
    let api
    const sender = add('sender', w => (api = w))
    api.emitGroup(...args)
    world.entities.remove(sender.data.id)
  }
  return { world, add, send, lookup, packets }
}

function quiet(t) {
  return t.mock.method(console, 'error', () => {}).mock
}

test('G-A: each member reacts once, others do not, and nothing is sent over the network', () => {
  const { add, send, packets } = makeWorld()
  const heard = []
  const lamp = id => (world, app) => {
    app.onGroup('setPower', data => heard.push([id, data]))
  }
  add('a', (world, app) => {
    app.addToGroup('lights')
    app.addToGroup('lights')
    lamp('a')(world, app)
  })
  add('b', lamp('b'), ['lights'])
  add('c', lamp('c'))
  send('lights', 'setPower', { on: true })
  assert.deepEqual(heard, [
    ['a', { on: true }],
    ['b', { on: true }],
  ])
  assert.deepEqual(packets, [])
})

test('G-B: rebuilding or removing an app leaves no membership or listener behind', () => {
  const { world, add, send, lookup } = makeWorld()
  const heard = []
  const lamp = id => (world, app) => {
    app.addToGroup('extra')
    app.onGroup('setPower', () => heard.push(id))
  }
  const a = add('a', lamp('a'), ['lights'])
  add('b', lamp('b'), ['lights'])
  for (let i = 0; i < 10; i++) a.build()
  world.entities.remove('b')
  send(['lights', 'extra'], 'setPower')
  assert.deepEqual(heard, ['a'])
  assert.deepEqual(lookup('lights'), ['a'])
  assert.deepEqual(lookup('extra'), ['a'])
  world.entities.remove('a')
  assert.equal(world.groups.members.size, 0)
})

test('G-C: a handler that throws does not stop the others, and no other listener fires', t => {
  const { world, add, send } = makeWorld()
  const errors = quiet(t)
  const heard = []
  add('a', (w, app) => app.onGroup('ping', () => assert.fail('broken handler')), ['g'])
  add('b', (w, app) => app.onGroup('ping', () => heard.push('group')), ['g'])
  add(
    'c',
    (w, app) => {
      app.on('ping', () => heard.push('app.on'))
      w.on('ping', () => heard.push('world.on'))
    },
    ['g']
  )
  send('g', 'ping')
  assert.deepEqual(heard, ['group'])
  assert.equal(errors.callCount(), 1)
  send('g', 'destroy')
  assert.equal(errors.callCount(), 2, 'engine event names are refused')
  assert.deepEqual([...world.groups.getIds('g')], ['a', 'b', 'c'])
})

test('G-D: linked copies can be in different groups, changed without restarting the script', () => {
  const { add, send, lookup } = makeWorld()
  const heard = []
  let starts = 0
  const lamp = (world, app) => {
    starts++
    app.onGroup('setPower', () => heard.push(app.instanceId))
  }
  const left = add('left', lamp)
  add('right', lamp, ['bar'])
  left.modify({ groups: ['kitchen'] })
  send('kitchen', 'setPower')
  assert.deepEqual(heard, ['left'])
  left.modify({ groups: ['bar'] })
  send('bar', 'setPower')
  assert.deepEqual(heard, ['left', 'right', 'left'])
  assert.deepEqual(lookup('kitchen'), [])
  assert.equal(starts, 2)
})

test('an app in several matching groups hears a message once, with the sender and groups', () => {
  const { add, send } = makeWorld()
  const calls = []
  add('a', (w, app) => app.onGroup('ping', (data, info) => calls.push(info)), ['x', 'y', 'z'])
  send(['x', 'y', 'x'], 'ping')
  assert.deepEqual(calls, [{ senderId: 'sender', groups: ['x', 'y'] }])
})

test('each app gets its own copy of the data', () => {
  const { add, send } = makeWorld()
  const seen = []
  const script = (w, app) =>
    app.onGroup('ping', data => {
      seen.push(data.list.length)
      data.list.push('changed')
    })
  add('a', script, ['g'])
  add('b', script, ['g'])
  const data = { list: [1] }
  send('g', 'ping', data)
  assert.deepEqual(seen, [1, 1])
  assert.deepEqual(data, { list: [1] })
  assert.throws(() => send('g', 'ping', { fn: () => {} }), 'functions cannot be copied')
})

test('an app removed by an earlier handler is skipped', () => {
  const { world, add, send } = makeWorld()
  const heard = []
  add('a', (w, app) => app.onGroup('ping', () => world.entities.remove('b')), ['g'])
  add('b', (w, app) => app.onGroup('ping', () => heard.push('b')), ['g'])
  send('g', 'ping')
  assert.deepEqual(heard, [])
})

test('a script can only remove the groups it added itself', () => {
  const { add, lookup } = makeWorld()
  let app
  add('a', (w, api) => (app = api), ['assigned'])
  app.addToGroup('own')
  assert.deepEqual(app.groups, ['assigned', 'own'])
  app.removeFromGroup('own')
  app.removeFromGroup('assigned')
  assert.deepEqual(app.groups, ['assigned'])
  assert.deepEqual(lookup('own'), [])
  assert.deepEqual(lookup('assigned'), ['a'])
  assert.throws(() => app.addToGroup('$scene'))
})

test('a crashed app leaves its groups, and a removed one cannot join again', t => {
  const { world, add, lookup } = makeWorld()
  quiet(t)
  add('crashes', () => assert.fail('broken script'), ['g'])
  assert.deepEqual(lookup('g'), [])
  let app
  add('removed', (w, api) => (app = api), ['g'])
  world.entities.remove('removed')
  app.addToGroup('g')
  assert.deepEqual(lookup('g'), [])
})
