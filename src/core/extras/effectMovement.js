// How an effect scales player movement (`player.applyEffect({ snare, speed, jump })`).

// a valid multiplier is a finite number >= 0
export function isMultiplier(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

// an effect's multiplier, or 1 (no change) when it is missing or invalid
export function effectMultiplier(value) {
  return isMultiplier(value) ? value : 1
}

// walk/run speed: 3 or 6 per unit of mass, reduced by snare, scaled by speed
export function effectMoveSpeed(running, mass, effect) {
  const snare = effect?.snare || 0
  return (running ? 6 : 3) * mass * (1 - snare) * effectMultiplier(effect?.speed)
}

// jump height scaled by the effect's jump multiplier
export function effectJumpHeight(baseHeight, effect) {
  return baseHeight * effectMultiplier(effect?.jump)
}

// snared, frozen or `jump: 0` players can't jump
export function effectCanJump(effect) {
  return !effect?.snare && !effect?.freeze && effectMultiplier(effect?.jump) > 0
}
