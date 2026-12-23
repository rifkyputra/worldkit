// Player effect lifecycle (`player.applyEffect()`), kept free of engine imports so Node can test it.
// See docs/design/2026-12-23-player-gameplay-calls.md.

// Node fires a setTimeout delay above 2^31-1 ms after 1 ms, so longer server timers are clamped to it
export const MAX_TIMER_MS = 2 ** 31 - 1

// server timer for an effect `duration` in seconds: null (no timer) unless it is a finite number above 0
export function effectTimerMs(duration) {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return null
  return Math.min(duration * 1000, MAX_TIMER_MS)
}

/**
 * One app's effect slot on one player (created per player proxy). On the server an applied effect is
 * server-owned: it is marked on `player.serverEffect` (checked by src/server/authz.js), its duration runs
 * on a server timer, and clients are told when it ends. Nothing is sent for a player who already left
 * (`player.destroyed`): their id comes back when they rejoin, and the message would hit the new player.
 */
export function createEffectSlot(world, player) {
  let active = null

  function apply(effect, { duration, onEnd } = {}) {
    const isServer = world.network.isServer
    const config = { effect, timer: null }
    config.end = () => {
      clearTimeout(config.timer)
      if (active !== config) return
      active = null
      player.setEffect(null)
      if (isServer && player.serverEffect === effect) {
        player.serverEffect = null
        if (!player.destroyed) world.network.send('entityModified', { id: player.data.id, ef: null })
      }
      onEnd?.()
    }
    active = config
    player.setEffect(effect, config.end)
    if (isServer) {
      player.serverEffect = effect
      const ms = effectTimerMs(duration)
      if (ms !== null) config.timer = setTimeout(config.end, ms)
      world.network.send('entityModified', { id: player.data.id, ef: effect })
    }
    return {
      get active() {
        return active === config
      },
      cancel: config.end,
    }
  }

  function cancel() {
    active?.end()
  }

  return { apply, cancel }
}

// End the player's active effect, server-applied or client-applied, and tell every client it ended.
// Ending a server effect runs its slot's end (above), which also clears the server-owned mark.
export function clearEffect(world, player) {
  if (!player.data.effect) return false
  player.setEffect(null)
  player.serverEffect = null
  world.network.send('entityModified', { id: player.data.id, ef: null })
  return true
}
