# Hardened, low-footprint self-hosted 3D world server — a hard fork of Hyperfy v2

- **Task:** PERS-38
- **Date:** 2026-12-15 (WIB)
- **Decision owner:** Rifky (sole approver)
- **Working repo name:** `worldkit` (proposed, easily changed before creation)
- **Upstream:** hyperfy-xyz/hyperfy v0.16.0, GPL-3.0-only (fork must stay GPL-3.0)

## Problem

Rifky wants a reusable, self-hostable, general-purpose 3D multiplayer **world server** as a base.
Hyperfy v2 is the closest open-source fit (browser Three.js client, in-world building, VRM avatars,
WebSocket multiplayer, self-hostable), but: upstream is dormant (one maintainer, last commit
2026-04-22, hosted platform winding down), ships as alpha, and a code read of v0.16.0 found serious
authorization holes and a permanently-running physics loop that wastes CPU on idle worlds.

## Goal

A hardened, generic fork that is safe to expose publicly and cheap to run on small hardware.

- **Non-goals:** no lounge/journal/chill6 coupling (stays abstract); not a full rewrite; not a Rust
  rewrite (decided prior); not a new networking model; voice (LiveKit) is optional and off by default.

## Decisions already made (Rifky, 2026-12-15 WIB)

1. **Hard fork** — detach from upstream, own history. Upstream is dormant, so future upstream fixes
   are cherry-picked manually when worth it. We keep a read-only `upstream` git remote for reference.
2. **Stay Node.** 3. **Stay abstract/generic.** 4. **Low memory + performance-optimized.**
5. **First PR = security hardening + first optimization pass together.**

## Current behaviour (measured / read, v0.16.0)

- Idle RSS ~180 MB; idle CPU ~1-3% because `Server.tick` drives PhysX at 50 Hz even with no players
  and no dynamic bodies.
- 50 moving synthetic clients handled at ~20% of one core (Mac M-series); 0 kicks. Outbound traffic
  grows ~quadratically with player count (full broadcast, no area-of-interest).
- Client critical payload ~2.75 MB gzip (main JS 1.26 MB + PhysX wasm 1.5 MB).
- Auth is anonymous-only: a JWT in localStorage; admin via `/admin <ADMIN_CODE>` in chat; ranks
  VISITOR(0)/BUILDER(1)/ADMIN(2). Storage: SQLite in the world folder (or Postgres via `DB_URI`);
  assets local or S3/R2.

## Security findings to fix (from reading v0.16.0)

| # | Sev | Where | Problem | Fix |
|---|-----|-------|---------|-----|
| 1 | HIGH | `ServerNetwork.js:466` `onEntityModified` + `PlayerRemote.js:232` | No permission check; `modify` accepts `rank`. A visitor sends `entityModified {id:self, rank:2}` → admin. Bypasses `ADMIN_CODE`. | Server-side field whitelist per entity kind. For a player's own entity: only p,q,m,a,g,e,name,avatar,sessionAvatar. Never accept `rank` over this path. App/blueprint fields require BUILDER. |
| 2 | HIGH | `server/index.js:162` `/api/upload` | No auth; size limit client-only; any extension; served same-origin. | Require BUILDER JWT; server-side size cap; extension allowlist (glb,vrm,png,jpg,webp,mp3,ogg,hyp,hdr); serve assets from a separate origin/bucket when configured. |
| 3 | MED | `Scripts.js:24` | App scripts run in-process, no CPU budget; `while(true)` freezes the world. | Scripting restricted to trusted ranks by default; optional per-call time budget; document the SES boundary. |
| 4 | MED | `ServerNetwork.js:235` | No connect/message rate limit; each tokenless connect inserts a `users` row. | Per-IP connection + message-rate limits; cap anonymous row creation; rely on ingress rate limiting too. |
| 5 | LOW | `server/index.js:200` `/status` | Leaks all players' id/name/position. | Gate behind admin/localhost or disable by default. |
| 6 | LOW | `ServerNetwork.js:308`, `545`, `549` | `chatAdded.fromId` client-supplied; `playerTeleport`/`playerPush` not permission-checked. | Set `fromId` from the socket server-side; teleport/push require BUILDER or same-self. |
| 7 | LOW | `.env.example`, `server/index.js` | `JWT_SECRET=hyper` default; empty `ADMIN_CODE` = everyone admin; listen `0.0.0.0` hardcoded; JWT never expires; token in WS query string. | Require a random `JWT_SECRET` (refuse known weak default); `ADMIN_CODE` required unless `OPEN_WORLD=true` is set explicitly; configurable `HOST` (default `127.0.0.1`); add JWT expiry + refresh. |

## Optimization pass (bundled into PR1 per decision 5)

