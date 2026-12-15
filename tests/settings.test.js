import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_KEYS, isSettingKey, validateSetting } from '../src/core/settingsSchema.js'

test('every key the Sidebar writes is allowed', () => {
  for (const key of ['title', 'desc', 'image', 'avatar', 'customAvatars', 'voice', 'playerLimit', 'ao', 'rank', 'toneMapping']) {
    assert.ok(SETTINGS_KEYS.includes(key), key)
  }
})

test('internal and unknown keys are rejected', () => {
  for (const key of ['set', 'modify', 'changes', 'hasAdminCode', 'world', '__proto__', 'constructor', 'model', '', null, 1]) {
    assert.equal(isSettingKey(key), false, String(key))
    assert.equal(validateSetting(key, 'x'), false, String(key))
  }
})

test('valid values pass', () => {
  const file = { type: 'avatar', name: 'a.vrm', url: 'asset://abc.vrm' }
  const ok = [
    ['title', 'chill6'], ['title', null], ['desc', ''], ['image', file], ['avatar', null], ['avatar', file],
    ['customAvatars', true], ['ao', false], ['voice', 'spatial'], ['voice', 'disabled'], ['rank', 0], ['rank', 2],
    ['playerLimit', 0], ['playerLimit', 20], ['playerLimit', null], ['ao', undefined],
    ['toneMapping', 'aces'], ['toneMapping', 'agx'], ['toneMapping', 'neutral'], ['toneMapping', 'none'], ['toneMapping', null],
  ]
  for (const [k, v] of ok) assert.equal(validateSetting(k, v), true, `${k}=${JSON.stringify(v)}`)
})

test('invalid values fail', () => {
  const bad = [
    ['title', 5], ['title', 'x'.repeat(201)], ['image', 'asset://a.png'], ['avatar', { name: 'a' }], ['avatar', []],
    ['customAvatars', 'yes'], ['voice', 'loud'], ['rank', 3], ['rank', '1'], ['playerLimit', -1],
    ['playerLimit', 1.5], ['playerLimit', '20'], ['ao', 1], ['toneMapping', 'filmic'], ['toneMapping', true],
  ]
  for (const [k, v] of bad) assert.equal(validateSetting(k, v), false, `${k}=${JSON.stringify(v)}`)
})
