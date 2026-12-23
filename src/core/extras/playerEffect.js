// Server-side helper to end whatever effect a player has, plain objects so it can be tested in Node.

// End the player's active effect, server-applied or client-applied, and tell every client it ended.
// Ending a server effect runs its onEnd (createPlayerProxy), which also clears the server-owned mark.
export function clearEffect(world, player) {
  if (!player.data.effect) return false
  player.setEffect(null)
  player.serverEffect = null
  world.network.send('entityModified', { id: player.data.id, ef: null })
  return true
}
