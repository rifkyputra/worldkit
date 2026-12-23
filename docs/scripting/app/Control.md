# Input

## `app.control(options)`: Control

The `app.control()` method gives you access to user inputs like keyboard and mouse and gives you control over the camera etc. It's the primary way to create interactive experiences.

```javascript
// Get a control object
const control = app.control()

// The app will be cleaned up automatically, but if you need to manually release control:
control.release()
```

### Buttons

Listen to press and release events for keyboard keys and mouse buttons.

```javascript
// Listen for 'W' key press and release
control.keyW.onPress = () => { console.log('W pressed') }
control.keyW.onRelease = () => { console.log('W released') }

// Listen for left mouse button
control.mouseLeft.onPress = () => { console.log('Left mouse button pressed') }
```

Each button object has the following properties:
*   `onPress` (Function): Callback for when the button is first pressed down.
*   `onRelease` (Function): Callback for when the button is released.
*   `down` (Boolean): `true` if the button is currently held down.
*   `pressed` (Boolean): `true` for the single frame when the button is first pressed.
*   `released` (Boolean): `true` for the single frame when the button is released.
*   `capture` (Boolean): If set to `true`, it will consume the event and prevent lower-priority controls from receiving it.

Here is a list of available button properties:

`keyA` to `keyZ`, `digit0` to `digit9`, `minus`, `equal`, `bracketLeft`, `bracketRight`, `backslash`, `semicolon`, `quote`, `backquote`, `comma`, `period`, `slash`, `arrowUp`, `arrowDown`, `arrowLeft`, `arrowRight`, `home`, `end`, `pageUp`, `pageDown`, `tab`, `capsLock`, `shiftLeft`, `shiftRight`, `controlLeft`, `controlRight`, `altLeft`, `altRight`, `enter`, `space`, `backspace`, `delete`, `escape`, `mouseLeft`, `mouseRight`, `metaLeft`.

### Gamepad

The first connected gamepad is read every frame using the standard layout (Xbox and PlayStation pads in current
browsers). Browsers only report a gamepad after the player presses one of its buttons while the page is focused.

Gamepad buttons work like any other button (`onPress`, `onRelease`, `down`, `pressed`, `released`, `capture`):

`gamepadA`, `gamepadB`, `gamepadX`, `gamepadY` (face buttons, bottom, right, left, top), `gamepadLeftShoulder`,
`gamepadRightShoulder`, `gamepadLeftTrigger`, `gamepadRightTrigger`, `gamepadSelect`, `gamepadStart`,
`gamepadLeftStickClick`, `gamepadRightStickClick`, `gamepadUp`, `gamepadDown`, `gamepadLeft`, `gamepadRight` (d-pad).

Triggers count as `down` past half travel, and `value` gives the analog amount from `0` to `1`.

The sticks are vectors: `gamepadLeftStick.value` and `gamepadRightStick.value` (Vector3). `x` is right and `z` is
down (pushing the stick away from you gives a negative `z`), from `-1` to `1`. A small deadzone hides stick drift.
Set `capture` on a stick to hide it from lower-priority controls.

```javascript
app.on('update', () => {
  const look = control.gamepadRightStick.value
  if (control.gamepadRightTrigger.down) {
    console.log('firing at', control.gamepadRightTrigger.value)
  }
})
```

### Actions

`control.bind(name, inputs, options)` combines several button inputs into one named action, so one script reads
keyboard, touch, gamepad and XR the same way. It returns an object with the same shape as a button:

*   `down` (Boolean): `true` while any of the inputs is held.
*   `pressed` (Boolean): `true` for the single frame the action starts.
*   `released` (Boolean): `true` for the single frame the last input lets go.
*   `value` (Number): The largest analog value among held inputs (for triggers), or `1` for a held key.
*   `onPress` / `onRelease` (Function): Called on those edges.

`inputs` is an array of button names from this page. A quick tap that starts and ends within one frame still
gives one press and one release. Binding the same name again replaces the old action. If a higher-priority
control captures one of the inputs, it doesn't reach the action.

```javascript
const jump = control.bind('jump', ['space', 'touchA', 'gamepadA', 'xrRightBtn1'])
jump.onPress = () => { console.log('jump') }
```

#### Touch buttons

Pass `{ touch: 'Label' }` to also show an on-screen button for the action on phones and tablets. Pressing it drives
the action like any of its other inputs. Up to four app touch buttons show at once, labels are cut to 12
characters, and they go away when the control is released.

```javascript
const fire = control.bind('fire', ['mouseLeft', 'gamepadRightTrigger'], { touch: 'Fire' })
app.on('update', () => {
  if (fire.pressed) console.log('fire')
})
```

### Move

`control.move.value` (Vector3) is one movement vector from WASD, the arrow keys, the on-screen joystick
(`touchStick`), `gamepadLeftStick` and `xrLeftStick`. `x` is right and `z` is back, and its length is at most `1`.
`control.move.analog` is `true` when the movement comes only from sticks, which is handy for "full tilt means run".

```javascript
app.on('update', delta => {
  const move = control.move.value
  if (move.x !== 0 || move.z !== 0) {
    console.log('moving', move.x, move.z, control.move.analog ? '(stick)' : '(keys)')
  }
})
```

`control.touchStick.value` alone gives the on-screen joystick with the same axes.

### Pointer

Access pointer (mouse) information.

```javascript
// Get pointer delta every frame
app.on('update', () => {
  const pointerDelta = control.pointer.delta
  if (pointerDelta.x !== 0 || pointerDelta.y !== 0) {
    console.log('Pointer moved:', pointerDelta.x, pointerDelta.y)
  }
})
```

*   `pointer.coords` (Vector3): Pointer coordinates in normalized screen space (`[0,0]` to `[1,1]`).
*   `pointer.position` (Vector3): Pointer coordinates in screen pixels.
*   `pointer.delta` (Vector3): Change in pointer position since the last frame.
*   `pointer.locked` (Boolean): `true` if the pointer is currently locked.
*   `pointer.lock()`: Requests to lock the pointer to the screen.
*   `pointer.unlock()`: Releases the pointer lock.

### Scroll

Get mouse scroll wheel changes.

```javascript
// The value is the scroll delta for the current frame.
const scrollDelta = control.scrollDelta.value
```

*   `scrollDelta.value` (Number): The scroll delta for the current frame.
*   `scrollDelta.capture` (Boolean): If `true`, consumes the scroll event.

### Camera

Lets you read and also modify the camera position if needed.

By default the camera information is read-only, set `write` to true when you want to take over control.

```jsx
control.camera.write = true
control.camera.position.y = 4
```

*   `camera.position` (Vector3): The position of the camera in world space.
*   `camera.quaternion` (Quaternion): The quaternion rotation of the camera in world space.
*   `camera.rotation` (Euler): The euler rotation (radians) of the camera in world space.
*   `camera.zoom` (Number): Third person zoom value, eg how far back the camera is from its position.
*   `camera.write` (Boolean): Set this to `true` if you want to modify the camera in any way.


### Screen

Gives you the dimensions of the screen in pixels, useful when positioning UI.

*   `screen.width` (Number): The width of the screen in px.
*   `screen.height` (Number): The height of the screen in px.