import { loadSource } from './loadSource.js'

export function loadAppSource() {
  return loadSource(`
    export { App } from './src/core/entities/App.js'
    export { Apps } from './src/core/systems/Apps.js'
    export { Blueprints } from './src/core/systems/Blueprints.js'
    export { ClientChecks } from './src/core/systems/ClientChecks.js'
    export { Entities } from './src/core/systems/Entities.js'
    export { Events } from './src/core/systems/Events.js'
    export { Groups } from './src/core/systems/Groups.js'
    export { createNode } from './src/core/extras/createNode.js'
  `)
}

/** A world with the real app, blueprint, group and event code, and stubs for loading and the network. */
export function makeAppWorld(src) {
  const scripts = {}
  const models = { 'asset://m.glb': [] } // url -> node ids
  const packets = []
  const makeModel = ids => {
    const root = src.createNode('group')
    for (const id of ids) root.add(src.createNode('group', { id }))
    return root
  }
  const world = {
    network: { id: 0, isServer: true, isClient: false, send: (...args) => packets.push(args) },
    networkRate: 1 / 8,
    setHot() {},
    emit() {},
    loader: {
      get: (type, url) =>
        type === 'script' ? { exec: scripts[url] } : { toNodes: () => makeModel(models[url] || []) },
    },
  }
  world.apps = new src.Apps(world)
  world.events = new src.Events(world)
  world.groups = new src.Groups(world)
  world.blueprints = new src.Blueprints(world)
  world.entities = new src.Entities(world)
  const place = (id, blueprint, extra) =>
    world.entities.add({
      id,
      type: 'app',
      blueprint,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      scale: [1, 1, 1],
      mover: null,
      uploader: null,
      state: {},
      ...extra,
    })
  // an app with a blueprint of its own. `script` is called with (world, app, fetch, props)
  const add = (id, script, extra) => {
    scripts[id] = script
    world.blueprints.add({ id, version: 0, name: id, model: 'asset://m.glb', script: id, props: {} })
    return place(id, id, extra)
  }
  return { world, models, packets, add, place }
}
