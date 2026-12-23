// Pure audio logic shared by the audio node and world.playSound(). No Web Audio, so it runs in Node tests.

export const SOUND_GROUPS = ['music', 'sfx']

// How many world.playSound() sounds may play (or load) at once on one client.
export const MAX_ONE_SHOTS = 32

const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value)

/**
 * Caps concurrent one-shots. acquire(onSteal) always grants a slot and returns its release function. When the cap
 * is full it first takes the oldest slot away and calls that slot's onSteal, so the newest sound always plays.
 * Each release function frees its slot once, however often it is called, and does nothing after a steal.
 */
export function createSoundLimiter(max = MAX_ONE_SHOTS) {
  const slots = new Set() // insertion order: oldest first
  return {
    get active() {
      return slots.size
    },
    acquire(onSteal) {
      if (slots.size >= max) {
        const oldest = slots.values().next().value
        slots.delete(oldest)
        oldest.onSteal?.()
      }
      const slot = { onSteal }
      slots.add(slot)
      return () => {
        slots.delete(slot)
      }
    },
  }
}

/**
 * Tracks which play of a node is current. begin() starts a play and returns its id; cancel() invalidates the
 * current one (stop, pause, rebuild). ended(id) is true at most once, and only for the play that is still current,
 * so only the latest play that finishes by itself may fire onEnd.
 */
export function createPlayTracker() {
  let current = 0
  return {
    begin() {
      return ++current
    },
    cancel() {
      current++
    },
    isCurrent(id) {
      return id === current
    },
    ended(id) {
      if (id !== current) return false
      current++
      return true
    },
  }
}

/** Validate fade(volume, seconds). Throws on bad input. */
export function normalizeFade(volume, seconds) {
  if (!isFiniteNumber(volume) || volume < 0) {
    throw new Error('[audio] fade volume must be a number >= 0')
  }
  if (!isFiniteNumber(seconds) || seconds < 0) {
    throw new Error('[audio] fade seconds must be a number >= 0')
  }
  return { volume, seconds }
}

/** The gain a linear fade { from, to, start, end } has reached at `time` (all times in AudioContext seconds). */
export function fadeValueAt(fade, time) {
  if (time >= fade.end || fade.end <= fade.start) return fade.to
  if (time <= fade.start) return fade.from
  const t = (time - fade.start) / (fade.end - fade.start)
  return fade.from + (fade.to - fade.from) * t
}

/**
 * Validate world.playSound() options. Returns { position: [x, y, z] | null, volume, group, spatial, playbackRate }.
 * A sound with a position is spatial unless spatial is false. Throws on bad input.
 */
export function normalizeSoundOptions(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new Error('[playSound] options must be an object')
  }
  const { position = null, volume = 1, group = 'sfx', spatial, playbackRate = 1 } = options
  let pos = null
  if (position !== null && position !== undefined) {
    if (position.isVector3) {
      pos = [position.x, position.y, position.z]
    } else if (Array.isArray(position) && position.length === 3) {
      pos = [position[0], position[1], position[2]]
    } else {
      throw new Error('[playSound] position must be a Vector3 or [x, y, z]')
    }
    if (!pos.every(isFiniteNumber)) {
      throw new Error('[playSound] position must hold finite numbers')
    }
  }
  if (!isFiniteNumber(volume) || volume < 0) {
    throw new Error('[playSound] volume must be a number >= 0')
  }
  if (!SOUND_GROUPS.includes(group)) {
    throw new Error(`[playSound] group must be one of ${SOUND_GROUPS.join(', ')}`)
  }
  if (spatial !== undefined && typeof spatial !== 'boolean') {
    throw new Error('[playSound] spatial must be a boolean')
  }
  if (spatial === true && !pos) {
    throw new Error('[playSound] spatial needs a position')
  }
  if (!isFiniteNumber(playbackRate) || playbackRate <= 0) {
    throw new Error('[playSound] playbackRate must be a number > 0')
  }
  return { position: pos, volume, group, spatial: spatial ?? !!pos, playbackRate }
}
