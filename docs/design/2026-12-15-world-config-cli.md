# `world:config` CLI for spawn and settings

Status: proposed (PERS-41, PR 3 of 5). Branch `feat/world-config-cli`, stacked on PR 1, because it reuses
`validateSetting`.

## Problem

Spawn and world settings can only be set by an admin in the browser (`/spawn set`, the Sidebar). A deploy that
wants a known spawn, title, player limit or default avatar has to write SQL itself. The chill6 Lounge ships its
own `world-config.mjs` that writes sqlite while the server is stopped.

## Change

`scripts/world-config.mjs`, run with `npm run world:config -- <command>`:

- `get [spawn|settings]`: print JSON.
- `set spawn '<json>'` (or `@file.json`): `{position: [x, y, z], quaternion: [x, y, z, w]}`, finite numbers.
- `set settings '<json>'` (or `@file.json`): shallow merge; each key goes through `validateSetting`, and any
  invalid key aborts the whole write.

It loads `.env` like the server, opens the database through `src/server/db.js` `getDB` (sqlite or Postgres,
migrations applied) and resolves `WORLD` as in PR 1. The server keeps settings in memory and saves them back, so
the CLI refuses to write when `http://127.0.0.1:$PORT/` answers, unless `--force` is given. Reads always work.

Document it in the README / `docs/` deploy section.

## Risks

Writing while the server runs would be overwritten: the probe guards against it. Rollback: remove the script.

## Tests

`tests/world-config.test.js` against a temp sqlite world: get, set spawn, set settings merge, invalid input
rejected with nothing written, and the probe refusing when a server listens. `npm test`, lint.

Review (2026-12-15): `@file` is resolved against `INIT_CWD` (the folder `npm run` was typed in), since npm runs
scripts from the package root. The script header states what the server probe cannot see (a server bound to
another address, or on another machine sharing a Postgres `DB_URI`).
