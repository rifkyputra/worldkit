// World settings that may be read, written and broadcast. Anything else is rejected, so a builder
// (every visitor in Free Build) cannot overwrite internals of the Settings system such as `set`,
// `changes` or `hasAdminCode`. Validators check types only; limits on content are the world's call.

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isNullableString = v => v === null || typeof v === 'string'
const isNullableBoolean = v => v === null || typeof v === 'boolean'
const isNullableFile = v => v === null || (isPlainObject(v) && typeof v.url === 'string')

const VALIDATORS = {
  title: isNullableString,
  desc: isNullableString,
  image: isNullableFile,
  avatar: isNullableFile,
  customAvatars: isNullableBoolean,
  voice: v => v === null || v === 'disabled' || v === 'spatial' || v === 'global',
  rank: v => v === null || v === 0 || v === 1 || v === 2,
  playerLimit: v => v === null || (Number.isInteger(v) && v >= 0),
  ao: isNullableBoolean,
  toneMapping: v => v === null || v === 'aces' || v === 'agx' || v === 'neutral' || v === 'none',
}

// `rank` is the base rank of every player, so changing it hands out permissions: admins only.
const ADMIN_KEYS = new Set(['rank'])

export const SETTINGS_KEYS = Object.freeze(Object.keys(VALIDATORS))

export function requiresAdmin(key) {
  return ADMIN_KEYS.has(key)
}

export function isSettingKey(key) {
  return typeof key === 'string' && Object.hasOwn(VALIDATORS, key)
}

export function validateSetting(key, value) {
  return isSettingKey(key) && VALIDATORS[key](value === undefined ? null : value)
}
