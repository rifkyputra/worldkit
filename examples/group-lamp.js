// Group Lamp - turns on and off with any switch that shares a group with it
// Give the lamp a label, then add a group name to the lamp and to a group-switch.js app in the sidebar.

app.configure([{ key: 'label', type: 'text', label: 'Lamp label', placeholder: 'Enter label', required: true }])

const stand = app.create('prim', {
  type: 'cylinder',
  size: [0.05, 0.3, 1.6],
  position: [0, 0.8, 0],
  color: '#4a4f57',
})
app.add(stand)

const bulb = app.create('prim', {
  type: 'sphere',
  size: [0.3],
  position: [0, 1.8, 0],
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
  if (props.label) {
    const sign = app.create('ui', {
      width: 240,
      height: 40,
      size: 0.01,
      position: [0, 2.2, 0],
      pivot: 'bottom-center',
      billboard: 'full',
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
    })
    sign.add(app.create('uitext', { value: props.label, fontSize: 24, color: 'white', textAlign: 'center' }))
    app.add(sign)
  }
  render(!!app.state.on)
  app.on('power', on => {
    app.state.on = on
    render(on)
  })
}
