// Where a player goes when an anchored effect ends (`player.applyEffect({ anchor, exit })`).
// Plain numbers, no three.js, so it runs in Node tests.

/** Normalize a script's `exit` option: 'restore', [x, y, z], or null (with a warning for anything else). */
export function normalizeExit(exit) {
  if (exit === undefined || exit === null) return null
  if (exit === 'restore') return 'restore'
  const value = exit?.isVector3 ? exit.toArray() : exit
  if (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) return [...value]
  console.warn('[applyEffect] exit must be "restore" or a Vector3 / [x, y, z]')
  return null
}

/**
 * The pose for an `[x, y, z]` exit: the offset taken in the anchor's local space (column-major 4x4 `elements`
 * of its world matrix), and the yaw that faces the anchor's forward (-Z) direction.
 */
export function anchorExitPose(elements, [x, y, z]) {
  const m = elements
  return {
    position: [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ],
    rotationY: Math.atan2(m[8], m[10]),
  }
}
