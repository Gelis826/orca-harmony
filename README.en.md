# Orca HarmonyOS NEXT (Orcea)

[简体中文](./README.md) | **English**

Unofficial community port of [`stablyai/orca`](https://github.com/stablyai/orca) Mobile for **HarmonyOS 6 (API 22+, `6.0.2(22)`, Stage Model, ArkTS)** — supporting **phone, tablet, and 2-in-1** devices, built with a **non-invasive adapter architecture** that tracks upstream Orca without forking its source tree.

> **Unofficial Notice**: This is an independent community project based on MIT-licensed [`stablyai/orca`](https://github.com/stablyai/orca) and is not affiliated with or endorsed by Lovecast Inc. / Stably AI.
>
> **Install via Huawei AppGallery (Invite Test)**: [Join Invite Test & Download](https://appgallery.huawei.com/link/invite-test-wap?taskId=8984582710f62365eddb75be9ff82f2f&invitationCode=8ZFImAiYaRh) — click the link to join the HarmonyOS AppGallery invite test directly and install (no manual account registration required; current invite-test build: `0.0.82.1` / `8201`, tracking upstream `v0.0.82`).
>
> **Docs**: [Changelog (CHANGELOG.md)](./CHANGELOG.md) · [Privacy Policy (PRIVACY_POLICY.md)](./docs/PRIVACY_POLICY.md) · [License (LICENSE)](./LICENSE)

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
- **`harmony-app/`**: HarmonyOS NEXT ArkTS shell (`ArkWeb` + virtual HTTPS origin `https://orca.harmony.local/` + `@kit.*` native capability bridges + native Immersive Light Sense tab bar, supporting `phone`, `tablet`, and `2in1`).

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
- `build`: bundles all 45 routes (44 code-split) into `harmony-app/entry/src/main/resources/rawfile/web/`
- `typecheck`: strict TypeScript check (`tsc --noEmit`)
- `test`: E2EE wire-compatibility, JSBridge, cellular relay, gesture, stability, and native shim unit tests (Vitest)
- `audit`: HarmonyOS JSON5, ArkTS syntax, security guard, and 1:1 JSBridge contract audit

### 3. Build, Release & Install `.hap`

- **Option A — Huawei AppGallery Invite Test (Recommended, Zero Setup)**:
  Click the [Huawei AppGallery Invite Test link](https://appgallery.huawei.com/link/invite-test-wap?taskId=8984582710f62365eddb75be9ff82f2f&invitationCode=8ZFImAiYaRh) to join directly (no manual account registration required) and download/install straight from AppGallery (current build: `0.0.82.1` / `8201`).
- **Option B — Prebuilt Unsigned `.hap` (GitHub Releases, no DevEco Studio required)**:
  1. Download `orca-harmony-v*-unsigned.hap` from **GitHub Releases**.
  2. Enable **Developer Options** + **USB / Wireless Debugging** on your HarmonyOS NEXT device.
  3. Re-sign & install with your personal Huawei developer account using community re-sign tools (such as `HapSign` or `auto-installer`).
- **Option C — Build in DevEco Studio**: Open `harmony-app/`, configure automatic signing under **File → Project Structure → Signing Configs**, and click **Run** or **Build Hap(s)**.
- **Option D — CLI One-Command Build / Sign / Install**:
  - `node scripts/deploy-harmony.mjs` — full verify + release HAP + local sign + wireless/USB `hdc install -r`
  - `node scripts/package-release.mjs` — generate versioned unsigned `.hap`, `SHA256SUMS.txt`, and `RELEASE_NOTES.md` for GitHub Releases / Huawei AppTest submission

## Privacy & Zero Restricted Permissions

- `harmony-app/entry/src/main/module.json5` only declares 4 minimal standard permissions (`INTERNET`, `GET_NETWORK_INFO`, `VIBRATE`, `MICROPHONE`) — **zero restricted ACL permissions** and no unused background permissions.
- Clipboard reads automatically fall back to HarmonyOS's official **`PasteButton` security component** (one-time system-authorized temporary read, no `ohos.permission.READ_PASTEBOARD` ACL required).
- Saving images to gallery uses `showAssetsCreationDialog` (no restricted `WRITE_IMAGEVIDEO` ACL required).
- Never commit `harmony-app/signing/`, `*.p12`, `*.cer`, `*.csr`, `*.p7b`, or `agconnect-services.json` (all excluded in `.gitignore`).
- Update `bundleName` in `harmony-app/AppScope/app.json5` (default `dev.orca.hm`) if your personal Huawei developer signing profile or AppGallery Connect AppTest project requires a unique package name.
- See [docs/PRIVACY_POLICY.md](./docs/PRIVACY_POLICY.md) for the full bilingual privacy policy.

## Support & Donate

If **Orca HarmonyOS NEXT (Orcea)** is helpful to you, you can support ongoing maintenance and upstream-tracking releases via WeChat Pay. Thank you for your support!

<p align="left">
  <img src="./docs/images/wechat-donate.png" width="240" alt="WeChat Pay Donation QR Code" />
</p>

## License

MIT License — see [LICENSE](./LICENSE). Upstream Orca is Copyright (c) 2026 Lovecast Inc. (MIT).
