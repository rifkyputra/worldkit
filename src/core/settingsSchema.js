// World settings that may be read, written and broadcast. Anything else is rejected, so a builder
// (every visitor in Free Build) cannot overwrite internals of the Settings system such as `set`,
// `changes` or `hasAdminCode`.

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isNullableString = max => v => v === null || (typeof v === 'string' && v.length <= max)
const isNullableBoolean = v => v === null || typeof v === 'boolean'
const isNullableFile = v => v === null || (isPlainObject(v) && typeof v.url === 'string' && v.url.length <= 2000)

const VALIDATORS = {
  title: isNullableString(200),
  desc: isNullableString(2000),
  image: isNullableFile,
  avatar: isNullableFile,
  customAvatars: isNullableBoolean,
  voice: v => v === null || v === 'disabled' || v === 'spatial' || v === 'global',
  rank: v => v === null || v === 0 || v === 1 || v === 2,
  playerLimit: v => v === null || (Number.isInteger(v) && v >= 0 && v <= 10000),
  ao: isNullableBoolean,
  toneMapping: v => v === null || v === 'aces' || v === 'agx' || v === 'neutral' || v === 'none',
}

export const SETTINGS_KEYS = Object.freeze(Object.keys(VALIDATORS))

export function isSettingKey(key) {
  return typeof key === 'string' && Object.hasOwn(VALIDATORS, key)
}

export function validateSetting(key, value) {
  return isSettingKey(key) && VALIDATORS[key](value === undefined ? null : value)
}
