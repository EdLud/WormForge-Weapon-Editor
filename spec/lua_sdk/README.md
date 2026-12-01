# `spec/lua_sdk/` Maintainer Sync Guide

`spec/lua_sdk/` is the canonical staging area in WormBench-Sol for the Lua SDKs and shared assets maintained alongside the weapon editor. Use the mapping below when syncing changes upstream into `wf-lib` and `WormBench-engine`.

## Sync mapping

| Local folder | Upstream target | Sync mode | Notes |
|---|---|---|---|
| `spec/lua_sdk/wfws_sdk/` | `wf-lib/wfws_sdk/` (`wfws.sdk`) | Sync 1:1 | Complete standalone library bundle (`mod.toml`, `lib/*.lua`, `sprites/*.png`). Read by the editor via Vite `?raw` / `import.meta.glob`; exports don't ship it (players get it from Check Online). |
| `spec/lua_sdk/wf_sdk/` | `WormBench-engine/mods/sdk/` (`wf.sdk`) | Overlay `effects/` + `sprites/px_effects/` | Partial overlay of our maintained slice inside `wf.sdk` 0.4.0+. Never install `wf_sdk/` as its own bundle (`wf.sdk` owns `mod.toml`, `asset_namespace = "wf-lib/px"`, and `replaces = ["effects.sdk"]`). |
| `spec/lua_sdk/.reference/` | Do not sync | Local only | Historical references and API docs (`verbs.md`, `px_sprite_builder.lua`, `px_fire_seq/`). |

## Overlay details (`wf_sdk/` -> `WormBench-engine/mods/sdk/`)

`wf_sdk/` mirrors the exact subfolder paths inside `WormBench-engine/mods/sdk/`:
- `wf_sdk/effects/px_effects.lua` -> `mods/sdk/effects/px_effects.lua`
- `wf_sdk/effects/trail.lua` -> `mods/sdk/effects/trail.lua`
- `wf_sdk/effects/custom_explosion.lua` -> `mods/sdk/effects/custom_explosion.lua`
- `wf_sdk/sprites/px_effects/*` -> `mods/sdk/sprites/px_effects/*`

## Pre-sync checks

Compare our `wf_sdk/` overlay against the local engine checkout:

```powershell
$EngineSdk = 'C:\Users\lucia\Documents\GitHub\WormForgeNew\mods\sdk'
foreach ($f in @('px_effects.lua', 'trail.lua', 'custom_explosion.lua')) {
  Write-Host "=== $f ==="
  git diff --no-index -- "$EngineSdk\effects\$f" "spec/lua_sdk/wf_sdk/effects/$f"
}
```

Validate the standalone `wfws.sdk` bundle and run the Lua + TypeScript checks:

```powershell
& 'C:\Users\lucia\Documents\GitHub\Worm-Forge-Lua-Editor\compiler-cli\target\release\wbcheck.exe' --format pretty 'spec/lua_sdk/wfws_sdk'
python tools/lua/harness_airstrike.py
python tools/lua/harness_firing.py
python tools/lua/harness_hold_states.py
python tools/lua/harness_effects.py
bun run tools/check_pack_fixture.ts
```
