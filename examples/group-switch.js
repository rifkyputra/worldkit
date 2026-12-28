// Group Switch - turns every group-lamp.js app that shares a group with it on and off
// Add a group name to the switch and to the lamps in the sidebar.

const MAX_DISTANCE = 6

if (world.isServer) {
  app.on('toggle', (_, playerId) => {
    // clients can send anything at any time, so check that the player is really next to the switch
    const player = world.getPlayer(playerId)
    if (!player || player.position.distanceTo(app.position) > MAX_DISTANCE) return
    app.state.on = !app.state.on
    world.emitGroup(app.groups, 'setPower', { on: app.state.on })
  })
}

if (world.isClient) {
  const action = app.create('action', {
    label: 'Switch',
    distance: 3,
    position: [0, 1, 0],
    onTrigger: () => app.send('toggle'),
  })
  app.add(action)
}
