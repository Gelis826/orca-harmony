# Orca HarmonyOS NEXT — Workspace Rules

## Core Architectural Philosophy (Non-Negotiable)

This project MUST strictly adhere to the **"Non-Invasive Full-Feature Upstream Tracking" (零侵入跟踪上游全量功能)** architecture:

1. **No Upstream Forking & No Upstream Edits**: Never fork or modify files inside `orca-upstream/`. Always keep `orca-upstream/` as a clean checkout of official `stablyai/orca` (synced via `scripts/sync-upstream.mjs`).
2. **Never Rewrite Business UI in ArkUI**: Do NOT rewrite Orca's business screens, chat views, Markdown renderers, Diff viewers, settings pages, or RPC/transport logic in ArkTS/ArkUI. Directly compile and bundle all 42+ upstream `orca-upstream/mobile/` routes so every official new feature (Bots, Bot Group Chat, Diff, xterm Terminal, `::orca-visual`, Usage, Tasks, Automations, Execution Host Relay, etc.) is automatically inherited at zero UI-porting cost.
3. **Strict Thin-Adapter / Native-Shell Boundary**:
   - `web-adapter/`: Thin bundler, route code-splitting, HarmonyOS native-module shims, and typed JSBridge client only.
   - `harmony-app/`: HarmonyOS NEXT native shell (`ArkWeb` + virtual HTTPS origin + `@kit.*` system capability bridges + native system-level enhancements such as `ImmersiveTabBar`, `PasteButton`, `PrivacyConsentDialog`, window/safe-area/lifecycle/network management).
4. **Progressive Compatibility**: Keep `compatibleSdkVersion` at `6.0.2(22)` (HarmonyOS 6.0.2+) and gate newer HarmonyOS APIs (API 23+/24+/26+) behind runtime `deviceInfo.sdkApiVersion` / `canIUse(...)` checks.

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
