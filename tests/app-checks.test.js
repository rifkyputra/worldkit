import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { findIssues, isFieldVisible } from '../src/core/extras/appChecks.js'
import { loadAppSource, makeAppWorld } from './helpers/appWorld.js'

let src

before(async () => {
  src = await loadAppSource()
})

const missingFields = (fields, props) =>
  findIssues({ fields, props, requiredNodes: [], nodeIds: new Set() }).map(issue => issue.field)

test('a required field is missing when empty or blank, but not when it is 0 or false', () => {
  const text = { key: 'v', type: 'text', required: true }
  for (const v of [undefined, null, '', '  \n', NaN]) assert.deepEqual(missingFields([text], { v }), ['v'])
  for (const v of ['a', 0, false]) assert.deepEqual(missingFields([text], { v }), [])
  const file = { key: 'v', type: 'file', required: true }
  assert.deepEqual(missingFields([file], { v: {} }), ['v'])
  assert.deepEqual(missingFields([file], { v: { url: 'asset://a.mp3' } }), [])
  assert.deepEqual(missingFields([{ key: 'v', type: 'text' }], {}), [], 'not required')
  assert.deepEqual(missingFields([{ key: 'v', type: 'section', required: true }], {}), [], 'holds no value')
})

test('V-C: a field the sidebar does not show raises no issue', () => {
  const when = [{ key: 'mode', op: 'eq', value: 'custom' }]
  const field = { key: 'v', type: 'text', required: true, when }
  assert.equal(isFieldVisible(field, { mode: 'custom' }), true)
  assert.deepEqual(missingFields([field], { mode: 'auto' }), [])
  assert.deepEqual(missingFields([field], { mode: 'custom' }), ['v'])
  assert.deepEqual(missingFields([{ ...field, when: undefined, hidden: true }], {}), [])
})

test('issues never include the value of a prop', () => {
  const fields = [{ key: 'token', type: 'number', label: 'Token', required: true }]
  const issues = findIssues({ fields, props: { token: '   ', other: 'secret' }, requiredNodes: [], nodeIds: new Set() })
  assert.deepEqual(issues, [
    { code: 'required-field', severity: 'warning', message: 'Token is required.', field: 'token' },
  ])
})

function makeWorld({ builder = true } = {}) {
  const made = makeAppWorld(src)
  const { world } = made
  world.builder = { canBuild: () => builder }
  world.checks = new src.ClientChecks(world)
  return { ...made, report: id => world.checks.getReport(id) }
}

const lampScript = (world, app) => {
  app.configure([{ key: 'label', type: 'text', label: 'Lamp label', required: true }])
  app.validate({ requiredNodes: ['Bulb'] })
}

test('V-B: fixing a shared blueprint clears every linked app, and reading a report changes nothing', () => {
  const { world, models, packets, add, place, report } = makeWorld()
  models['asset://bulb.glb'] = ['Bulb']
  let runs = 0
  add('left', (w, app) => {
    runs++
    lampScript(w, app)
  })
  place('right', 'left')
  for (const id of ['left', 'right']) {
    assert.equal(report(id).status, 'issues')
    assert.deepEqual(
      report(id).issues.map(issue => issue.field || issue.node),
      ['label', 'Bulb']
    )
  }
  world.blueprints.modify({ id: 'left', version: 1, props: { label: 'Porch' }, model: 'asset://bulb.glb' })
  const runsAfterFix = runs
  for (const id of ['left', 'right', 'left', 'right']) {
    const { status, issues, version, blueprintId } = report(id)
    assert.deepEqual(
      { status, issues, version, blueprintId },
      { status: 'passed', issues: [], version: 1, blueprintId: 'left' }
    )
  }
  assert.equal(runs, runsAfterFix)
  assert.deepEqual(packets, [])
})

