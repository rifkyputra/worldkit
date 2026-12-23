# Gamepad input, action mapping and app touch buttons

A script can read a normal gamepad, bind one named action to keyboard, touch, gamepad and XR at once, and show
its own touch buttons on phones.

Status: proposed (PERS-92, parent PERS-90). Branch `feat/input-gamepad-actions` from `main` @ 3c9e35f.

## Problem

Input in worldkit is a flat list of device entries. A plain Xbox or PlayStation controller does nothing, because
gamepads are only read from WebXR input sources. A script that wants "jump" on every device has to OR four
entries by hand and track its own press edges, as the engine itself does for the local player. Apps on phones
only get the two built-in touch buttons, which already mean jump and interact.

## Non-goals

Key rebinding UI, saving bindings, more than one gamepad, haptics, and any change to gameplay or audio.

## Current behaviour

- `src/core/systems/ClientControls.js:37-62` lists the non-key entries. Keys and mouse come from the `buttons`
  set in `src/core/extras/buttons.js:1`. Entries are created lazily per control by the proxy in `bind()`
  (`ClientControls.js:430-454`). Controls are ordered by priority, and a button or vector with `capture: true`
  hides the input from lower controls.
- The only gamepad reads are in the XR loop (`ClientControls.js:128-330`). `navigator.getGamepads()` is never
  called.
- `touchStick` is declared (`ClientControls.js:41`) but never written. The local player builds its own touch
  joystick from raw touches (`src/core/entities/PlayerLocal.js:301-321` and `890-907`), so scripts never see it.
  The brief assumed it was filled in; the code says otherwise.
- Jump is ORed by hand at `PlayerLocal.js:879-882` (`space` or `touchA`, or `xrRightBtn1` in XR), and movement
  picks one source at `PlayerLocal.js:884-915` (XR stick, else touch joystick, else WASD and arrows).
- `touchA` and `touchB` are drawn in `src/client/components/CoreUI.js:1068-1143` and wired through
  `world.controls.setTouchBtn()`. Apps cannot add buttons.

## Proposed change and script API

All additions; existing entries and scripts behave as before.

1. **Gamepad.** `ClientControls.preFixedUpdate` polls `navigator.getGamepads()` once per frame, takes the first
   connected pad, and translates the W3C standard mapping into new entries: buttons `gamepadA`, `gamepadB`,
   `gamepadX`, `gamepadY`, `gamepadLeftShoulder`, `gamepadRightShoulder`, `gamepadLeftTrigger`,
   `gamepadRightTrigger`, `gamepadSelect`, `gamepadStart`, `gamepadLeftStickClick`, `gamepadRightStickClick`,
   `gamepadUp`, `gamepadDown`, `gamepadLeft`, `gamepadRight`, and vectors `gamepadLeftStick` and
   `gamepadRightStick` (`value.x` right, `value.z` down, like `xrLeftStick`). Sticks use a radial deadzone of
   0.15. Triggers count as down above 0.5 and expose `value` from 0 to 1. Presses go through the same priority and
   capture path as keys.
2. **Actions.** `control.bind(name, inputs, options)` returns a button-shaped object (`down`, `pressed`,
   `released`, `value`, `onPress`, `onRelease`). It is down while any listed input is down on this control, so
   capture by a higher control still applies. Press and release edges fire once per frame, and a tap that starts
   and ends inside one frame still gives one `pressed` and one `released`. Binding the same name again replaces
   it.
   ```js
   const jump = control.bind('jump', ['space', 'touchA', 'gamepadA', 'xrRightBtn1'])
   jump.onPress = () => {}
   ```
3. **Move.** `control.move.value` is one vector from WASD and arrows, `touchStick`, `gamepadLeftStick` and
   `xrLeftStick`, summed and clamped to length 1. `control.move.analog` is true when no key adds to it, so a
   script can treat a full stick as running. The local player's touch joystick is now written to `touchStick`
   for every control through `world.controls.setTouchStick()`.
4. **Touch buttons.** `control.bind(name, inputs, { touch: 'Label' })` also shows an on-screen button on touch
   devices that drives the action. Up to four show at once, labels are cut to 12 characters, and they go away
   when the control is released. CoreUI renders them with the existing `touchbtns-btn` component and styles, in
   a row left of the jump button, under the class name `extra`.
5. **Engine uses it.** `PlayerLocal` binds `jump` to the four inputs above and reads `control.move` for walking.
   It also turns the camera with `gamepadRightStick` outside XR.

The pure logic (standard mapping, deadzone, action edges, move merge) lives in `src/core/extras/inputMapping.js`
so Node tests can run it, the same way `anchorExit.js` did.

## Alternatives considered

- A global action map on `world.controls`. Rejected: it would bypass per-control capture, and scripts already
  hold a control.
- Separate `control.addTouchButton()` returning a plain button. Rejected: it duplicates `bind()`, and a touch
  button almost always belongs to an action that also has a key.
- Moving the touch joystick math into ClientControls. Rejected for now: PlayerLocal owns which touch is the
  stick, and the gameplay worker owns that file. PlayerLocal now only reports the result.

## Affected parts

`src/core/extras/buttons.js`, `src/core/extras/inputMapping.js` (new), `src/core/systems/ClientControls.js`, the
touch-button part of `src/client/components/CoreUI.js`, the input-reading lines of
`src/core/entities/PlayerLocal.js` (`initControl`, the look block, jump, move and running), and
`docs/scripting/app/Control.md`.

## Risks and rollback

- On purpose, the local player now accepts every move and jump source at once. In XR, keyboard movement and
  `space` also work, and outside XR `xrRightBtn1` also jumps. Nothing reachable before stops working.
- A pad with a non-standard mapping may report buttons in odd places. It still works, just mapped oddly.
- All of this is client-side input. No new server trust: movement is still sent the way it was.
- Rollback: revert the branch.

## Acceptance criteria

- With a standard gamepad connected, the left stick walks, the right stick looks, and A jumps.
- `control.bind()` gives one object that reacts to every listed input with correct edges.
- `control.move.value` combines all four move sources.
- An app action with `touch` shows a labelled button on a phone, and pressing it drives the action.
- Existing key, mouse, touch and XR controls behave as before.

## Test plan

`node:test` in `tests/input-mapping.test.js` for the standard-mapping translation, deadzone, action OR with
edges and same-frame taps, and the move merge. Then `npm test`, `npm run build`, `npm run lint`. Gamepad, touch
and XR need real devices, so the PR lists them as not tested unless they were run.

## Implementation steps

1. Add the gamepad names to `buttons.js` and the pure helpers in `inputMapping.js`, with tests.
2. Poll the gamepad, add `bind()`, `move`, `setTouchStick()` and the touch-button list to ClientControls.
3. Render app touch buttons in CoreUI.
4. Switch the PlayerLocal input lines to the new API.
5. Document it in `Control.md`.
