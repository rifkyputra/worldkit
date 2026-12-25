# Performance and the frame budget

Every app that listens to `fixedUpdate`, `update`, `animate` or `lateUpdate` runs inside the world's frame, on
the server and on every client. If one app takes too long there, the whole world slows down for everyone. To keep
one app from doing that, the engine times each app's per-frame callbacks and stops an app that stays over budget.

## The budget

Each runtime adds up the time an app's `fixedUpdate`, `update`, `animate` and `lateUpdate` callbacks take in one
frame, and looks at the last few seconds of frames:

| Runtime | Budget per frame | Window |
| --- | --- | --- |
| Client | 10 ms | last 180 frames (about 3 s at 60 fps) |
| Server | 15 ms | last 90 ticks (about 3 s at the default 30 Hz) |

An app is stopped only when the window is full, its average over the window is above the budget, and at least a
quarter of the frames in the window are above the budget. A single slow frame, such as a garbage collection pause
or the first run of a function, never stops an app, however long it is. An app that is slow on most frames, or on
every other frame, is stopped.

For comparison, a 60 fps frame has 16.7 ms for everything, including rendering and physics, and a typical script
takes well under 1 ms per frame.

## What happens when an app goes over

The app is stopped the same way as an app whose script throws an error:

- it stops receiving events and shows the crash block in place of its model;
- one line is logged, in the browser console on a client or in the server log on the server, for example
  `script over frame budget: app "Spinner" (Xk3p...) averaged 23.4 ms per frame over the last 180 frames (budget 10 ms), stopped`;
- in a world with the AI assistant enabled, a builder can aim at it and run `/fix`, as for any crashed app.

Each runtime decides on its own. An app that is too slow on one weak phone is stopped on that phone only and keeps
running on the server and on other clients.

To start it again, do what you would do for a crashed app: edit and save its script or a prop, move it, or reload
the page. It then starts with an empty window.

## Keeping a script under budget

- Subscribe to update events only while you need them, and `app.off()` them when you are done. Apps without
  update listeners cost nothing per frame.
- Do not repeat work every frame that only changes now and then. Cache results, and recompute them only when the
  input changes.
- Spread a big job over several frames: process a slice of the items each `update` instead of all of them at once.
- Use `setTimeout` for work that does not need to run every frame, such as checking a score or spawning a wave.
- Do heavy logic on the server only (`world.isServer`) when clients do not need it, and send them the result with
  `app.send()`.

The budget cannot stop a script that never returns, such as `while (true) {}`, because the check runs after each
callback finishes. That freezes the runtime, so avoid unbounded loops.
