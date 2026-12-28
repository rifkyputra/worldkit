# Configuration warnings

Goal: when a lamp does not light, the sidebar tells the builder that its label is empty or its model has no bulb, so
nobody has to open the console.

Status: proposed (PERS-112). Feature 02 of the [creator tools PRD](2026-12-26-creator-tools-prd.md), V1 to V4.
Branch `feat/config-warnings`.

## Non-goals

- Validator functions supplied by scripts. Checks are declared, so making a report never runs app code.
- Blocking. Warnings do not stop an app from running, saving or exporting.
- Access for app scripts or external tools. That needs its own permission design.

## Proposed change

1. A field in `app.configure()` can be `required`, and `app.validate({ requiredNodes })` lists model nodes.
2. `src/core/extras/appChecks.js` holds the rules as plain functions. The sidebar uses the same visibility rule, so a
   hidden field can never raise an issue.
3. A client system, `ClientChecks`, keeps one report per app: instance ID, blueprint ID, version, status and issues.
   Issues name the field or node and never include a value.
4. `App.build()` sets the report to `loading` when it starts and makes a new one when it finishes. A build that was
   replaced never reaches that point. Changing a prop or the model rebuilds every linked app, which refreshes all of
   their reports. Calling `configure()` or `validate()` later checks again. Nothing runs per frame.
5. `passed` needs a finished check with something to check. Disabled apps, apps that declare no checks and scripts
   that did not run are `unchecked`.
6. The sidebar shows the issue count beside the app name and the issues below it. Selecting a field issue focuses its
   input. When linked apps share the blueprint, it says how many a fix will change.
7. `getReport()` returns nothing unless the player is a builder.

`App.build()` now also clears the declared fields before the script runs. Before, a script that stopped calling
`configure()` kept its old fields.

Node names come from the model file and not the running app, because a script may move nodes out of the app.

## Risks and rollback

- Existing apps declare no checks, so they show nothing new unless they crash.
- An app with `requiredNodes` reads its model's node list once more per build.
- Rollback: revert the commit. Nothing is stored or sent over the network.

## Test plan

`tests/app-checks.test.js` covers the rules and runs V-B to V-D against the real `App` class. V-A and the visitor half
of V-D run in two browsers against a real server.
