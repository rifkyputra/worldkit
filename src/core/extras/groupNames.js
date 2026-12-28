export const MAX_GROUPS = 16
export const MAX_GROUP_NAME = 32

/** Names starting with `$` are reserved for the engine. */
export function isGroupName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= MAX_GROUP_NAME &&
    name === name.trim() &&
    !name.startsWith('$')
  )
}

/**
 * Clean a list of group names assigned to an app: trimmed, without duplicates.
 * Returns null when the list must be rejected.
 */
export function normalizeGroups(value) {
  if (!Array.isArray(value) || value.length > MAX_GROUPS) return null
  const names = new Set()
  for (const item of value) {
    const name = typeof item === 'string' ? item.trim() : item
    if (!isGroupName(name)) return null
    names.add(name)
  }
  return [...names]
}
