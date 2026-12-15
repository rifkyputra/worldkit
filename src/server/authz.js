/**
 * Server-side authorization helpers.
 *
 * Upstream trusted the client for several packets. In particular `entityModified` applied whatever
 * fields a client sent to any entity, so a visitor could set `rank` on its own player entity and
 * become admin, bypassing ADMIN_CODE. These helpers enforce what a given socket may change.
 *
 * See docs/design/2026-12-15-hardened-hyperfy-fork.md (finding #1).
 */

// Fields a player may change on THEIR OWN player entity. Note `rank` is intentionally absent:
// rank changes go only through the admin-gated `modifyRank` / `/admin` paths.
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
  'health',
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
    return pick(data, PLAYER_SELF_FIELDS)
  }

  if (entity.isApp) {
    if (!player.isBuilder()) return null
    return pick(data, APP_BUILDER_FIELDS)
  }

  // Unknown entity kind: refuse.
  return null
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
