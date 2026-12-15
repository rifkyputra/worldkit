# Fix: early teleport, absolute WORLD, settings key allowlist

Status: proposed (PERS-41, PR 1 of 5). Branch `fix/teleport-world-path-settings` from `main`.

## Problem

1. **Early teleport crashes the client.** `PlayerLocal.teleport()` calls `this.capsule.getGlobalPose()`
   (`src/core/entities/PlayerLocal.js:1160`), but the capsule is created only in `init()` after the preloader
   (`initCapsule()`, line 184). A server-side `player.teleport()` in `world.on('enter')` arrives first, and the
   client throws `TypeError: Cannot read properties of undefined (reading 'getGlobalPose')`. Seen while building
   the chill6 Lounge.
2. **An absolute `WORLD` is not honoured.** `src/server/index.js:29` uses `path.join(rootDir, config.world)`, so
   `WORLD=/srv/world` becomes `<repo>/srv/world`. `scripts/backup-world.mjs:11` repeats it. `SCENE_HYP` already
   uses `path.resolve`.
3. **Any builder can set any settings key.** `ServerNetwork.onSettingsModified` calls
   `world.settings.set(data.key, data.value)` with no key check, and `Settings.modify` assigns `this[key]`. In
   Free Build every visitor is a builder, so a visitor can overwrite `set`, `changes`, `hasAdminCode` or any
   other property on the server's `Settings`, and the change is broadcast to every client.

## Change

1. In `teleport()`, if `this.capsule` is missing, store `{position, rotationY}` as `this.pendingTeleport`, set
   `base` position and rotation, and return. After `initCapsule()` in `init()`, replay and clear it.
2. Use `path.resolve(rootDir, config.world)` in `src/server/index.js` and `scripts/backup-world.mjs`. Relative
   values behave as before.
3. Export `SETTINGS_KEYS` and `validateSetting(key, value)` from `src/core/systems/Settings.js`. Types:
   `title`/`desc` string|null, `image`/`avatar` file object|null, `customAvatars`/`ao` boolean,
   `voice` 'disabled'|'spatial'|'global', `rank` 0..2, `playerLimit` integer ≥ 0. `onSettingsModified` drops
   and logs invalid writes. `Settings.modify` ignores unknown keys, which also covers a hostile server. The
   keys match every `settings.set` in `Sidebar.js`. `MenuMain.js` also writes `model` and `public`, but it is
   commented out of `CoreUI.js`, so those keys are dead.

## Not changing

Upstream behaviour for valid settings; spawn handling.

## Risks and rollback

If the validator is too strict, a legitimate admin change is dropped. It is logged, and the tests cover every
field the Sidebar writes. Rollback: revert the PR.

## Tests

- `tests/settings.test.js`: valid and invalid values for every key; unknown and internal keys are rejected.
- `tests/config.test.js`: an absolute WORLD stays absolute, a relative one joins rootDir.
- Browser: a test app teleports on `enter`; there is no client error and the player lands at the target.
  This check runs in a throwaway local merge with `feat/scene-hyp` so `SCENE_HYP` can install the app.
- `npm test`, `npm run lint`, `npm run build`.
