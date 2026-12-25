# Per-app script frame budget

Goal: one slow app script can no longer drag down the frame rate of a whole world, because the engine times each
app's per-frame callbacks, stops an app that stays over budget, and logs which app it was.

Status: proposed (PERS-107, parent PERS-103). Branch `feat/script-frame-budget` from `main` @ 4e104e4.

## Problem

Every app that listens to `fixedUpdate`, `update`, `animate` or `lateUpdate` runs inside the world tick, on the
server and on every client. Nothing measures how long those callbacks take. A script that does 30 ms of work per
frame halves the frame rate for every player, and nobody can tell which of the apps in the world is at fault.

## Non-goals

- A synchronous infinite loop (`while (true) {}`) cannot be stopped from inside the same JS thread: the check only
  runs after the callback returns. Fixing that needs each app in its own worker or isolate with a watchdog that
  can terminate it. That is a large change to the script API (every world and node call becomes a message) and
  is left as a future option.
- Memory budgets.
- Timing for one-off event callbacks (`app.on('foo')` from the network, world events, triggers, `setTimeout`).
  They run on discrete events and not every frame, so they rarely cause a sustained slowdown, and wrapping them
  would touch many call sites. Work that a script runs inside a hook and that synchronously calls another app's
  listener is counted against the calling app.
- A per-app timing UI. The existing stats panels show world totals (fps, CPU and GPU on the client, process CPU
  and memory on the server) and have no per-app view, so the log line is the only report.

## Current behaviour

- `src/core/World.js:131-175`: each tick calls `fixedUpdate` (zero or more times), `update` and `lateUpdate` on
  every item in `world.hot`. An app is hot while it has a hot listener or is being moved
  (`src/core/entities/App.js:344-357`, `152-153`).
- `src/core/entities/App.js:209-264`: `App.fixedUpdate`, `App.update` and `App.lateUpdate` call `emit()` for
  `fixedUpdate`, `update` plus `animate`, and `lateUpdate`, each inside a `try`/`catch`. The brief named
  `src/core/systems/Apps.js` as the hook call site; it is not. `Apps.js` only defines the `world` and `app`
  script APIs, and `Scripts.js` only builds the SES compartment, so neither needs a change.
- The crash path: a throw sets `this.scriptError = serializeError(err)`, logs, and calls `crash()`
  (`App.js:321-323`), which is `build(true)`. That unbuilds the app (removing every listener, so it leaves
  `world.hot`), shows `asset://crash-block.glb` instead of the model and does not run the script
  (`App.js:106-110`, `132-136`). Builders see the crash block and can ask `/fix` to send `scriptError` to the AI
  (`src/core/systems/ClientAI.js:113-135`).
- There is no restart button. A crashed app runs its script again on its next `build()`: when a builder edits the
  script or a prop (`src/core/systems/Blueprints.js:32-47`), grabs or moves the app
  (`src/core/systems/ClientBuilder.js:675-707`), or reloads the page. Each runtime crashes on its own: a crash on
  one client does not stop the app on the server or on other clients.

## Proposed change

1. A pure helper `src/core/extras/FrameBudget.js`. `add(ms)` adds a hook's duration to the current frame,
   `endFrame()` closes the frame into a ring buffer of the last `windowFrames` frame totals (a preallocated
   `Float64Array`, running sum and over-budget count, no allocation per call) and returns `true` when the app is
   over budget. `reset()` clears it. An app is over budget only when all three hold:
   - the window is full, so a just-started script is never judged on a few frames;
   - the window's average is above `budgetMs`;
   - at least a quarter of the frames in the window are above `budgetMs`.
   The last rule means one slow frame (a GC pause, a first-time compile, a 2 s stall) can never trip it, however
   long it is. A script that is slow every frame, or slow on every other frame, does.
