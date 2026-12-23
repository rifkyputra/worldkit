# Player gameplay calls owned by the server

Goal: a game built as a worldkit app can trust a player's health and the effects the server applies, can react
when a player dies, and can change how fast a player moves and how high they jump.

Status: proposed (PERS-91, parent PERS-90). Branch `feat/player-gameplay-calls` from `main` @ 3c9e35f.

## Problem

Health and effects are gameplay state, but a client can change both for its own player. A cheating client can
heal itself or clear a freeze or snare the server put on it. Scripts have no way to learn that a player died,
and no way to make a player faster, slower or jump higher beyond the existing `snare`.

## Non-goals

Server-side movement validation (a modified client can still ignore an effect locally, it just can no longer
lie to the server about it), rooms, changing the maximum health, automatic respawn, and any input or audio
change.

## Current behaviour

- `src/server/authz.js:13-27`: `PLAYER_SELF_FIELDS` contains `health` and `ef`, so `entityModified` from a
  client may set either on its own player.
- `src/core/extras/createPlayerProxy.js:89-104`: `damage()` and `heal()` on a client only change the local
  copy, so the server and other clients never see it. On the server they broadcast `entityModified` with the
  new health and apply it locally.
- Health reaching 0 does nothing.
- `ef` flow. `applyEffect` on a client (seats via anchors, emotes) calls `PlayerLocal.setEffect`, which sends
  `entityModified { ef }` (`PlayerLocal.js:1222-1237`). `applyEffect` on the server sets the effect on the
  server's copy of the player and broadcasts `ef`. The owning client then ends effects by itself and reports
  `ef: null`: when the `duration` runs out (`PlayerLocal.js:1113-1119`) and when a `cancellable` effect sees
  movement (`PlayerLocal.js:920-923`). The server only learns that its own effect ended from that client
  report, which also runs the script's `onEnd`. A server-side `cancel()`, `cancelEffect()` or app teardown
  clears the server copy but never tells any client, which is a bug.
- `PlayerLocal.js:703` walk/run speed is `(this.running ? 6 : 3) * this.mass` scaled by `1 - snare`;
  `PlayerLocal.js:71` `jumpHeight = 1.5`.
- `PlayerRemote.js:219-222` emits the world `health` event when a player's health changes. It runs on the
  server too, because every player is a `PlayerRemote` there.

The facts in the brief match the code.

## Proposed change

### Health is server-owned (deliberate behaviour change)

`health` leaves `PLAYER_SELF_FIELDS`. On a client, `player.damage()` and `player.heal()` do nothing and log one
warning that they are server-only. Scripts that called them on a client only ever changed a local copy that
nobody else saw, so the visible effect of the change is that the local health bar no longer moves until the
server sends the value.

### Server effects can't be cleared or replaced by the client

Rule: an effect applied on the server is server-owned while it is active. The server keeps a reference to it on
its copy of the player (`player.serverEffect`). While `player.data.effect` is that object, `sanitizeEntityModify`
drops any client `ef` change, with one exception: `ef: null` is accepted when the server effect is
`cancellable`, because cancelling by moving is what `cancellable` means. When a client `ef` change is dropped,
the server sends its own effect back to that client so the client view matches again.

To make this work the server must end its own effects:

- `duration` is counted on the server with a timer for server effects. The `ef` sent to clients carries no
  `duration`, so the owning client no longer ends the effect early by itself. A non-finite duration means no
  timer, and a duration above 2^31-1 ms (about 24.8 days) is clamped to it, because Node fires longer
  `setTimeout` delays after 1 ms.
- When a server effect ends for any reason (timer, `cancel()`, `cancelEffect()`, a cancellable client report,
  app teardown), the server broadcasts `ef: null`. This also fixes the bug above.
- When the player leaves, `PlayerRemote.destroy()` ends the effect (which stops its timer and runs its `onEnd`)
  and sends nothing. A player's id is their user id, so a player who rejoins gets the same id back. No effect
  code sends `ef: null` for a destroyed player, so a leftover timer or a stale proxy's `$cleanup` can't clear the
  rejoined player's new effect.

The lifecycle (server mark, timer, replace, cancel, end and send) lives in `createEffectSlot` in
`src/core/extras/playerEffect.js`, one slot per app per player, so Node tests can cover it.

Client-applied effects (seats, emotes) work as before: while no server effect is active, the client may set and
clear `ef` freely. A server effect replaces a client effect, as it does today.

### Death and respawn

When the server applies a health change that takes a player from above 0 to 0, the world emits `death` with
`{ playerId }`, next to the existing `health` event in `PlayerRemote.modify`, and only on the server. It is added
to the internal events list in `Apps.js`, like `health`, so apps can't fake it with `app.emit()`.

