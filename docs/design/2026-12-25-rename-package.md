# Rename the package to worldkit

Goal: worldkit presents itself as worldkit, with its own version line, while it keeps clear credit to Hyperfy and
every existing world keeps working unchanged.

Status: proposed (PERS-104, parent PERS-103). Branch `chore/rename-package` from `main` @ 4e104e4.

## Problem

The package metadata and most user-facing docs still describe upstream Hyperfy. `npm` reports the package as
`hyperfy@0.16.0`, the README tells people to clone the upstream repo, and bug reports are sent to the upstream issue
tracker. A reader cannot tell which project they are using or where to report problems.

## Non-goals

Renaming the `.hyp` file format, changing anything stored or sent on the wire (database, `localStorage` keys,
network protocol), editing the licence or provenance files, and changing dependencies.

## Current behaviour

- `package.json:2-19`: `"name": "hyperfy"`, `"version": "0.16.0"`, no `description` or `repository`,
  `homepage` and `bugs` point at `github.com/hyperfy-xyz/hyperfy`, and `keywords` include `hyperfy` and
  `metaverse`.
- `package-lock.json:2-3` and `:8-9` repeat the name and version.
- `README.md:1-6` already opens with a worldkit header and the fork credit, then `README.md:10-136` repeats the
  original Hyperfy README, including `git clone https://github.com/hyperfy-xyz/hyperfy.git` (line 47) and links to
  the upstream hosted platform.
- `CONTRIBUTING.md`, `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE.md`, `DOCKER.md` (image `hyperfydemo`, domain
  `demo.hyperfy.host`) and `docs/scripting/README.md` (lines 5, 15, 35) name Hyperfy as the project.
- No code reads the package name or version. A search of `src/`, `scripts/`, `agent.mjs`, the `Dockerfile` and
  `.github/workflows/` finds no import of `package.json`, no `npm_package_*` variable and no printed app version.
  The `version` hits in `src/` are blueprint versions and the PhysX version. The Docker workflow tags the image from
  `github.repository`, not the package name.
- `tests/e2e/smoke.mjs:25` mentions `hyperfy` only inside a comment with an example local Node path. It asserts
  nothing about the name.

The brief's counts are case-sensitive. A case-insensitive search also finds Hyperfy in `CODE_OF_CONDUCT.md`,
`docs/README.md`, `docs/scripting/Networking.md`, `docs/supported-files/hyp-format.md`, a header comment in
`src/client/public/index.css` and an example bucket name in `src/server/AssetsS3.js`. Those files are outside this
change and are listed as follow-ups.

## Proposed change

1. `package.json`: name `worldkit`, version `0.17.0`, a one-line description, `homepage`, `bugs` and `repository`
   pointing at `github.com/rifkyputra/worldkit`, keywords without `hyperfy` and `metaverse`. `0.17.0` is the next
   minor after the fork point, so versions keep rising. `package-lock.json` is regenerated with
   `npm install --package-lock-only`, which only changes its top-level name and version.
2. README: one worldkit README. The title and intro say worldkit, and one line near the top credits it as a hard
   fork of Hyperfy v2 with links to upstream and `FORK_NOTES.md`. Quick start clones this repo. Links to the
   upstream hosted platform and community are removed because they describe a different product.
3. CONTRIBUTING, the PR and issue templates, `DOCKER.md` (image and container `worldkit`, example domain
   `world.example.com`) and `docs/scripting/README.md` say worldkit.
4. CHANGELOG: a `0.17.0` entry at the top with one line per change since 0.16.0. Older entries stay as they are.

## What stays and why

`NOTICE`, `FORK_NOTES.md` and `LICENSE` are the legal and provenance record of the fork and must keep naming
Hyperfy. `docs/design/2026-12-15-hardened-hyperfy-fork.md` and past CHANGELOG entries are history. The `.hyp`
format, `docs/extras/blender-addon.py` and `src/world/collections/default/Video.hyp` are file formats and assets
that existing worlds and tools depend on. Nothing persisted or on the wire changes, so existing worlds load as before.

## Alternatives considered

- Keep version `0.16.0`. It would make worldkit `0.16.0` look identical to upstream `0.16.0`, which it is not.
- Restart at `1.0.0` or `0.1.0`. `1.0.0` claims a stability the project does not promise yet, and `0.1.0` would
  sort below the fork point.
- Keep the original Hyperfy README below the worldkit header. It keeps sending readers to upstream clone URLs and
  hosted services, which is the problem this change fixes.

## Affected parts

`package.json` (metadata fields only), the top-level fields of `package-lock.json`, `README.md`, `CHANGELOG.md`,
`CONTRIBUTING.md`, `DOCKER.md`, `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE.md`, `docs/scripting/README.md`.

## Risks and rollback

None at runtime: no code reads the changed fields. Anyone who built a Docker image named `hyperfydemo` from the old
instructions keeps their image; only the example name changes. Rollback: revert the commits.

## Acceptance criteria

- `npm pkg get name version` prints `worldkit` and `0.17.0`.
- The lock file diff touches only its top-level name and version, with no dependency version changes.
- The README, CONTRIBUTING, templates, `DOCKER.md` and `docs/scripting/README.md` introduce the project as worldkit,
  and the README credits Hyperfy v2 once near the top.
- `npm test`, `npm run build` pass, `npm run lint` adds no new errors, and the built server serves the page.

## Test plan

Run `npm test`, `npm run build` and `npm run lint`. Diff `package-lock.json` against `main`. Start the built server
with a fresh `.env` and `curl` the page and a built client file. `grep -i hyperfy` the changed files to check that
the only remaining mentions are the fork credit and links to upstream. There is no new logic, so no unit test is
added.

## Implementation steps

1. Commit this design doc.
2. Update `package.json` and regenerate `package-lock.json`.
3. Update the README and the other user-facing docs.
4. Add the `0.17.0` CHANGELOG entry.
