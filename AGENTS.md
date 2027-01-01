# Orca HarmonyOS NEXT — Workspace Rules

## Core Architectural Philosophy (Non-Negotiable)

This project MUST strictly adhere to the **"Non-Invasive Full-Feature Upstream Tracking" (零侵入跟踪上游全量功能)** architecture:

1. **No Upstream Forking & No Upstream Edits**: Never fork or modify files inside `orca-upstream/`. Always keep `orca-upstream/` as a clean checkout of official `stablyai/orca` (synced via `scripts/sync-upstream.mjs`).
2. **Never Rewrite Business UI in ArkUI**: Do NOT rewrite Orca's business screens, chat views, Markdown renderers, Diff viewers, settings pages, or RPC/transport logic in ArkTS/ArkUI. Directly compile and bundle all 42+ upstream `orca-upstream/mobile/` routes so every official new feature (Bots, Bot Group Chat, Diff, xterm Terminal, `::orca-visual`, Usage, Tasks, Automations, Execution Host Relay, etc.) is automatically inherited at zero UI-porting cost.
3. **Strict Thin-Adapter / Native-Shell Boundary**:
   - `web-adapter/`: Thin bundler, route code-splitting, HarmonyOS native-module shims, and typed JSBridge client only.
   - `harmony-app/`: HarmonyOS NEXT native shell (`ArkWeb` + virtual HTTPS origin + `@kit.*` system capability bridges + native system-level enhancements such as `ImmersiveTabBar`, `PasteButton`, `PrivacyConsentDialog`, window/safe-area/lifecycle/network management).
4. **Progressive Compatibility**: Keep `compatibleSdkVersion` at `6.0.2(22)` (HarmonyOS 6.0.2+) and gate newer HarmonyOS APIs (API 23+/24+/26+) behind runtime `deviceInfo.sdkApiVersion` / `canIUse(...)` checks.

## Versioning Policy (版本号规范)

Version source of truth lives in `harmony-version.json` (`upstreamVersion` + `harmonyRevision`), managed via `scripts/sync-version.mjs`:

- **Track Upstream Main Version**: `upstreamVersion` (`major.minor.patch`, e.g. `0.0.81`) always mirrors `orca-upstream/mobile/app.json` (`expo.version`). Never invent an unrelated major/minor/patch version.
- **Independent HarmonyOS Iteration (`harmonyRevision`)**: Starts at `1` for each upstream version; increments (`1 -> 2 -> 3 ...`, up to `99`) when releasing HarmonyOS shell/adapter updates while upstream version stays unchanged. Resets to `1` automatically whenever `upstreamVersion` advances.
- **Derived Manifest & Release Formats**:
  - `harmony-app/AppScope/app.json5` `versionName`: `<upstreamVersion>.<harmonyRevision>` (e.g. `0.0.81.1` — 4-segment pure numeric for 100% Huawei AGC / AppTest compatibility).
  - `harmony-app/AppScope/app.json5` `versionCode`: `major * 10_000_000 + minor * 100_000 + patch * 100 + harmonyRevision` (e.g. `8101` — strictly monotonic across upstream and HarmonyOS iterations).
  - `harmony-app/entry/oh-package.json5` `version`: `<upstreamVersion>-hm.<harmonyRevision>` (e.g. `0.0.81-hm.1` — valid 3-segment SemVer for `ohpm`).
  - GitHub Release tag & artifact name: `v<upstreamVersion>-hm.<harmonyRevision>` (e.g. `v0.0.81-hm.1`, `orca-harmony-v0.0.81-hm.1-unsigned.hap`).
- **Commands**:
  - After syncing upstream: `node scripts/sync-version.mjs`
  - For a new HarmonyOS-only release on the same upstream version: `node scripts/sync-version.mjs --bump`
  - Verify consistency: `node scripts/sync-version.mjs --check`
- **Bilingual Release Notes (`CHANGELOG.md`)**: Before tagging a new release (`v<upstream>-hm.<rev>`), add a matching `## v<upstream>-hm.<rev>` section in `CHANGELOG.md` with both Chinese (`### 中文更新说明`) and English (`### English What's Changed`) bullet points; `scripts/generate-release-notes.mjs` automatically embeds it into GitHub Releases (and falls back to `git log` if omitted).

## Mandatory Post-Change Workflow (Build, Sign & Install)

Every time code under `web-adapter/` or `harmony-app/` is modified, **always** run the full rebuild, verification, packaging, signing, and device installation pipeline before finishing:

```bash
node scripts/deploy-harmony.mjs
```

This single command automatically performs:
1. `web-adapter` bundle build (`build-harmony-web.mjs`), TypeScript check (`tsc --noEmit`), Vitest unit tests, and HarmonyOS project audit (`audit-harmony-project.mjs`).
2. `hvigorw assembleHap` (default `release` mode) -> copies unsigned HAP to `dist/orca-harmony-release-unsigned.hap`.
3. Automatic local signing via `hap-sign-tool.jar` -> `dist/orca-hm-release-signed.hap` when `harmony-app/signing/signing.local.json` (or `ORCA_HM_STORE_PWD` + `ORCA_HM_KEY_ALIAS`) is configured locally.
4. Automatic `hdc install -r` and app restart (`aa force-stop` + `aa start`) whenever a HarmonyOS device is connected.

- If `signing.local.json` is not configured or no device is attached over `hdc`, still complete steps 1–2 and clearly inform the user what was skipped (signing or device install).
- Never modify files inside `orca-upstream/`; keep all HarmonyOS adaptations inside `web-adapter/` and `harmony-app/`.
- Never commit secrets, certificates, `harmony-app/signing/`, `tools/`, `dist/`, `orca-upstream/`, or `harmony-app/entry/src/main/resources/rawfile/web/`.

## Upstream Sync Anti-Drift & 30s Smoke Checklist

1. **Inspect Override Drift on Every Sync**: When running `scripts/sync-upstream.mjs` (or `--check-drift <oldRef> [newRef]`), review every flagged overridden upstream file and prefer deleting obsolete shims to return to upstream native before realigning props.
2. **Enforce Shim Props Contracts**: `tsc --noEmit` must pass including `web-adapter/src/__tests__/shim-props-contract.typecheck.ts` (compile-time check across all UI component shims with zero runtime cost).
3. **30s Core Smoke on L2**: After syncing upstream or touching tab bar/navigation shims, verify cold-start 0 crash PLUS switch across **动态 (Feed) / 对话 (Threads) / 工作区 (Workspaces)** tabs, tap `+` once to confirm the transparent New Workspace drawer opens cleanly, confirm bottom bar `+` button visuals have no artifacts, and enter/exit any session and Settings once each plus one rapid push/pop to verify zero header flicker and no premature bottom tab bar reveal on return.
4. **Native `HdsTabs` `hilog` Gate**: During L2 smoke, verify `hilog` contains `ImmersiveTabBar mode=hds-immersive` to confirm the native bottom tab bar has not silently degraded to the Web fallback.
