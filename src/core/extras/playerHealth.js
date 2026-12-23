// Player health rules, plain numbers so they can be tested in Node.

export const HEALTH_MAX = 100

// damage() and heal() take a finite number, so health can never become NaN or Infinity
export function isHealthAmount(amount) {
  return typeof amount === 'number' && Number.isFinite(amount)
}

// health after adding `amount` (negative to damage), kept within 0..HEALTH_MAX
export function nextHealth(current, amount) {
  return Math.min(Math.max(current + amount, 0), HEALTH_MAX)
}

// a health change is a death when it takes a living player to 0
export function isDeath(prev, next) {
  return prev > 0 && next <= 0
}
