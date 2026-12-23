import { gamepadButtons } from './buttons.js'

// Pure input helpers for ClientControls. Plain numbers and objects only, so Node tests can run them.

export const STICK_DEADZONE = 0.15
export const TRIGGER_THRESHOLD = 0.5

const TRIGGERS = new Set(['gamepadLeftTrigger', 'gamepadRightTrigger'])

// Radial deadzone: inside it the stick reads zero, outside it the range is rescaled so it still reaches 1.
export function applyDeadzone(x, y, deadzone = STICK_DEADZONE) {
  x = Number.isFinite(x) ? x : 0
  y = Number.isFinite(y) ? y : 0
  const length = Math.sqrt(x * x + y * y)
  if (length <= deadzone) return { x: 0, z: 0 }
  const scaled = Math.min(1, (length - deadzone) / (1 - deadzone))
  return { x: (x / length) * scaled, z: (y / length) * scaled }
}

// Translates a Gamepad (standard mapping) into named button states and two stick vectors.
// Sticks use x for right and z for down, like the XR stick entries.
export function readStandardGamepad(pad) {
  const buttons = {}
  for (let i = 0; i < gamepadButtons.length; i++) {
    const prop = gamepadButtons[i]
    const button = pad?.buttons?.[i]
    const value = Number.isFinite(button?.value) ? button.value : button?.pressed ? 1 : 0
    const down = TRIGGERS.has(prop) ? value > TRIGGER_THRESHOLD : !!button?.pressed
    buttons[prop] = { down, value }
  }
  const axes = pad?.axes || []
  return {
    buttons,
    leftStick: applyDeadzone(axes[0], axes[1]),
    rightStick: applyDeadzone(axes[2], axes[3]),
  }
}

// ORs several button states into one. prevDown is the combined state from the last frame.
// A tap that starts and ends inside one frame (pressed and released, not down) still counts as one press
// followed by one release.
export function combineButtons(prevDown, inputs) {
  let anyDown = false
  let anyPressed = false
  let value = 0
  for (const input of inputs) {
    if (!input) continue
    if (input.down) anyDown = true
    if (input.pressed) anyPressed = true
    const v = input.value || (input.down ? 1 : 0)
    if (v > value) value = v
  }
  const pressed = !prevDown && (anyDown || anyPressed)
  const released = (prevDown || pressed) && !anyDown
  return { down: anyDown, pressed, released, value: anyDown ? value : 0 }
}

// Merges digital keys and analog sticks into one move vector of length at most 1.
// keys: { forward, back, left, right } booleans. sticks: [{ x, z }]. analog is true when no key adds to it.
export function mergeMove(keys, sticks) {
  let x = 0
  let z = 0
  if (keys.forward) z -= 1
  if (keys.back) z += 1
  if (keys.left) x -= 1
  if (keys.right) x += 1
  const digital = x !== 0 || z !== 0
  for (const stick of sticks) {
    if (!stick) continue
    x += stick.x || 0
    z += stick.z || 0
  }
  const length = Math.sqrt(x * x + z * z)
  if (length > 1) {
    x /= length
    z /= length
  }
  return { x, z, analog: !digital && length > 0 }
}
