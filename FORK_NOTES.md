# Fork provenance

`worldkit` is a **hard fork** of [Hyperfy v2](https://github.com/hyperfy-xyz/hyperfy).

- Forked from upstream commit `5d20037435a1d86cda088382bb12737e9f18d5f6` (tag v0.16.0, main).
- History was detached: this repository starts at a fresh root commit. Upstream history is not carried.
- A read-only `upstream` git remote is kept for reference and manual cherry-picks.
- Licence unchanged: **GPL-3.0-only** (see LICENSE). This fork must remain GPL-3.0.

## Why a hard fork

Upstream is effectively dormant (one maintainer, last commit 2026-04-22) and its hosted platform is
winding down. We needed freedom to restructure for security, low memory use and performance. See
`docs/design/2026-12-15-hardened-hyperfy-fork.md`.

## Relationship to upstream

We do not track upstream automatically. When an upstream fix is worth taking, cherry-pick it from the
`upstream` remote and note it here.
