import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_ONE_SHOTS,
  createPlayTracker,
  createSoundLimiter,
  fadeValueAt,
  normalizeFade,
  normalizeSoundOptions,
} from '../src/core/extras/sound.js'

test('limiter: at the cap the oldest sound is stolen so the newest plays', () => {
  const limiter = createSoundLimiter(3)
  const stolen = []
  const releases = [0, 1, 2].map(i => limiter.acquire(() => stolen.push(i)))
  assert.equal(limiter.active, 3)
  assert.deepEqual(stolen, [])
  const release = limiter.acquire(() => stolen.push(3))
  assert.equal(typeof release, 'function')
  assert.deepEqual(stolen, [0], 'oldest stolen, once')
  assert.equal(limiter.active, 3)
  releases[0]() // the stolen sound ending later must not free anyone else's slot
  assert.equal(limiter.active, 3)
  limiter.acquire(() => stolen.push(4))
  assert.deepEqual(stolen, [0, 1], 'next oldest goes next')
})

test('limiter: a release frees its slot only once', () => {
  const limiter = createSoundLimiter(2)
  const release = limiter.acquire()
  limiter.acquire()
  release()
  release()
  assert.equal(limiter.active, 1)
})

test('limiter: a burst from a script loop never exceeds the default cap', () => {
  const limiter = createSoundLimiter()
  let stolen = 0
  for (let i = 0; i < 1000; i++) {
    limiter.acquire(() => stolen++)
    assert.ok(limiter.active <= MAX_ONE_SHOTS)
  }
  assert.equal(limiter.active, MAX_ONE_SHOTS)
  assert.equal(stolen, 1000 - MAX_ONE_SHOTS)
})

test('play tracker: a play that ends by itself fires once', () => {
  const plays = createPlayTracker()
  const id = plays.begin()
  assert.equal(plays.ended(id), true)
  assert.equal(plays.ended(id), false)
})

test('play tracker: stop or pause before the end means no onEnd', () => {
  const plays = createPlayTracker()
  const id = plays.begin()
  plays.cancel() // stop() or pause()
  assert.equal(plays.isCurrent(id), false)
  assert.equal(plays.ended(id), false)
})

test('play tracker: only the latest play may fire onEnd', () => {
  const plays = createPlayTracker()
  const first = plays.begin()
  plays.cancel() // play(true) stops the first one
  const second = plays.begin()
  assert.equal(plays.ended(first), false)
  assert.equal(plays.ended(second), true)
})

test('fade: accepts volumes and durations >= 0', () => {
  assert.deepEqual(normalizeFade(0, 2), { volume: 0, seconds: 2 })
  assert.deepEqual(normalizeFade(1.5, 0), { volume: 1.5, seconds: 0 })
})

test('fade: rejects bad volume or seconds', () => {
  for (const [volume, seconds] of [
    [-0.1, 1],
    [NaN, 1],
    [Infinity, 1],
    ['1', 1],
    [undefined, 1],
    [1, -1],
    [1, NaN],
    [1, Infinity],
    [1, '2'],
    [1, undefined],
  ]) {
    assert.throws(() => normalizeFade(volume, seconds), /\[audio\] fade/, `${volume}, ${seconds}`)
  }
})

test('fade position: linear between start and end, clamped outside', () => {
  const fade = { from: 1, to: 0, start: 10, end: 12 }
  assert.equal(fadeValueAt(fade, 9), 1)
  assert.equal(fadeValueAt(fade, 10), 1)
  assert.equal(fadeValueAt(fade, 11), 0.5)
  assert.equal(fadeValueAt(fade, 12), 0)
  assert.equal(fadeValueAt(fade, 20), 0)
  assert.equal(fadeValueAt({ from: 0, to: 1, start: 5, end: 5 }, 5), 1)
})

test('playSound options: defaults are a non-spatial sfx at full volume', () => {
  assert.deepEqual(normalizeSoundOptions(), {
    position: null,
    volume: 1,
    group: 'sfx',
    spatial: false,
    playbackRate: 1,
  })
})

test('playSound options: a position makes it spatial unless spatial is false', () => {
  const vec = { isVector3: true, x: 1, y: 2, z: 3 }
  assert.deepEqual(normalizeSoundOptions({ position: vec }).position, [1, 2, 3])
  assert.equal(normalizeSoundOptions({ position: [4, 5, 6] }).spatial, true)
  assert.equal(normalizeSoundOptions({ position: [4, 5, 6], spatial: false }).spatial, false)
})

test('playSound options: rejects bad input', () => {
  for (const options of [
    null,
    'loud',
    { position: [1, 2] },
    { position: [1, 2, NaN] },
    { position: { x: 1, y: 2, z: 3 } },
    { volume: -1 },
    { volume: '1' },
    { group: 'voice' },
    { spatial: 'yes' },
    { spatial: true },
    { playbackRate: 0 },
    { playbackRate: Infinity },
  ]) {
    assert.throws(() => normalizeSoundOptions(options), /\[playSound\]/, JSON.stringify(options))
  }
})
