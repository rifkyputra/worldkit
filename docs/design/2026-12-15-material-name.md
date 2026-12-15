# Material proxy: `name`

Status: proposed (PERS-41, PR 2 of 5). Branch `feat/material-name` from `main`.

## Problem

App scripts can't tell materials apart. The proxy in `Stage.createMaterial` (`src/core/systems/Stage.js:160`)
exposes `id`, `color`, `emissiveIntensity`, `fog` and texture offsets, but not the glTF material name. The chill6
Lounge had to tag its Glow material with base colour 0.5 to recognise it.

## Change

Add a read-only `get name() { return raw.name }`. GLTFLoader already sets it from the glTF material. Document it
in `docs/scripting/nodes/types/mesh/Material.md`.

## Risks

None known; read-only, additive. Rollback: revert.

## Tests

Browser: a test app logs `node.material.name` for a GLB with named materials. `npm test`, lint, build.