`player.respawn()` (server-only) ends any active effect, heals to full and teleports the player to the world spawn
(the position and yaw of `world.network.spawn`). Nothing respawns automatically. Ending the effect covers both
server-applied and client-applied effects, so a frozen, snared or seated player comes back free: the server clears
it on its copy of the player (running a server effect's `onEnd`) and broadcasts `ef: null`, the same message a
server-ended effect sends (`src/core/extras/playerEffect.js`). For a server effect the client may get `ef: null`
twice, which is harmless. So that a seat's `exit` does not move the player away from the spawn after the respawn
teleport, a teleport on the local player now drops a pending anchor `exit` when no anchor holds the player.

Decision (Rifky, 2026-12-23): `respawn()` clears any active effect; `death` stays server-only.

```js
world.on('death', ({ playerId }) => {
  // look the player up when the delay ends: they may have left
  setTimeout(() => world.getPlayer(playerId)?.respawn(), 3000)
})
```

### Movement multipliers

`applyEffect` accepts `speed` and `jump`, non-negative numbers that default to 1. They are copied into the
effect data, so they reach the owning client in the existing `ef` field. `PlayerLocal` multiplies walk/run speed
by `speed` (after `snare`) and jump height by `jump` while the effect is active. Invalid values are ignored.
The math lives in `src/core/extras/effectMovement.js` so it can be tested in Node.

```js
player.applyEffect({ speed: 2, jump: 1.5, duration: 10 }) // on the server
```

## Alternatives considered

- Reject every client `ef` while a server effect is active, including `null`. Simpler, but breaks server
  effects that are `cancellable`.
- Keep the client countdown and accept a client `ef: null` once `duration` has passed. Needs the server to track
  time anyway, and a client could still clear early inside clock skew.
- Mark server effects with a flag inside the effect data. A client could send the same flag, so the server must
  keep its own reference anyway.
- A new network field for multipliers. Not needed; effects already serialise as plain objects.

## Affected parts

`src/server/authz.js`, `src/core/extras/createPlayerProxy.js`, `src/core/entities/PlayerLocal.js` (movement,
jump, and a teleport dropping a stale anchor exit), `src/core/entities/PlayerRemote.js` (death, ending the effect on leave), `src/core/systems/ServerNetwork.js` (resync on a rejected
`ef`), `src/core/systems/Apps.js` (one entry in the internal events list), new `src/core/extras/effectMovement.js`,
`src/core/extras/playerHealth.js` and `src/core/extras/playerEffect.js`, `docs/scripting/world/Player.md`, `docs/scripting/world/World.md`.

## Risks and rollback

- Apps that called `damage()` or `heal()` on a client stop working. They were already out of sync with the server
  and other players. The warning tells the author what to do.
- A server effect with `duration` now ends on the server's clock. The client sees the end one round trip later.
- `death` is now an internal event name, so `app.send('death')`, `app.sendTo(playerId, 'death')` and
  `app.emit('death')` are refused. An app that used `death` as its own event name must rename it.
- A player has one effect slot. A non-cancellable server effect, such as a speed boost
  `applyEffect({ speed: 1.8, duration: 10 })`, occupies it, so seats and emotes the client applies are refused and
  reverted while it is active. This is intended: the server effect wins. Use `cancellable: true` if moving should
  end it.
- `damage()` and `heal()` ignore an amount that is not a finite number (with a warning), so health never becomes
  `NaN`. `heal()` with no amount still heals to full.
- `jump: 0` blocks jumping the way `snare` and `freeze` do, so a grounded player never enters the jump state.
- Rollback: revert the branch. No data or schema changes.

## Acceptance criteria

- A client `entityModified` with `health` has no effect on the server.
- While a server effect is active, a client `ef` change is dropped and the sender gets the server effect back;
  `ef: null` is allowed only for a `cancellable` server effect. Client-applied effects still work.
- Server scripts get `death` once when health reaches 0; `player.respawn()` ends any active effect (clients are
  told) and restores full health at the spawn.
- `speed` and `jump` scale movement and jump while the effect is active and stop when it ends.

## Test plan

`node:test`: authz (client `health` dropped, server effect protected, cancellable `null` allowed, client effects
unaffected), the health clamp, finite amounts and the death transition, the effect lifecycle (apply, cancel, timer
end, replace in the same and another app, leave then rejoin, a pending timer on a destroyed player, non-finite and
huge durations), the effect cleared on respawn (server and client effects), the multiplier math and `jump: 0`. Then `npm test`,
`npm run build`, `npm run lint`. Browser e2e is not run here (`agent-browser` is not installed on the test host).

## Implementation steps

1. Pure helpers `playerHealth.js` and `effectMovement.js` with tests.
2. Authz: drop `health`, protect server effects; tests.
3. Proxy: server-only `damage`/`heal`/`respawn` (respawn ends any effect), server effect marker, server duration timer, `ef: null`
   broadcast on end, `speed`/`jump` options.
4. `ServerNetwork` resync, `PlayerRemote` `death` event, `Apps.js` internal event, `PlayerLocal` multipliers.
5. Scripting docs.

## Changes after review (2026-12-23)

The PR review found that a server-effect timer, or a stale proxy's `$cleanup`, that ran after the player left
sent `ef: null` for an id a rejoined player now uses. Fixed as described above: no send for a destroyed player,
and leave ends the effect. The review also led to: the lifecycle moving into `createEffectSlot` with tests,
finite health amounts, the duration clamp, `jump: 0` blocking jumps, the `death` example looking the player up
inside the delay, and the two new Risks entries (`death` reserved, one effect slot).
