import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLIENT_FRAME_BUDGET, FrameBudget, SERVER_FRAME_BUDGET } from '../src/core/extras/FrameBudget.js'

const opts = { budgetMs: 10, windowFrames: 100 }

function frame(budget, ms) {
  budget.add(ms)
  return budget.endFrame()
}

test('defaults match the documented numbers', () => {
  assert.deepEqual(CLIENT_FRAME_BUDGET, { budgetMs: 10, windowFrames: 180 })
  assert.deepEqual(SERVER_FRAME_BUDGET, { budgetMs: 15, windowFrames: 90 })
})

test('one huge spike never trips it', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 1000; i++) {
    // a 5 s stall once, cheap frames otherwise: the average goes far over budget for a whole window
    assert.equal(frame(budget, i === 150 ? 5000 : 1), false, `frame ${i}`)
  }
})

test('a few slow frames in a row do not trip it', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 300; i++) {
    const ms = i % 100 < 10 ? 200 : 1 // 10 % of frames slow
    assert.equal(frame(budget, ms), false, `frame ${i}`)
  }
})

test('a sustained overrun trips once the window is full', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 99; i++) {
    assert.equal(frame(budget, 30), false, 'not judged before the window is full')
  }
  assert.equal(frame(budget, 30), true)
  assert.equal(budget.average, 30)
})

test('several hook calls in one frame add up', () => {
  const budget = new FrameBudget(opts)
  let tripped = false
  for (let i = 0; i < 100; i++) {
    budget.add(4) // fixedUpdate
    budget.add(4) // update
    budget.add(4) // lateUpdate
    tripped = budget.endFrame()
  }
  assert.equal(tripped, true)
  assert.ok(Math.abs(budget.average - 12) < 1e-9)
})

test('just under budget never trips', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 1000; i++) {
    assert.equal(frame(budget, 9.9), false)
  }
})

test('slow every other frame trips', () => {
  const budget = new FrameBudget(opts)
  let tripped = false
  for (let i = 0; i < 100; i++) tripped = frame(budget, i % 2 ? 200 : 0)
  assert.equal(tripped, true)
})

test('an app that gets slow later trips after its slow frames fill the window', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 500; i++) assert.equal(frame(budget, 1), false)
  let trippedAt = -1
  for (let i = 0; i < 100; i++) {
    if (frame(budget, 50)) {
      trippedAt = i
      break
    }
  }
  // needs a quarter of the window over budget and the average over budget
  assert.ok(trippedAt >= 24 && trippedAt < 100, `tripped at ${trippedAt}`)
})

test('reset after a restart starts from an empty window', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 100; i++) frame(budget, 30)
  budget.add(5) // a partial frame before the restart is dropped too
  budget.reset()
  assert.equal(budget.average, 0)
  for (let i = 0; i < 99; i++) {
    assert.equal(frame(budget, 30), false, 'a restarted app gets a full window again')
  }
  assert.equal(frame(budget, 30), true)
})

test('recovers when the app gets fast again', () => {
  const budget = new FrameBudget(opts)
  for (let i = 0; i < 99; i++) frame(budget, 30)
  for (let i = 0; i < 300; i++) frame(budget, 1)
  assert.ok(Math.abs(budget.average - 1) < 1e-9)
  assert.equal(budget.over, 0)
})
