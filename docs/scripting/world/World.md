# World

The global `world` variable is always available within the app scripting runtime.

### `.networkId`: String

A unique ID for the current server or client.

### `.isServer`: Boolean

Whether the script is currently executing on the server.

### `.isClient`: Boolean

Whether the script is currently executing on the client.

### `.add(node)`

Adds a node into world-space, outside of the apps local hierarchy.

### `.remove(node)`

Removes a node from world-space, outside of the apps local hierarchy.

### `.attach(node)`

Adds a node into world-space, maintaining its current world transform.

### `.on(event, callback)`

Subscribes to both engine events (eg when players `enter` or `leave` the world) and custom events emitted by other apps (via `app.emit()`)

Engine events, each called with one object:

- `enter`, `leave`: `{ playerId }` when a player joins or leaves the world.
- `chat`: the chat message.
- `health`: `{ playerId, health }` when a player's health changes.
- `death`: `{ playerId }` when a player's health reaches 0. Server only. Nothing happens to the player by itself; call
  [`player.respawn()`](/docs/scripting/world/Player.md) when your game is ready.

Apps can't emit engine events themselves.

```js
if (world.isServer) {
  world.on('death', ({ playerId }) => {
    // look the player up when the delay ends: they may have left
    setTimeout(() => world.getPlayer(playerId)?.respawn(), 3000)
  })
}
```

### `.off(event, callback)`

Unsubscribes from world events.

### `.emitGroup(groups, name, data)`

Sends a message to every app in a group that listens for it with `app.onGroup(name, callback)`. `groups` is one name or a list of names, eg `app.groups`. An app in several of those groups gets the message once.

Messages are local like `app.emit()`: they reach apps on the same server or browser and are not networked. `data` must be plain data that can be copied, so no functions or nodes. See [Groups](/docs/scripting/Networking.md#groups).

### `.getGroup(name)`: [String]

Returns the `instanceId` of every running app in a group, or an empty array if there are none.

### `.raycast(origin: Vector3, direction: Vector3, maxDistance: ?Number, layerMask: ?Number)`

Raycasts the physics scene.
If `maxDistance` is not specified, max distance is infinite.
If `layerMask` is not specified, it will hit anything.

### `.createLayerMask(...groups)`

Creates a bitmask to be used in `world.raycast()`.
Currently the only groups available are `environment` and `player`.

### `.getPlayer(playerId)`: Player

Returns a player. If no `playerId` is provided it returns the local player.

### `.getPlayers()`: [...Player]

Returns an array of all players.

### `.playSound(src: String, options: ?Object)`

Plays a short sound once, client only. Every call gets its own playback, so many sounds can overlap without cutting each other off, which suits coins, footsteps and hits. Nothing needs cleaning up afterwards.

Options:

- `position`: a `Vector3` or `[x, y, z]` in world space. A sound with a position is spatial: it is louder near the position and pans with the listener.
- `volume`: a number `>= 0`. Defaults to `1`.
- `group`: `'sfx'` or `'music'`, for the user's volume settings. Defaults to `'sfx'`.
- `spatial`: set `false` to play a sound with a position as plain stereo. `true` needs a `position`.
- `playbackRate`: a number `> 0`. Defaults to `1`. Use small random changes so repeated sounds feel less mechanical.

At most 32 of these sounds play at once on one client. When a new call would go over that, the oldest one stops so the newest always plays. Sounds called before the user has clicked, tapped or pressed a key in the world are skipped instead of played late. On the server the call does nothing and warns once.

```js
// called on the client for every coin picked up; each call plays its own copy
function onCoin(position) {
  world.playSound(props.coin?.url, { position, playbackRate: 0.9 + Math.random() * 0.2 })
}
```

### `.preloadSound(src: String)`: Promise

Loads a sound into the cache without playing it, so a later `world.playSound()` or audio node `play()` with the same `src` starts at once. Returns a promise that resolves when the sound is ready, and rejects if it fails to load. On the server it resolves at once.

```js
await world.preloadSound(props.coin?.url)
```

### `.getQueryParam(key)`

Gets a query parameter value from the browsers url

### `.setQueryParam(key, value)`

Sets a query parameter in the browsers url

### `.open(url: string, newTab: ?Boolean)`

Opens a link, defaults to new tab.
