// Group Lamp - turns on and off with any switch that shares a group with it
// Add a group name to the lamp and to a group-switch.js app in the sidebar.

const bulb = app.create('prim', {
  type: 'sphere',
  size: [0.25],
  position: [0, 1.5, 0],
  color: '#554433',
  emissive: '#ffcc77',
})
app.add(bulb)

function render(on) {
  bulb.emissiveIntensity = on ? 4 : 0
}

if (world.isServer) {
  app.onGroup('setPower', ({ on }) => {
    app.state.on = on // sent to players who join later
    app.send('power', on) // sent to players who are here now
  })
}

if (world.isClient) {
  render(!!app.state.on)
  app.on('power', on => {
    app.state.on = on
    render(on)
  })
}
