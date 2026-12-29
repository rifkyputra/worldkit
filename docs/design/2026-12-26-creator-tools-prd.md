# WorldKit creator tools

**Product requirements document** · Draft 0.3 · 29 December 2026

A builder should be able to package a café’s light switch and two lamps, place the set twice and let visitors operate each set independently. Undoing a placement should leave another builder’s work intact.

## Product decision

Extend the existing browser builder and JavaScript app runtime in small increments. Fix the existing editing bugs, then ship groups and configuration warnings. Both features improve existing apps without new packet types or a new package format. Test them with real builders before starting the groundwork that undo and scene composition need.

**Why now** — A creator can share a single app today. Sharing a working set still requires rebuilding the layout, reconnecting apps and testing updates with another player.

**Who benefits** — Builders can reuse working setups. App authors can expose mistakes and share behavior without hardcoding instance IDs. Visitors see the same result, including when they join late. A solo maintainer can ship each increment independently against a small test world.

## Release order

| Order | Capability | What the creator gains | Depends on |
| --- | --- | --- | --- |
| Fixes | Four editing bugs | Undo restores size. A dropped connection no longer leaves an object stuck. Edits survive a server restart. Scripts reach the other players. | Nothing new |
| 01 | App groups | One switch can address several lamps, connected from the sidebar. | Existing events |
| 02 | Configuration warnings | The sidebar points to a missing field or mesh. | Existing fields |
| Gate | Builder check | Evidence that groups and warnings help before larger work starts. | 01 and 02 |
| Groundwork | Shared editing base | Builders can select several objects and move them without restarting their scripts. | F3, F4 and builder check |
| 03 | Undo and redo | A builder can reverse an edit without overwriting someone else’s work. | Groundwork |
| 04 | Scene composition | A single file can carry a working set of apps. | 01, 02 and 03 |
| 05 | State replication | App authors can share the current light state without custom sync code. | Groundwork and the scope checkpoint |

The work ships as two releases. The **core release** covers the fixes, groundwork and features 01 to 04. The **state release** covers feature 05 and happens only if the scope checkpoint justifies it.

## What counts as success

**Pilot target** — At least four of five first-time builders complete the café exercise in ten minutes each using supplied apps and a one-page guide. Nobody should need to edit JavaScript. The multiplayer checks in the café pilot must also pass. This is the target for the core release. The builder check after feature 02 has its own, smaller target.

**Scope** — Keep Three.js, Node.js, SES, WebSockets and existing single-app files. Defer a new renderer, a marketplace, arbitrary runtime spawning, a general AI agent service and durable world history. All new APIs, limits and targets are proposals.