- **Make PhysX optional** (`PHYSICS=off`): skip the per-step `scene.simulate`/`fetchResults` when a
  world needs no server-side dynamics. PhysX is still loaded and the scene is still built, so
  raycasts and the actor/handle machinery stay intact and nothing downstream crashes — only the
  continuous stepping is skipped.
  - **Measured (2026-12-15, Mac, empty world, 30 s):** idle CPU-time 0.42 s with physics on vs
    **0.23 s with physics off — a ~45 % reduction**. NOT ~0: the remaining cost is the fixed 30 Hz
    tick loop itself. RSS is unchanged (~175 MB at boot, ~90 MB after GC) because the wasm is still
    loaded. **Follow-ups (not PR1):** idle the tick loop when no players are connected (approach ~0
    idle CPU); optionally skip the PhysX load for a true relay-only server (to cut RSS).
  physics off vs the 180 MB / 1-3% baseline.
- **Make AI and LiveKit optional and off by default**: don't load `@anthropic-ai/sdk`, `openai`,
  `livekit-*` unless enabled → smaller resident set and faster start.
- **Configurable tick/network rates** (`TICK_HZ`, `NETWORK_HZ`, currently 50/8 hardcoded in
  `World.js`) so an operator can trade smoothness for CPU.
- Leave area-of-interest / interest management as a documented follow-up (affects the broadcast
  quadratic); not in PR1 to keep it reviewable.

## Affected parts

- Server: `src/server/index.js`, `src/core/systems/ServerNetwork.js`, `src/core/systems/Scripts.js`,
  `src/core/systems/Server.js`, `src/core/World.js`, `src/core/createServerWorld.js`, `.env.example`.
- Entities: `src/core/entities/PlayerRemote.js`, `PlayerLocal.js` (field whitelist).
- Build/config: new env flags; `MIGRATIONS.md`; `README` self-hosting + security section.
- Client: only where a new env flag or protocol-field change requires it (e.g. physics-off path).
- Data/protocol: no schema break intended; the 22-packet msgpack protocol is unchanged.

## Alternatives considered

- Tracking fork (thin diff): rejected by Rifky — upstream dormant, want freedom to optimize.
- Thin Rust server + Hyperfy client: rejected prior — loses server-side scripting/physics; bigger lift.
- Build on PERS-31's Durable Object approach: different stack (Cloudflare), not self-hostable on sumo
  the same way; not a general 3D world engine.

## Risks and rollback

- **GPL-3.0:** distributing the modified client bundle triggers source availability — acceptable for
  a personal open project; the repo stays public/source-available.
- **Divergence from upstream:** hard fork means we own all maintenance. Mitigated by keeping an
  `upstream` remote and a `FORK_NOTES.md` mapping our patches.
- **Field-whitelist regressions:** a too-strict whitelist could break legit client updates. Mitigated
  by tests that replay a normal client session and assert it still works.
- **Rollback:** each change is a reviewable commit on a feature branch; revert the branch. No data
  migration that isn't reversible is planned in PR1.

## Acceptance criteria

Mirror PERS-38: new repo builds+runs, no chill6 coupling, env-configurable; findings #1 and #2 closed
with regression tests; dangerous defaults fixed; rate limiting + per-packet authz; PhysX/AI/LiveKit
toggleable with physics-off idle CPU measurably reduced (~45%, measured) and the number documented; design doc committed before code;
local proof recorded in PERS-38.

## Test plan

- Unit/integration: a test that a VISITOR cannot set its own `rank` (replays packet #7); a test that
  `/api/upload` without a BUILDER token is rejected and with one and a bad extension is rejected; a
  test that a weak `JWT_SECRET` refuses to boot; a test that `OPEN_WORLD` is required for open admin.
- Regression: replay a normal client session (connect → move → chat → build as builder) and assert no
  breakage.
- Perf: boot with `PHYSICS=off`, sample idle RSS + CPU for 60 s; compare to the 180 MB / 1-3% baseline;
  re-run the 5/20/50-bot load test and record.
- Build/typecheck/lint per repo scripts.

## Implementation steps

1. Bootstrap the hard fork: clone upstream, squash-detach history (new root commit), add `upstream`
   remote read-only, set GPL-3.0 LICENSE + NOTICE crediting Hyperfy, write `FORK_NOTES.md` + README.
2. Add env plumbing + a central config module (`PHYSICS`, `AI`, `VOICE`, `HOST`, `TICK_HZ`,
   `NETWORK_HZ`, `OPEN_WORLD`), fail-fast on weak `JWT_SECRET`.
3. Authz layer: a per-packet permission table in `ServerNetwork`; entity-field whitelist in the
   player entities; fix `fromId`, teleport/push, `/status`.
4. Upload hardening: auth + server-side size + extension allowlist.
5. Rate limiting (connect + message) + anonymous-row cap.
6. Make PhysX/AI/LiveKit lazy + optional; wire the physics-off tick path.
7. Tests (above) + measure; write the security + self-hosting README section.
8. Local full run; record proof in PERS-38; open PR to the fork's default branch.
