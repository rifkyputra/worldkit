// Read and write the world's `spawn` and `settings` config rows (used by scripts/world-config.mjs).
// Plain ESM with explicit extensions so it runs without the build.
import { isSettingKey, validateSetting } from '../core/settingsSchema.js'

const finite = v => typeof v === 'number' && Number.isFinite(v)

/** Validate a spawn `{ position: [x, y, z], quaternion: [x, y, z, w] }`; returns it with a normalized quaternion. */
export function parseSpawn(value) {
  const { position, quaternion } = value || {}
  if (!Array.isArray(position) || position.length !== 3 || !position.every(finite)) {
    throw new Error('spawn.position must be [x, y, z] numbers')
  }
  if (!Array.isArray(quaternion) || quaternion.length !== 4 || !quaternion.every(finite)) {
    throw new Error('spawn.quaternion must be [x, y, z, w] numbers')
  }
  const len = Math.hypot(...quaternion)
  if (len < 1e-6) throw new Error('spawn.quaternion must not be zero')
  return { position: [...position], quaternion: quaternion.map(q => q / len) }
}

/** Merge a partial settings object into the current one; throws listing every invalid key. */
export function mergeSettings(current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('settings must be an object')
  const bad = Object.keys(patch).filter(key => !validateSetting(key, patch[key]))
  if (bad.length) {
    const why = bad.map(key => (isSettingKey(key) ? `${key} (invalid value)` : `${key} (unknown key)`))
    throw new Error(`invalid settings: ${why.join(', ')}`)
  }
  return { ...current, ...patch }
}

export async function readConfig(db, key) {
  const row = await db('config').where('key', key).first()
  return row ? JSON.parse(row.value) : null
}

export async function writeConfig(db, key, value) {
  const json = JSON.stringify(value)
  const row = await db('config').where('key', key).first()
  if (row) await db('config').where('key', key).update({ value: json })
  else await db('config').insert({ key, value: json })
}
