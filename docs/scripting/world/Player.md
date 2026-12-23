# Player

Represents a player. An instance of Player can be retrived via [World.getPlayer](/docs/scripting/world/World.md)

## Properties

### `.id`: String

The players unique ID. This is always the same for the same player, even when they leave and come back.

### `.name`: String

The players name.

### `.local`: Boolean

Whether the player is local to this client.

### `.admin`: Boolean

Whether the player is an admin in this world.

### `.health`: Number

The players health, from 0 to 100. Health is owned by the server: clients can read it but can't change it.

### `.position`: Vector3

The players position in the world.

### `.quaternion`: Quaternion

The players rotation in the world.

### `.rotation`: Euler

The players rotation in the world.

## Methods

### `.teleport(position, rotationY)`

Teleports the player instantly to the new position. The `rotationY` value is in radians, and if omitted the player will continue facing their current direction.

### `.push(force)`

Applies a short, impulse-like push to the local player in world-space. Multiple pushes accumulate vectorially and decay over time with high drag.

- **force**: A direction/impulse vector. Accepts a `Vector3`.

Behavior:
- Adds the impulse to the player’s current push; subsequent calls add to the existing push rather than replacing it.
- Can only be called on a local player.

Example:
```js
// Dash forward relative to camera yaw
const FORWARD = new Vector3(0, 0, -1)
const euler = new Euler(0, 0, 0, 'YXZ')
const quat = new Quaternion()

euler.setFromQuaternion(world.getPlayer().quaternion)
euler.x = 0; euler.z = 0
quat.setFromEuler(euler)

const dir = FORWARD.clone().applyQuaternion(quat).normalize()
world.getPlayer().push(dir.multiplyScalar(30)) // short forward burst
```

### `.getBoneTransform(boneName)`: Matrix4

Returns a matrix of the bone transform in world space.

See [Avatar](/docs/scripting/nodes/types/Avatar.md) for full details.

### `.damage(amount)`

Removes health from the player. Health cannot go below zero. `amount` must be a finite number; other values are
ignored with a warning. When health reaches zero the world emits a `death` event
(see [World.on](/docs/scripting/world/World.md)).

Server only. On a client it does nothing and logs a warning.

### `.heal(amount)`

Adds health to the player. Health cannot go above 100. If `amount` is omitted the player is healed to full. Any
other value that is not a finite number is ignored with a warning.

Server only. On a client it does nothing and logs a warning.

### `.respawn()`

Ends any active effect, heals the player to full and teleports them to the world spawn. Ending the effect works for
effects applied by the server or by the player's client, so a frozen, snared or seated player comes back free, and the
effect's `onEnd` runs. Players are never respawned automatically, so call this when your game decides, usually from a
`death` listener.

Server only. On a client it does nothing and logs a warning.

```js
if (world.isServer) {
  world.on('death', ({ playerId }) => world.getPlayer(playerId).respawn())
}
```

### `.applyEffect({ anchor, emote, snare, freeze, turn, speed, jump, duration, cancellable, exit, onEnd })`

Applies an effect to the player. If the player already has an effect, it is replaced. If this function is called with `null` it removes any active effect.

All options are optional.

**anchor**: an [Anchor](/docs/scripting/nodes/types/Anchor.md) to attach the player to

**emote**: a url to an emote to play while this effect is active

**snare**: a multiplier from 0 to 1 that reduces movement speed, where zero means no snaring and one means entirely snared. when snared, players can still turn and attempt to move.

**freeze**: when true, the player is frozen in place and all movement keys are ignored.

**turn**: when true, the player will continually face the direction the camera is looking in.

**speed**: a multiplier for walk and run speed while the effect is active, default `1`. `2` is twice as fast, `0.5`
half as fast. It applies after `snare`. Must be a number of 0 or more, other values are ignored.

**jump**: a multiplier for jump height while the effect is active, default `1`. Must be a number of 0 or more, other
values are ignored. `0` stops the player from jumping, and snared or frozen players still can't jump.

**duration**: how long this effect should last in seconds. On the server, a value that is not a finite number means
the effect lasts until it is cancelled, and values above about 24.8 days are capped there.

**cancellable**: whether any movement keys will cancel the effect. if enabled, freeze is ignored.

**exit**: where the player goes when an anchored effect ends. Omit it to stay where the anchor left you (the
anchor is often inside furniture, so the player may pop up on top of it). `'restore'` returns the player to where
they stood when the anchor took hold. A `Vector3` or `[x, y, z]` is an offset in the anchor's local space, e.g.
`[0, -0.4, -0.8]` for a step forward and down from a seat; the player then faces the anchor's forward direction.

**onEnd**: a function that should be called either at the end of the `duration` or when the player moves if `cancellable`.

An effect applied on the server belongs to the server while it is active: the player's client can't remove or replace
it, except that moving still cancels a `cancellable` one. The server counts its `duration`. Effects applied on the
client (for example sitting on a seat) work as before.

```js
// on the server: a 10 second speed boost with higher jumps
player.applyEffect({ speed: 1.8, jump: 1.5, duration: 10 })
```

A player has one effect slot. While a server effect that isn't `cancellable` is active (like the boost above), the
player can't sit on seats or play emotes; those client effects are refused and reverted until it ends. Add
`cancellable: true` if moving should end the server effect instead. When a player leaves, their effect ends and its
`onEnd` runs.

### `.screenshare(screenId)`

Can only be called on a local player.

Prompts the player to share their screen, and then casts it to all video nodes that have a matching `.screenId` property.

### `.setVoiceLevel(level)`

Overrides the players voice chat level to `disabled`, `spatial` or `global`.

By default all players have the voice level defined in the world settings menu, but `.setVoiceLevel` allows apps to override it using any logic needed.

Calling `player.setVoiceLevel(null)` removes the current apps override and reverting to the world setting (unless another app is overriding it).

**NOTE:** Changes stack with priority, so if two apps have set a voice level, the higher priority level takes precendence. Global is the highest priority.

Must be called on the server for security reasons.
