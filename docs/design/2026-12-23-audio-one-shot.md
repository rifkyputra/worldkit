# One-shot sounds, preload, `onEnd` and fades

Goal: a script can fire many short sounds at once without them cutting each other off, load sounds before they are
needed, know when a sound has finished, and fade music in and out.

Status: proposed (PERS-93, parent PERS-90). Branch `feat/audio-one-shot` from `main` @ 3c9e35f.

## Problem

Game scripts need coins, footsteps and hits that overlap, music that starts on time and fades, and a way to chain
sounds. Today every sound is an `audio` node that holds one source, loads lazily and gives no end signal.

## Non-goals

Server-triggered sounds broadcast to clients, playlists, audio sprites, reverb and any input or gameplay change.

## Current behaviour

- `src/core/nodes/Audio.js:309-362`: `play()` keeps one `AudioBufferSourceNode` in `this.source`. A second `play()`
  while it plays does nothing (`if (this.source) return`, line 316), and `play(true)` stops the first one
  (line 315). Either way two plays of one node never overlap. The brief said a new play cancels the previous one;
  that is only true for `play(true)`, plain `play()` drops the new one. The counter `this.n` (line 317) makes a
  stale async load give up.
- The buffer loads on the first `play()` (`loader.get`, then `loader.load('audio', src)`, lines 320-321), so the
  first play starts late.
- `source.onended` only calls `this.stop()` (line 359). The proxy (lines 402-505) has no `onEnd`.
- The `volume` setter writes `gain.value` directly (line 139). There is no ramp.
- `src/core/systems/ClientAudio.js:13-25` builds a master gain and the group gains `music`, `sfx` and `voice`.
  The audio node only accepts `music` and `sfx` (`Audio.js:10`). `ready()` (line 45) queues work until the first
  click, touch or key unlocks the context.
- `src/core/systems/Apps.js:57-240` holds the `world` script methods. The server world has no `world.audio`, and
  `ServerLoader` rejects every `audio` load (`ServerLoader.js:180`).

## Proposed change and script API

1. `world.playSound(src, { position, volume, group, spatial, playbackRate })`, client only. Each call creates its
   own buffer source and gain (plus a panner when spatial) on `ClientAudio`, wired to the group gain, and
   disconnects them when the sound ends. `group` is `'sfx'` (default) or `'music'`, like the node. `position` is a
   `Vector3` or `[x, y, z]`; a sound with a position is spatial unless `spatial: false`, and `spatial: true`
   without a position throws. The panner uses the audio node defaults. At most 32 one-shots play or load at once.
   When the cap is full, the oldest one-shot is stopped so the newest call always plays: a stolen sound that is
   playing stops at once, fires no callback and disconnects its nodes; a stolen sound that is still loading never
   starts. A call made before the first user gesture is dropped rather
   than queued, so a burst of stale sounds does not play on the first click. If the app is destroyed while the
   buffer loads, the sound does not start. On the server it does nothing and warns once.
2. `world.preloadSound(src)` loads the buffer into the loader cache and returns a promise that resolves when it is
   ready (resolves at once on the server). The audio node also starts loading its `src` when it mounts or when
   `src` changes on a mounted node, so its first `play()` starts quickly.
3. `audio.onEnd = fn`: called once when a non-looping sound reaches its end by itself. It does not fire on
   `stop()`, `pause()`, a rebuild after a property change, or for a play that a newer play replaced. A thrown error
   is logged and does not break playback.
4. `audio.fade(volume, seconds)`: ramps the gain linearly from its current level to `volume` over `seconds`
   (`linearRampToValueAtTime`). `.volume` reads the target at once and keeps it afterwards. A fade called before
   the sound has a gain (for example right after `play()` while the buffer loads) is remembered and applied when
   playback starts, at the point the ramp has reached by then. Setting `.volume` cancels a running fade. `volume`
   must be a finite number `>= 0` and `seconds` a finite number `>= 0`; `0` seconds sets the volume at once.

The pure parts live in `src/core/extras/sound.js` so Node tests can run them: the option checks, the fade check
and fade position, a concurrency limiter, and a play tracker that decides which play may fire `onEnd`.

## Alternatives considered

- Drop the new call when the cap is full. It is a little simpler, but the sound the player just caused would be
  silent while an older one plays on. Rifky chose stealing the oldest on 2026-12-23 (PR #8 review).
- Pool `audio` nodes in the script. Every script would reinvent it, and nodes cost more than a bare source.
- Queue one-shots until unlock, like `audio.ready()`. That plays a burst of stale sounds on the first click.

## Affected parts

`src/core/nodes/Audio.js`, `src/core/systems/ClientAudio.js`, the `worldMethods` object in
`src/core/systems/Apps.js`, the new `src/core/extras/sound.js`, `docs/scripting/nodes/types/Audio.md`,
`docs/scripting/world/World.md`, `tests/sound.test.js`.

## Risks and rollback

Existing scripts keep working: `play`, `pause`, `stop`, `volume` and the spatial settings behave as before, apart
from the `volume` setter now also cancelling a scheduled ramp. Preloading on mount fetches an audio file a little
earlier than before, which costs bandwidth for nodes that never play. Rollback: revert the commits.

## Acceptance criteria

- Ten `world.playSound()` calls in one frame are all heard, overlapping.
- More than 32 at once never exceed 32 live sources, and the newest call always plays.
- `world.preloadSound()` then `world.playSound()` starts without a load delay; an `audio` node's first `play()`
  starts quickly.
- `onEnd` fires once at the natural end, and never after `stop()`, `pause()` or a replaced play.
- `fade(0, 2)` silences music over two seconds and `volume` reads `0` afterwards.
- On the server `world.playSound()` warns once and `world.preloadSound()` resolves.

## Test plan

Node (`tests/sound.test.js`): the limiter cap, oldest-first stealing and release, the play tracker rule, option and fade validation, and
the fade position. Then `npm test`, `npm run build`, `npm run lint`. Browser by hand: a test app firing a burst of
one-shots, a music node with `onEnd` and fades. The browser e2e (`tests/e2e/smoke.mjs`) needs `agent-browser`,
which is not installed on the build machine.

## Implementation steps

1. Add `src/core/extras/sound.js` and its tests.
2. `ClientAudio.playSound()` and `ClientAudio.preload()`.
3. `world.playSound()` and `world.preloadSound()` in `Apps.js`.
4. Audio node: preload on mount and `src` change, play tracker, `onEnd`, `fade()`.
5. Docs.