Baseline — [WorldKit 0.17.0 · 5a5aa96](https://github.com/rifkyputra/worldkit/tree/5a5aa96bacf39691150173e60974e1322812cf31) · [App scripting](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/docs/scripting/app/App.md)

## Fixes · Four editing bugs

**Builder story** — When I undo a resize, the lamp returns to its earlier size. When another builder loses connection while dragging a lamp, I can still pick it up, and its position is saved.

Undo records an object’s size but does not restore it. The server marks an object as being moved or uploaded, and never clears that mark if the builder disconnects. Saving skips marked objects, so later changes to them can be lost.

Draft 0.3 adds two bugs found on 29 December 2026 by running `main` at ebb7307. Stopping the server exits without saving, so edits since the last save are lost, up to a minute with the default setting. The server also refuses `.js` files without telling the builder. A script saved in the editor runs only in that builder’s browser, and a `.hyp` file loses its script on import. Undo and recovery (03, P3) rely on the first fix. Scene composition (04) cannot work without the second.

### Required behavior

- **F1 · Size.** Undoing a move restores position, rotation and scale. This repairs the current local undo. Feature 03 later replaces it.
- **F2 · Disconnects.** When a builder disconnects, release every object they were moving at its last received position and save it. Remove any object whose upload they had not finished. Tell the other browsers about both changes.
- **F3 · Shutdown.** When the server is asked to stop, apply the edits already received, finish held objects and uploads as in F2, then save before exiting. A change made during a save, or a write that fails, stays queued for the next save. A failed save at shutdown is logged and gives a non-zero exit code. A world with saving disabled still saves nothing.
- **F4 · Scripts.** Builders can upload `.js` files. Visitors cannot. The server sends stored scripts as plain text that no web page can run. When the server refuses any file, show its message to the builder and keep the app as it was for everyone, including that builder.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| F-A | Resize a lamp, then undo. | Both browsers show the earlier size. |
| F-B | Disconnect builder A in the middle of a drag. Let builder B move a different lamp. Save and restart. | The first lamp keeps its last received position and can be selected. |
| F-C | Disconnect builder A in the middle of an upload. | The unfinished object disappears for everyone. |
| F-D | Place one lamp and hold another, then stop the server before the next save. Restart. | Both lamps are there, the held one at its last received position and selectable. |
| F-E | Move a lamp while the world is saving. Make one database write fail. | The later position and the failed write are both saved the next time. |
| F-F | Save a script in the editor and import a `.hyp` file with a script. Join from a second browser, then restart. | Both scripts run on the server and in both browsers. A visitor’s script upload is refused. |
| F-G | Have the server refuse a script, a model and a scene import. | The builder sees each message. No app or scene changes in any browser. |

References — [WorldKit builder](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ClientBuilder.js) · [Server disconnects and saving](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ServerNetwork.js)

## 01 · App groups

**Builder story** — I can connect two lamps to one switch by typing the same group name for each of them in the sidebar. Replacing a lamp requires no change to the switch.

Today, `app.emit()` and `world.on()` deliver local events across apps. Authors filter recipients themselves. Groups give each app a way to opt into a smaller audience on the same server or browser.

Sidebar fields belong to a blueprint, so every lamp sharing that blueprint has the same values. Group names must belong to the placed object instead. Two linked lamps can then answer to different switches.

### Builder experience

Show a **Groups** field for the selected app, whether or not its script declares any fields. The builder can add and remove names and pick from names already used in the world. The change affects only that object and applies without restarting its script.

### Proposed script API

```js
// Lamp app, in the server runtime
if (world.isServer) {
  app.onGroup('setPower', ({ on }) => setLamp(on))
}
// Separate switch app
function switchOn() {
  if (world.isServer) world.emitGroup(app.groups, 'setPower', { on: true })
}
```

`app.groups` lists the names the builder assigned plus any the script added, so neither script contains a group name. The switch calls `switchOn()` after validating the interaction. The lamp’s own `setLamp()` function sends updates to browsers and stores the value in `app.state` for late joiners. Feature 05 can replace that code later.

### Required behavior

- **G1 · Membership.** Save builder-assigned names with the placed object and join them before its script runs. Scripts can also call `app.addToGroup(name)` and `app.removeFromGroup(name)` until the next rebuild. Scripts cannot remove a name the builder assigned. Repeated joins have no effect. `world.getGroup(name)` returns a read-only snapshot of instance IDs. An unknown group returns an empty list.
- **G2 · Delivery.** `world.emitGroup()` accepts one name or a list. Match explicit group listeners only. Deliver once per registered handler in the membership snapshot at send time, even when sender and recipient share several groups. Skip destroyed recipients. Isolate handler failures and copy plain data per recipient. Pass the engine-supplied sender ID and matching group names separately.
- **G3 · Boundaries.** Keep group messages separate from lifecycle callbacks and network events. Block reserved names. Remove memberships and subscriptions on teardown, including rebuilds and crashes. A group name grants no permission to edit another app. Only builders can change assigned names, and the server checks each change and limits the number and length of names.
- **G4 · Scope.** Standalone apps share world scope. Packaged apps default to their own placement in feature 04. Matching names in separate placements stay independent.
- **G5 · Editing.** Duplicating an object, or deleting it and undoing, keeps its assigned groups. A group change is a setting. It creates no undo entry and does not block undo of a move.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| G-A | Join lamp A twice and B once. Leave C outside. Send once. | A and B react once each. C stays unchanged. Group delivery emits zero packets. |
| G-B | Rebuild A ten times. Remove B. Send again. | Only A reacts, once. Lookup contains A alone. |
| G-C | One handler throws. Another listens for the same message. | The second still runs. No ordinary `app.on` or lifecycle callback fires. |
| G-D | Assign two linked lamps to different groups in the sidebar. Send to one group, then restart the world and send again. | Only the matching lamp reacts each time. Neither script was edited. |

References — [WorldKit events](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/Events.js) · [App lifecycle](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/entities/App.js) · [Godot groups](https://docs.godotengine.org/en/stable/tutorials/scripting/groups.html)

## 02 · Configuration warnings

**Builder story** — When a lamp fails to light, I can tell whether I forgot its label or imported a model without the expected bulb. I can fix the issue from the sidebar without opening the console.

WorldKit already generates fields from `app.configure()`. Several instances can share the same blueprint and its properties. The sidebar should show which instances a correction will affect.

### Proposed script API

```js
app.configure([
  { key: 'label', type: 'text', label: 'Lamp label', required: true }
])
app.validate({ requiredNodes: ['Bulb'] })
```

Start with declarative checks. Checking a cached report must never execute arbitrary validator code, rebuild an app or reset its state.

### Required behavior

- **V1 · Evaluation.** Check visible required fields after defaults and visibility conditions apply. Missing values and blank text fail. Valid zero and false values pass. Check exact model node IDs only after the model is ready.
- **V2 · Editor.** Show an issue count beside the selected app. Selecting a field issue focuses its input. A node issue names the missing node and suggests replacing the model or correcting the name. Warnings allow saving a draft.
- **V3 · Freshness.** Recheck on completed builds and relevant changes, never every frame. Refresh all affected instances of a shared blueprint. Discard older build results and remove reports when instances disappear.
- **V4 · Report access.** Keep the cached report inside the editor and show it only to builders. Each entry has an instance ID, blueprint ID, version, status and issues. Each issue carries a stable code, severity, message and optional field or node. Omit secrets and raw prop values. Do not expose the report to app scripts, because every script in a world can call `world` methods. Access for external tools needs its own permission design and is deferred.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| V-A | Load a lamp with a blank label and no Bulb node. | Two issues appear. Selecting the label issue focuses the input. The model issue names Bulb. |
| V-B | Fix both issues on a blueprint shared by two lamps. Read the report twice. | Both copies clear. Reading adds no edits, rebuilds or network writes. |
| V-C | Hide a required field, then test a loading, unchecked or crashed app. | Hidden fields raise no issue. Only a finished check with no issues can show Passed. |
| V-D | Open the world as a visitor. Try to read the report from an app script. | The visitor sees no issues. The script finds no report method. |

**Example message** — “This model has no node named Bulb. Rename the bulb mesh to Bulb or choose a compatible model.”

References — [WorldKit fields](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/docs/scripting/app/Props.md) · [Builder sidebar](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/client/components/Sidebar.js) · [Godot configuration warnings](https://docs.godotengine.org/en/stable/classes/class_node.html#class-node-private-method-get-configuration-warnings)

## Gate · Builder check

**Decision to make** — Do groups and warnings help a first-time builder enough to justify the larger changes that follow?

Give each of five first-time builders a switch and two linked lamps. The lamps are missing their required label and nothing has a group. Ask the builder to clear the warning, connect both lamps to the switch and turn them on. Supply a one-page guide.

**Target** — At least four of five finish within five minutes each without help or JavaScript. If the target is missed, fix the most frequent blocker and rerun before starting the groundwork.

## Groundwork · Shared editing base

**Builder story** — I can select a switch and two lamps, then move them together. The lamps stay lit while I do it.

Features 03 and 04 both assume abilities the builder does not have yet. Today it selects one object at a time. Picking up or dropping an app restarts its script and clears its state. The browser enforces pinning, but the server does not. Browsers do not tell the server which version they run.

### Required behavior

- **B1 · Version check.** The browser sends its protocol version when it connects. The server turns away a missing or incompatible version with a message asking the visitor to reload, before any editing is possible. Feature 03 adds the first new packets, so this check ships before it.
- **B2 · Multi-select.** Builders can add objects to the selection, remove them and see how many are selected. Move, rotate, uniformly scale, duplicate and delete apply to the whole selection around a visible pivot. Start with 32 objects. Pinned objects and the world scene cannot join. Selecting a single object works as it does today.
- **B3 · Moves without restarts.** Picking up, dragging and dropping an app changes only its transform. Its script keeps running and `app.state` survives. Physics stays off during the drag, as it does today. Apps that set `resetOnMove`, or that place nodes directly in world space, keep the current restart so existing scripts still work.
- **B4 · Locks.** The server rejects a move, rotation, scale or deletion of a pinned object, and any edit to an object another builder is moving. Any builder can unpin. Exporting a locked app marks the copy as frozen, as it does today. The server rejects changes to a frozen app’s script, model, details and flags, while its sidebar fields stay editable.
- **B5 · Two-browser tests.** One command starts a fresh server and runs separate builder and visitor sessions against it. Run it on every pull request with the unit tests, lint and build.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| B-A | Connect with a missing version, an incompatible version and the current one. | The first two see the reload message and cannot edit. The third joins. |
| B-B | Select three lamps, one of them lit. Move, rotate and scale them together. | All three keep their layout in both browsers. The lit lamp stays lit and no script restarts. |
| B-C | Move an app that sets `resetOnMove` and one that uses world-space nodes. | Both behave as they did before this change. |
| B-D | Send edits directly to the server for a pinned object, a frozen script and an object another builder is moving. | The server rejects each one. Nothing changes in any browser. |

References — [WorldKit builder](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ClientBuilder.js) · [App lifecycle](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/entities/App.js) · [Server authorization](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/server/authz.js) · [Browser client connection](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ClientNetwork.js)

## 03 · Undo and redo

**Builder story** — I can move, resize or delete a set of lamps, then reverse the whole edit in one step. If another builder has changed the same object, WorldKit tells me why undo stopped.

The current builder stores up to 50 undo entries in the browser. A shared world also needs the server to decide whether a reversal is still valid. This feature builds on the multi-select, locks and version check from the groundwork.

### Builder experience

Show **Undo Move lamps** and **Redo Move lamps** in the builder toolbar. Support Ctrl or Cmd + Z and the same shortcut with Shift for redo. Keep native text editing shortcuts when a field has focus. Disable unavailable actions and show pending edits until acknowledged.

### Required behavior

- **U1 · One gesture, one entry.** Record create, duplicate, delete and completed transforms, including position, rotation and scale. A drag makes one entry, even when it moves several objects. Selection, previews, cancellation, rejected requests and unchanged values make none.
- **U2 · Session history.** Keep up to 50 acknowledged edits per builder session. An accepted new edit clears only that builder’s redo list. Reconnecting starts an empty history. Gameplay, settings, script changes and blueprint edits are outside this version.
- **U3 · Server decisions.** The server groups edits under a command ID and records before and after values. Verify current build permission, target identity, revision, lock (B4) and active mover for each affected target before an edit, undo or redo. Reject partial changes. Never accept a client-supplied inverse as authority.
- **U4 · Conflicts.** Track revisions on all edit paths except assigned groups (G5). A later change to another object must not block undo. On conflict, preserve the world, name the affected object and offer to discard the stale entry. Retrying an acknowledged request ID must never repeat its effects.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| U-A | Move a lamp, then rotate and resize it. Undo all three edits and redo them. | Both clients see the correct intermediate and final transforms, including scale. |
| U-B | Builder B edits one target in A’s last batch. A presses Undo. | No target changes. A sees which object changed. A separate run with an unrelated edit succeeds. |
| U-C | Revoke build permission before redo. Retry an earlier duplicate request. | No unauthorized change or duplicate object appears. |
| U-D | Undo a deletion, then make a different accepted edit. | The object returns with its saved configuration. Redo clears. Undo does not restore prior gameplay state. |

**Conflict message** — “Can’t undo Move lamps. Another builder changed Left lamp. Nothing moved.” Offer **Show object** and **Discard undo entry**.

References — [WorldKit builder](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ClientBuilder.js) · [Server authorization](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/server/authz.js) · [Godot UndoRedo](https://docs.godotengine.org/en/stable/classes/class_undoredo.html)

## 04 · Scene composition

**Builder story** — I can export a café switch with its two lamps, drop the file into another world and move all three together. A second copy works independently even when both sets use the group name `lights`.

Today a standard `.hyp` file carries one blueprint and its referenced assets. Extend the builder with a versioned package for a tree of apps. Keep ordinary single-app exports unchanged.

### Builder experience

Select several apps using the groundwork’s multi-select, choose **Export as set**, then choose a root to define the pivot. Review the hierarchy, script count and file size before export. On import, preview the footprint and confirm placement as one undoable command. Selecting a child selects the set for movement and exposes the child’s issues in the sidebar.

### Required behavior

- **C1 · Portability.** Capture a rooted tree with stable local keys, parent links, local transforms, blueprint snapshots, assigned groups and deduplicated assets. Include the configuration needed to run each app. Exclude session IDs, player data, history and live gameplay values. A locked app exports as a frozen copy, as it does today.
- **C2 · Placement.** Allocate fresh IDs for every placement and child. Keep shared blueprint relationships inside a copy. Edits in one copy cannot change another. Persist links through save and reload. Move, rotate, uniformly scale, duplicate, delete or undo a set as a unit. Moving a set restarts no scripts, except in apps that keep the restart under B3.
- **C3 · Admission.** Validate the full tree, then upload and verify every asset while nothing is placed. Create all blueprints and apps in one server command, which either succeeds completely or changes nothing. A failure must leave no blueprint behind, unlike today’s single-app import. Normal asset cleanup removes files from a failed import. Check builder permissions, total upload size, allowed content and unique keys. Start with 32 apps and four levels including the root. Reject cycles and unknown versions. Show the failing path.
- **C4 · Compatibility.** Preserve flat imports and exports. Reject multi-app packages explicitly in the startup scene and collection loaders until supported. Defer remote dependencies and automatic updates.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| C-A | Import twice. Rotate one root 90 degrees, scale it and toggle its switch. | Child offsets follow the root. Only that copy’s two lamps react. One undo reverses the scale of the whole set. |
| C-B | Try a cycle, missing asset, failed upload or 33rd app. | Each failure identifies the cause and leaves zero placed objects, blueprints, running scripts or history entries. |
| C-C | Save, restart with asset cleanup enabled, then join late. Delete and undo a set. | Both sets retain their layout and assets. Restored members register only once. |

**Failure boundary** — A script that fails after placement marks its child as broken. The builder can undo placement. External effects already triggered by scripts cannot be reversed.

References — [WorldKit package format](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/extras/appTools.js) · [Asset cleanup](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/server/cleaner.js) · [Godot scene instances](https://docs.godotengine.org/en/stable/tutorials/scripting/nodes_and_scene_instances.html)

## 05 · Declarative state replication

**App author story** — I can declare that a lamp’s power is shared. Everyone sees the same value, including someone who arrives after the switch was pressed.

Today `app.state` reaches new clients in the initial snapshot. Authors handle live updates with events. This feature ships separately from the core release, and only if the scope checkpoint shows that authors repeat the same code. Keep both APIs available. Add a separate, server-owned channel for declared values.

### Proposed script API

```js
// Lamp script, declared on both server and browser
const lamp = app.sync({ on: { default: false } })
if (world.isServer) {
  app.onGroup('setPower', ({ on }) => { lamp.on = on })
}
if (world.isClient) lamp.watch('on', value => renderBulb(value))
```

The server switch validates each visitor request before sending a local group message. The lamp’s server script writes the value. Each browser runs the app’s `renderBulb` function with the initial value and subsequent changes.

### Required behavior

- **R1 · Ownership.** One flat schema per app instance. Allow booleans, finite numbers and short strings. Infer types from defaults and reject invalid changes. Start with 32 fields and 256 UTF-8 bytes per string. Refuse client writes, including via legacy entity edits. Never sync secrets.
- **R2 · Changes.** Send only changed fields, at most once per field per network tick. Combine repeated writes into the final value. A change back to the previous value within that tick produces no delta. Keep one-shot effects such as sounds on the event API.
- **R3 · Joining.** Deliver the current snapshot before the first watcher callback. Reconcile newer deltas during loading. Drop duplicate, out-of-order and obsolete updates using instance identity, generation and sequence. Never rebuild the app for a value change.
- **R4 · Lifetime.** Preserve values across moves and client reconnects. Reset on blueprint version changes, fresh placement or server restart. Release watchers on teardown. Defer persistent fields, client authority, continuous motion and interpolation.

### Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| R-A | Toggle on while two browsers watch. Join from a third with a slow model load. | All three settle on the server value. The new browser never renders a false default first. |
| R-B | Write true, false, true in one tick starting from false, then wait 60 seconds. | One field update per observer, then zero sync deltas while idle. |
| R-C | Try a direct client write, a wrong type and a delayed update after replacement. | No invalid value appears on any peer. A valid later update still works. |

References — [WorldKit networking](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/docs/scripting/Networking.md) · [Server snapshots](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/systems/ServerNetwork.js) · [Godot replication](https://docs.godotengine.org/en/stable/classes/class_scenereplicationconfig.html)

## Café pilot and release tests

**Decision to make** — Can a new builder create a reusable interaction without writing code, and can two builders safely edit the result while visitors are connected?

### Prepare the test world

Supply a floor, one working switch app, two lamps sharing a blueprint with a missing required label, a spare ungrouped lamp and a one-page guide. Assign the switch and its two lamps the group name `lights` in the sidebar. The supplied lamps share their state with the existing APIs, so the pilot does not depend on feature 05. Provide two builder accounts and one visitor. Use a fresh world for each pilot.

### Timed builder exercise

| Step | Ask the builder to do this | Observe |
| --- | --- | --- |
| 1 | Find the lamp warning and enter a label. | Both linked lamps clear the warning. The builder can explain why both changed. |
| 2 | Use the switch as root and export the two lamps with it. | A single portable file contains the three apps. The spare lamp stays outside. |
| 3 | Import the file twice. Move and rotate the second copy, then undo and redo. | Each operation moves all three members together. The other copy stays put. |
| 4 | Turn on the first imported set and leave the second off. | Exactly two lamps light. The original set and spare lamp stay off. |

**Measurement** — Start at the first editable frame and stop when step 4 succeeds. Record completion, elapsed time, first blocker and any facilitator intervention. Target four of five independent completions within ten minutes. If the target is missed, address the most frequent blocker and rerun before adding features.

### Multiplayer checks after the timed task

- **P1 · Shared view.** Start a new visitor session. Both builders and the visitor must see the same two lit lamps. The visitor can use an allowed switch but cannot place apps, undo or change a lamp’s state except through the switch.
- **P2 · Competing edits.** A moves a set. B moves that set again. A’s undo must identify the conflict and leave B’s placement intact. Repeat with B moving a different set. A’s undo must now succeed.
- **P3 · Recovery.** Save and restart. All layouts and assigned groups return and every lamp starts off. Toggle again and check that each lamp receives one event. Import a damaged file and verify that object and history counts do not change.

**Release threshold** — The core release needs all three multiplayer checks and every acceptance test for the fixes, groundwork and features 01 to 04. The state release needs R-A to R-C and a repeat of P1 to P3 with lamps that use `app.sync()`. The core release never waits for feature 05. The pilot measures usability separately. A fast completion never excuses a lost edit or divergent state.

## Implementation and rollout

**First deliverable** — Ship the first two fixes. Then add group membership, the sidebar field, scoped local messages and teardown tests. Include a plain switch and lamp example with the API. Release configuration warnings next, then run the builder check before taking on larger changes.

**Status on 29 December 2026** — F1, F2, groups and configuration warnings are merged. The builder check kit is ready and its five rounds are still open. F3 and F4 come next and do not wait for those rounds.

### Suggested issue sequence

| Issue | Smallest useful change | Evidence before release |
| --- | --- | --- |
| WK-F1 | Restore scale in the current undo. | F-A. |
| WK-F2 | Release moved objects and remove unfinished uploads on disconnect. | F-B and F-C. |
| WK-F3 | Save when the server stops. Keep changes that arrive during a save. | F-D and F-E. |
| WK-F4 | Accept builder scripts, send them as plain text and report every refused upload. | F-F and F-G. |
| WK-G | Add group methods to app and world proxies and a saved Groups field to the sidebar. Clean up at app teardown. | G-A to G-D and a two-lamp example where sending to a group adds no network traffic. |
| WK-V | Evaluate field and model rules. Surface cached issues in the sidebar. | V-A to V-D and a builder fixing a lamp without logs. |
| Gate | Run the builder check. | Four of five builders finish within five minutes. |
| WK-B5 | Add the two-browser test command and run it on pull requests. | F-A to F-D and F-F pass automatically. |
| WK-B1 | Send and check the protocol version. | B-A. |
| WK-B3 | Move apps without restarting them. | B-C, and B-B with one lamp. |
| WK-B2 | Add multi-select to the builder. | B-B. |
| WK-B4 | Enforce pinned, frozen and active-mover rules on the server. | B-D. |
| WK-U | Replace local reversal for supported edits with server-acknowledged history. | U-A to U-D in two browsers, including scale and permission changes. |
| WK-C | Add the package reader, writer and preview. Reuse WK-U for placement and reversal. | C-A to C-C, plus a legacy file round trip and restart. |
| Core release | Run the café pilot. | The timed target and P1 to P3. |
| WK-R | If the checkpoint passes, add declared fields, snapshot delivery and ordered changes. Migrate only the sample lamps. | R-A to R-C and a trace comparing manual events with the new code. |

### Safeguards for every release

- **Compatibility.** Keep existing scripts and flat files working. Append packet IDs without renumbering existing ones. Raise the protocol version from B1 whenever an older browser could misread a change.
- **Verification.** Add focused Node tests. Run `npm test`, `npm run lint` and `npm run build`. From the groundwork onward, run the two-browser tests from B5. Run the café fixture with physics enabled and disabled.
- **Resource use.** In a test world, compare 100 idle lamps before and after each change. Record frame time, server memory and network bytes. Require zero idle group or sync packets, no per-frame validation and no leftover memberships or watchers after 20 teardown cycles.
- **Recovery.** Trial protocol and file changes on a copy of a saved world. Verify backup restoration before rollout. If an older build cannot read saved sets, restore a compatible backup with the matching server and client. Warn operators that changes since that backup would be lost.

**Scope checkpoint** — Before WK-R, compare the manual networking code for a lamp and a counter. If they repeat the same initialization and update logic, move it into the runtime. Otherwise keep WK-R in the backlog until a second use case emerges. The core release is complete either way.

Engineering links — [Packet registry](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/src/core/packets.js) · [Browser smoke test](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/tests/e2e/smoke.mjs) · [Backup script](https://github.com/rifkyputra/worldkit/blob/5a5aa96bacf39691150173e60974e1322812cf31/scripts/backup-world.mjs)