test('a frame of the engine loop checks nothing', () => {
  const { world, add } = makeWorld()
  add('a', lampScript)
  world.checks.on('change', () => assert.fail('checked without a build'))
  for (const hook of ['preTick', 'preFixedUpdate', 'fixedUpdate', 'postFixedUpdate', 'preUpdate', 'update']) {
    world.checks[hook](0.1)
  }
  for (const hook of ['postUpdate', 'lateUpdate', 'postLateUpdate', 'commit', 'postTick']) world.checks[hook](0.1)
})

test('a field with an initial value starts filled in', () => {
  const { add, report } = makeWorld()
  add('a', (w, app) => app.configure([{ key: 'label', type: 'text', initial: 'Lamp', required: true }]))
  assert.equal(report('a').status, 'passed')
})

test('a node the script moved out of the app still counts, as it is in the model', () => {
  const { models, add, report } = makeWorld()
  models['asset://m.glb'] = ['Bulb']
  add('a', (w, app) => {
    app.remove(app.get('Bulb'))
    app.validate({ requiredNodes: ['Bulb'] })
  })
  assert.equal(report('a').status, 'passed')
})

test('V-C: only a finished check with something to check can pass', async t => {
  t.mock.method(console, 'error', () => {})
  const { world, add, place, report } = makeWorld()
  add('plain', () => {})
  assert.equal(report('plain').status, 'unchecked')
  add('broken', (w, app) => {
    lampScript(w, app)
    assert.fail('broken script')
  })
  assert.equal(report('broken').status, 'crashed')
  assert.deepEqual(report('broken').issues, [])
  add('lamp', lampScript)
  place('uploading', 'lamp', { uploader: 'someone else' })
  assert.equal(report('uploading').status, 'loading')
  world.blueprints.modify({ id: 'lamp', version: 1, disabled: true })
  assert.equal(report('lamp').status, 'unchecked')
  // a slow model
  const { get } = world.loader
  let finish
  world.loader.get = (type, url) => (url === 'asset://slow.glb' ? null : get(type, url))
  world.loader.load = () => new Promise(resolve => (finish = () => resolve(get('model', 'asset://slow.glb'))))
  world.blueprints.modify({ id: 'lamp', version: 2, disabled: false, model: 'asset://slow.glb' })
  assert.equal(report('lamp').status, 'loading')
  world.entities.remove('uploading')
  world.entities.remove('lamp')
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(report('lamp'), null, 'a build that finishes after removal leaves no report')
})

test('a replaced build does not overwrite the newer report', async () => {
  const { world, models, add, report } = makeWorld()
  models['asset://bulb.glb'] = ['Bulb']
  add('lamp', lampScript)
  const { get } = world.loader
  let finish
  world.loader.get = (type, url) => (url === 'asset://slow.glb' ? null : get(type, url))
  world.loader.load = () => new Promise(resolve => (finish = () => resolve(get('model', 'asset://slow.glb'))))
  world.blueprints.modify({ id: 'lamp', version: 1, model: 'asset://slow.glb' })
  world.blueprints.modify({ id: 'lamp', version: 2, model: 'asset://bulb.glb', props: { label: 'Porch' } })
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(report('lamp').status, 'passed')
  assert.equal(report('lamp').version, 2)
})

test('declaring checks later updates the report', () => {
  const { add, report } = makeWorld()
  let app
  add('a', (w, api) => (app = api))
  app.validate({ requiredNodes: ['Bulb'] })
  assert.equal(report('a').status, 'issues')
  app.validate({})
  assert.equal(report('a').status, 'unchecked')
  assert.throws(() => app.validate({ requiredNodes: 'Bulb' }))
})

test('V-D: visitors get no report, and app scripts have no way to read one', () => {
  const { add, report } = makeWorld({ builder: false })
  let api
  add('a', (world, app) => {
    lampScript(world, app)
    api = { world, app }
  })
  assert.equal(report('a'), null)
  assert.equal(api.app.validate({ requiredNodes: ['Bulb'] }), undefined)
  for (const name of ['checks', 'validate', 'getReport']) assert.equal(api.world[name], undefined)
  assert.equal(api.app.getReport, undefined)
})
