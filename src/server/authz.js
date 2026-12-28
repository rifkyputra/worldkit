/**
 * Server-side authorization helpers.
 *
 * Upstream trusted the client for several packets. In particular `entityModified` applied whatever
 * fields a client sent to any entity, so a visitor could set `rank` on its own player entity and
 * become admin, bypassing ADMIN_CODE. These helpers enforce what a given socket may change.
 *
 * See docs/design/2026-12-15-hardened-hyperfy-fork.md (finding #1).
 */
import { normalizeGroups } from '../core/extras/groupNames.js'

// Fields a player may change on THEIR OWN player entity. Note `rank` and `health` are intentionally
// absent: rank changes go only through the admin-gated `modifyRank` / `/admin` paths, and health is
// changed only by server scripts (`player.damage()` / `player.heal()` / `player.respawn()`).
// `ef` (effect) is further limited by `allowEffectChange` below.
const PLAYER_SELF_FIELDS = new Set([
  'id', // identity, not a mutation
  't', // teleport flag
  'p', // position
  'q', // quaternion
  'm', // mode
  'a', // axis
  'g', // gaze
  'e', // emote
  'ef', // effect
  'name',
  'avatar',
  'sessionAvatar',
])

// Fields a builder may change on an app entity.
const APP_BUILDER_FIELDS = new Set([
  'id',
  'blueprint',
  'uploader',
  'mover',
  'position',
  'quaternion',
  'scale',
  'pinned',
  'state',
  'groups',
])

/**
 * Decide whether `socket` may apply an `entityModified` packet to `entity`, and return the sanitized
 * subset of `data` that is allowed. Returns null when the modification must be rejected entirely.
 */
export function sanitizeEntityModify(socket, entity, data) {
  if (!entity || !data || typeof data !== 'object') return null
  const player = socket.player

  if (entity.isPlayer) {
    // Only your own player entity, and never fields outside the self-allowlist (so not `rank`).
    if (entity.data.id !== player.data.id) return null
    const out = pick(data, PLAYER_SELF_FIELDS)
    if ('ef' in out && !allowEffectChange(entity, out.ef)) delete out.ef
    return out
  }

  if (entity.isApp) {
    if (!player.isBuilder()) return null
    const out = pick(data, APP_BUILDER_FIELDS)
    sanitizeGroups(out)
    return out
  }

  // Unknown entity kind: refuse.
  return null
}

/**
 * An effect applied by a server script (`player.serverEffect`, set in createPlayerProxy) is owned by
 * the server while it is active: the client may not replace or clear it, except clearing (`null`) a
 * `cancellable` one, which is how a player cancels it by moving. Client-applied effects are free.
 * See docs/design/2026-12-23-player-gameplay-calls.md.
 */
export function allowEffectChange(entity, ef) {
  const serverEffect = entity.serverEffect
  if (!serverEffect || entity.data.effect !== serverEffect) return true
  return ef === null && !!serverEffect.cancellable
}

/** Clean `data.groups` in place, or drop it when it is not a valid list of group names. */
export function sanitizeGroups(data) {
  if (!('groups' in data)) return
  const groups = normalizeGroups(data.groups)
  if (groups) data.groups = groups
  else delete data.groups
}

function pick(obj, allowed) {
  const out = {}
  for (const key of Object.keys(obj)) {
    if (allowed.has(key)) out[key] = obj[key]
  }
  // `id` must always be present for the modify to target the right entity.
  if (!('id' in out) && 'id' in obj) out.id = obj.id
  return out
}

export { PLAYER_SELF_FIELDS, APP_BUILDER_FIELDS }