2. Defaults, as constants in the helper:
   - Client: `budgetMs` 10, `windowFrames` 180. A 60 fps frame has 16.7 ms for everything, including rendering
     and physics. An app whose script alone takes more than 10 ms per frame for 3 seconds already keeps the world
     below 60 fps on that device. Ordinary scripts take well under 1 ms per frame, so this is a wide margin.
   - Server: `budgetMs` 15, `windowFrames` 90. The default server tick is 30 Hz (`src/core/systems/Server.js:3`),
     so 33 ms per tick shared by physics, networking and every app in the world. One app taking 15 ms per tick
     for 3 seconds is half of that. Server hardware is usually faster than a phone, so the higher number still
     catches only real runaways. On a world with a higher `tickHz` the window is shorter in seconds, which is
     fine.
3. `App` gets one `FrameBudget` (server or client numbers from `world.network.isServer`). `fixedUpdate`, `update`
   (around `update` and `animate`) and `lateUpdate` time their `emit()` with `performance.now()` and `add()` it.
   `lateUpdate`, the last hook of the tick, calls `endFrame()`. `build()` resets the budget, so a restarted app
   starts from an empty window.
4. When `endFrame()` returns `true`, the app goes through the existing crash path: `scriptError` gets an error
   whose message names the budget, one line is logged, and `crash()` runs. The line reads
   `script over frame budget: app "<name>" (<id>) averaged 23.4 ms per frame over the last 180 frames (budget 10 ms), stopped`.
   Builders restart it the way they restart any crashed app.
5. A new page `docs/scripting/Performance.md` explains the budget, the numbers, what happens and how to fix a slow
   script, linked from `docs/scripting/README.md`.

## Alternatives considered

- Stop on the window average alone. One 3 s stall would then stop an app, which the brief rules out.
- Stop on the median (more than half the frames over budget). A script that burns 200 ms on every other frame
  would never be stopped.
- An exponential moving average. It needs no buffer, but a single huge spike still pushes it over for a while,
  and its behaviour is harder to explain to script authors than "the last 3 seconds".
- A new `over-budget` app state. It would need its own UI and restart path; reusing the crash path gives builders
  the crash block, `/fix` and the usual restart for free, as the brief asked.
- Making the numbers configurable. The brief asks for constants and no new environment variables.

## Affected parts

`src/core/entities/App.js`, the new `src/core/extras/FrameBudget.js`, the new `docs/scripting/Performance.md`,
`docs/scripting/README.md`, `tests/frame-budget.test.js`.

## Risks and rollback

- Behaviour change for existing worlds: an app that stays over budget is now stopped where before it slowed
  everything down. A heavy but legitimate app on a weak phone could cross 10 ms there and be stopped on that
  phone only, while it keeps running on the server and on other clients. The margins above are chosen so that
  this means the app already made that device unusable.
- The timing includes anything a hook calls synchronously, including another app's listeners, so a fast app that
  calls into a slow one is blamed for both.
- Overhead: two `performance.now()` calls per hook and one ring buffer write per hot app per tick, no allocation.
- Rollback: revert the commits. Nothing is stored or sent over the network.

## Acceptance criteria

- One frame of any length does not stop an app.
- An app whose hooks take more than the budget on most frames for a full window is stopped: it shows the crash
  block, logs the line above once, and has a `scriptError`.
- Editing its script or props, moving it, or reloading the page runs it again with an empty window.
- Apps under budget behave exactly as before.

## Test plan

Node (`tests/frame-budget.test.js`): one long spike is ignored; a sustained overrun trips only once the window is
full; frames that alternate between slow and idle trip; a reset after restart clears the window; the server and
client defaults are as documented. Then `npm test`, `npm run build`, `npm run lint`, and a check that the built
server starts and serves the page. A slow-script run against the real `App` class, bundled with esbuild and stub
world objects, as extra proof outside the committed tests (the source uses extension-less imports that
`node --test` cannot load). The browser e2e (`tests/e2e/smoke.mjs`) needs `agent-browser`, which is not installed
on the build machine.

## Implementation steps

1. Add `src/core/extras/FrameBudget.js` and its tests.
2. Time the hooks in `App.js` and send an over-budget app down the crash path.
3. Add `docs/scripting/Performance.md` and link it.
