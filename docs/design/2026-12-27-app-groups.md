# App groups

Goal: a builder can connect two lamps to one switch from the sidebar, without either script knowing a group name or
an instance ID.

Status: proposed (PERS-111). Feature 01 of the [creator tools PRD](2026-12-26-creator-tools-prd.md), G1 to G5.
Branch `feat/app-groups`.

## Problem

`app.emit()` reaches every app that listens with `world.on()`, so apps filter recipients themselves. Sidebar fields
cannot hold the filter: they are blueprint props, shared by every linked copy (`src/core/systems/Blueprints.js`), and
two linked lamps could never answer to different switches.

## Non-goals

- Networking. Messages stay on the server or browser that sent them.
- Placement scope for packaged sets (G4). There is one world scope until feature 04. Names starting with `$` are
  reserved so that feature can use them.
- Delivery to apps that are still loading. An app hears a message only while its script runs.
- Loop protection. Handlers that send to each other's group recurse, as they already can with `app.emit()`.

## Proposed change

1. `entity.data.groups` holds the names a builder assigned. It is part of the entity, so it is saved, sent in the
   snapshot, and kept by unlink and undo of a delete. Duplicate copies it.
2. The server accepts `groups` in `entityModified` from builders only, and cleans it there and in `entityAdded`: at
   most 16 names of 1 to 32 characters. An invalid list is dropped and the app keeps its groups.
3. `App.modify` applies a change without a rebuild, so the script keeps running.
4. A new `Groups` system maps each name to its running apps. An app joins in `build()` just before its script runs and
   leaves in `unbuild()`, which covers rebuilds, crashes, disabling and removal. A crashed app does not rejoin.
5. Scripts get `app.groups`, `app.onGroup`, `app.offGroup`, `app.addToGroup`, `app.removeFromGroup`, `world.emitGroup`
   and `world.getGroup`.
6. `emitGroup` takes a snapshot of recipients and handlers first, calls each handler once however many groups match,
   skips handlers removed meanwhile, gives every app its own copy of the data, and logs a handler that throws.
7. The sidebar shows a Groups field for every app, with the names already used in the world as suggestions.

## Alternatives considered

- A group name in the lamp script or in a prop. Both are shared by linked copies.
- `app.onGroup(group, name, callback)`, as in PRD draft 0.1. The script would have to know the name the builder typed.

## Risks and rollback

- `entityModified` carries a new field. An older client ignores it, so no packet or version change is needed.
- Rollback: revert the commit. A saved `groups` list is then ignored.

## Test plan

`tests/groups.test.js` runs G-A to G-C and the unassigned, linked and restart parts of G-D against the real `App` and
`Groups` classes. `tests/authz.test.js` covers the server checks. The full G-D run uses the two example scripts, a real
server and two browsers.
