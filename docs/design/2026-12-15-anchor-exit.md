# `applyEffect({ exit })`: where a player leaves an anchor

Status: proposed (PERS-41, PR 5 of 5). Branch `feat/anchor-exit` from `main`.

## Problem

When an anchored effect ends (a seat, for example), `PlayerLocal.fixedUpdate` re-enables the capsule at the
anchor's pose, which `lateUpdate` snapped every frame. Anchors usually sit inside furniture colliders, so the
player pops out on top: in the Lounge, sitters landed on the bench backrest. Scripts work around it by
teleporting in `onEnd`.

## Change

A new optional field, `exit`, in `player.applyEffect`, copied into `effect.exit`. The proxy accepts a
`Vector3` or an array and stores a plain array, so it serialises:

- omitted: current behaviour (no change for existing apps).
- `'restore'`: return to the position and yaw the player had when the anchor took hold.
- `[x, y, z]`: an offset in the anchor's local space (e.g. `[0, -0.4, -0.8]` steps forward and down). The player
  faces the anchor's forward yaw.

`PlayerLocal` records the pre-anchor position and the last anchor matrix while anchored. When the anchor
releases, it computes the exit pose, snaps the capsule there and sends the usual teleport-flagged
`entityModified`, so remote players see it. Document it in `docs/scripting/world/Player.md`.

## Risks

An exit point inside geometry would still collide. That's the script author's choice, and `'restore'` is always
a free spot. Rollback: revert.

## Tests

Browser: a test app with an anchor inside a box collider. Leaving with `exit` omitted pops on top as today;
`'restore'` returns to the start; an offset lands in front. The remote view matches. `npm test`, lint, build.

Review (2026-12-15): the exit math moved to `src/core/extras/anchorExit.js` (`anchorExitPose`, `normalizeExit`),
plain numbers so `tests/anchor-exit.test.js` can run it in Node. Writing that test showed the first version took
the yaw from `Quaternion.setFromRotationMatrix()` on the anchor's world matrix, which assumes no scale: on a
scaled anchor the player faced the wrong way (e.g. -2.29 rad instead of -2.10 at scale 2). The yaw now comes
from the matrix's forward column, which is right at any uniform scale.
