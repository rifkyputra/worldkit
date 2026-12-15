# World setting `toneMapping`

Status: approved 2026-12-15 (PERS-41, PR 4 of 5). Branch `feat/tone-mapping-setting`, **stacked on PR 1**
(`fix/teleport-world-path-settings`). The plan was to branch from `main`, but PR 1's allowlist would then reject
`toneMapping` with no git conflict to warn anyone, so the key is added to `settingsSchema.js` here.

## Problem

Post-processing always applies ACES filmic (`ClientGraphics`, `ToneMappingEffect` mode `ACES_FILMIC`). Unlit and
toon content looks washed out. The chill6 Lounge pre-distorts every colour with inverse ACES plus a ×2 headroom
to compensate.

## Change

- New settings key `toneMapping`: `null` / `'aces'` (default, unchanged look) | `'agx'` | `'neutral'` | `'none'`.
  Serialised, deserialised and broadcast like `ao`.
- `ClientGraphics`: map the value to `ToneMappingMode.ACES_FILMIC | AGX | NEUTRAL`. For `'none'` leave the
  tone-mapping effect out of the `EffectPass` (the renderer already uses `NoToneMapping`). Update on settings
  change.
- Sidebar: an admin `FieldSwitch` "Tone mapping" next to Ambient Occlusion.
- Add the key to `validateSetting` (PR 1's allowlist).

## Risks

None for existing worlds, because `null` means ACES. `'none'` with bloom can clip highlights; that is the
admin's choice. Rollback: revert; a stored value is ignored by older builds.

## Tests

`tests/settings.test.js` covers the new key's values (Settings.js itself cannot load in Node tests because of
extensionless imports). Browser: switch modes as admin and compare screenshots of the same
view. `npm test`, lint, build.
