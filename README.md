# Orca HarmonyOS NEXT

Community port of [`stablyai/orca`](https://github.com/stablyai/orca) Mobile for **HarmonyOS NEXT (API 12+, Stage Model, ArkTS)**.

> **中文详细文档**：请参阅 [README-HARMONY.md](./README-HARMONY.md)

## Screenshots (Real HarmonyOS NEXT Device)

<table>
  <tr>
    <td align="center"><img src="./docs/screenshots/home-light.jpg" width="220" alt="Home Feed (Light)" /><br /><sub>Home Feed (Light)</sub></td>
    <td align="center"><img src="./docs/screenshots/home-dark.jpg" width="220" alt="Home Feed (Dark)" /><br /><sub>Home Feed (Dark)</sub></td>
    <td align="center"><img src="./docs/screenshots/usage-dark.jpg" width="220" alt="Usage Telemetry (Dark)" /><br /><sub>Usage Telemetry (Dark)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/sessions-light.jpg" width="220" alt="Sessions" /><br /><sub>Sessions</sub></td>
    <td align="center"><img src="./docs/screenshots/bots-light.jpg" width="220" alt="Bots" /><br /><sub>Bots</sub></td>
    <td align="center"><img src="./docs/screenshots/settings-light.jpg" width="220" alt="Settings" /><br /><sub>Settings</sub></td>
  </tr>
</table>

## Architecture

This repository uses a **non-invasive three-layer architecture** so upstream Orca updates can be tracked cleanly without maintaining a forked source tree:

- **`orca-upstream/`** *(not committed — synced via `scripts/sync-upstream.mjs`)*: untouched upstream `stablyai/orca` source (`mobile/` + `src/shared/`).
- **`web-adapter/`**: esbuild bundler, route-level code splitting, HarmonyOS native-module shims (`expo-camera`, `expo-secure-store`, `expo-file-system`, `@orca/expo-two-way-audio`, etc.), typed JSBridge client, unit tests, and project auditor.
- **`harmony-app/`**: HarmonyOS NEXT ArkTS shell (`ArkWeb` + virtual HTTPS origin `https://orca.harmony.local/` + `@kit.*` native capability bridges + native Immersive Light Sense tab bar).

## Quick Start

### 1. Sync upstream Orca source

```bash
node scripts/sync-upstream.mjs
pnpm -C orca-upstream/mobile install --frozen-lockfile
```

### 2. Build & verify the HarmonyOS Web bundle

```bash
pnpm -C web-adapter run verify
```

This runs:
- `build`: bundles all 42 routes (41 code-split) into `harmony-app/entry/src/main/resources/rawfile/web/`
- `typecheck`: strict TypeScript check (`tsc --noEmit`)
- `test`: E2EE wire-compatibility, JSBridge, and native shim unit tests (Vitest)
- `audit`: HarmonyOS JSON5, ArkTS syntax, security guard, and 1:1 JSBridge contract audit

### 3. Build & install `.hap`

- **DevEco Studio**: Open `harmony-app/`, configure automatic signing under **File → Project Structure → Signing Configs**, and click **Run** or **Build Hap(s)**.
- **CLI (Windows, unsigned debug/release HAP)**: Run `.\build-unsigned-hap.ps1` with HarmonyOS Command Line Tools installed.

## Security & Signing Notes

- Never commit `harmony-app/signing/`, `*.p12`, `*.cer`, `*.csr`, `*.p7b`, or `agconnect-services.json` (all excluded in `.gitignore`).
- Update `bundleName` in `harmony-app/AppScope/app.json5` if your personal Huawei developer signing profile reports a bundle ID conflict.

## License

MIT License — see [LICENSE](./LICENSE). Upstream Orca is Copyright (c) 2026 Lovecast Inc. (MIT).
