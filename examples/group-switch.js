// Group Switch - turns every group-lamp.js app that shares a group with it on and off
// Add a group name to the switch and to the lamps in the sidebar.

const MAX_DISTANCE = 6

const box = app.create('prim', {
  type: 'box',
  size: [0.5, 1, 0.3],
  position: [0, 0.5, 0],
  color: '#4a4f57',
})
app.add(box)

// green while the switch is on
const light = app.create('prim', {
  type: 'box',
  size: [0.2, 0.2, 0.05],
  position: [0, 0.75, 0.16],
  color: '#22332a',
  emissive: '#33ff88',
})
app.add(light)

function render(on) {
  light.emissiveIntensity = on ? 2 : 0
}

if (world.isServer) {
  app.on('toggle', (_, playerId) => {
    // clients can send anything at any time, so check that the player is really next to the switch
    const player = world.getPlayer(playerId)
    if (!player || player.position.distanceTo(app.position) > MAX_DISTANCE) return
    app.state.on = !app.state.on
    app.send('power', app.state.on)
    world.emitGroup(app.groups, 'setPower', { on: app.state.on })
  })
}

if (world.isClient) {
  const action = app.create('action', {
    label: 'Switch',
    distance: 3,
    position: [0, 1.3, 0],
    onTrigger: () => app.send('toggle'),
  })
  app.add(action)
  render(!!app.state.on)
  app.on('power', on => {
    app.state.on = on
    render(on)
  })
}
