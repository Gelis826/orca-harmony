<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/logo-light.png" />
    <img src="./docs/assets/logo-light.png" width="120" height="120" alt="Orcea Logo" />
  </picture>

  <h1>Orcea</h1>

  <p><strong>HarmonyOS NEXT Community Port of stablyai/orca Mobile</strong><br />Non-Invasive Upstream Tracking · End-to-End Encrypted · Phone / Tablet / 2-in-1</p>

  <p>
    <img src="https://img.shields.io/badge/Version-v0.0.87--hm.1_(0.0.87.1)-0A59F7?style=flat-square" alt="Version v0.0.87-hm.1" />
    <img src="https://img.shields.io/badge/HarmonyOS_NEXT-API_22%2B_%2F_26-16A34A?style=flat-square" alt="HarmonyOS NEXT API 22+ / 26" />
    <img src="https://img.shields.io/badge/Devices-Phone_%7C_Tablet_%7C_2in1-6366F1?style=flat-square" alt="Phone Tablet 2in1" />
    <img src="https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square" alt="MIT License" />
  </p>

  <p>
    <a href="./README.md">简体中文</a> | <strong>English</strong>
  </p>

  <p>
    <a href="#screenshots-harmonyos-next">Screenshots</a> ·
    <a href="#highlights">Highlights</a> ·
    <a href="#capability-matrix">Capabilities</a> ·
    <a href="#install-and-build">Install</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#local-development-and-versioning">Development</a> ·
    <a href="#support--donate">Support & Donate</a>
  </p>
</div>

---

**Orcea** (`dev.orca.hm`) is an unofficial community port of [`stablyai/orca`](https://github.com/stablyai/orca) Mobile for **HarmonyOS NEXT (HarmonyOS 6, API 22+ / `6.0.2(22)`, Stage Model, ArkTS)**. Built with a **non-invasive upstream-tracking architecture**, it compiles and bundles all official mobile routes without forking or modifying upstream source files, with adaptive layouts for **phone, tablet, and 2-in-1** devices.

> **Unofficial Notice**: This is an independent community project based on MIT-licensed [`stablyai/orca`](https://github.com/stablyai/orca) and is not affiliated with or endorsed by Lovecast Inc. / Stably AI.
>
> **Install via Huawei AppGallery (Invite Test)**: [Join Invite Test & Download](https://appgallery.huawei.com/link/invite-test-wap?taskId=0808a1cc460501c72fa02341bad58517&invitationCode=8ZFImAiYaRh) — open the link to join the AppGallery invite test directly without manual account registration (prebuilt unsigned `.hap` packages are also published on [GitHub Releases](https://github.com/Gelis826/orca-harmony/releases)).
>
> **Docs**: [Changelog (CHANGELOG.md)](./CHANGELOG.md) · [Privacy Policy (docs/PRIVACY_POLICY.md)](./docs/PRIVACY_POLICY.md) · [License (LICENSE)](./LICENSE)

---

## Screenshots (HarmonyOS NEXT)

Featuring original light silver / dark brushed-titanium layered app icons, a 4-layer adaptive cold-start anti-flash pipeline, and a native floating tab bar (`ImmersiveTabBar`):

<table>
  <tr>
    <td align="center"><img src="./docs/screenshots/home-light.jpg" width="220" alt="Home Feed (Light)" /><br /><sub>Home Feed (Light)</sub></td>
    <td align="center"><img src="./docs/screenshots/home-dark.jpg" width="220" alt="Home Feed (Dark)" /><br /><sub>Home Feed (Dark)</sub></td>
    <td align="center"><img src="./docs/screenshots/usage-dark.jpg" width="220" alt="Usage Telemetry (Dark)" /><br /><sub>Usage Telemetry (Dark)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/sessions-light.jpg" width="220" alt="Sessions & Workspaces" /><br /><sub>Sessions & Workspaces</sub></td>
    <td align="center"><img src="./docs/screenshots/bots-light.jpg" width="220" alt="Bots & Group Chat" /><br /><sub>Bots & Group Chat</sub></td>
    <td align="center"><img src="./docs/screenshots/settings-light.jpg" width="220" alt="Settings (v0.0.85.1)" /><br /><sub>Settings (v0.0.85.1)</sub></td>
  </tr>
</table>

---

## Highlights

- **Non-Invasive Full Upstream Tracking (`v0.0.87`)**: Bundles all **46 official mobile routes** (**45 code-split chunks** with idle warmup) with zero edits to `orca-upstream/` and React Compiler (`oxc-transform-react`) enabled — inheriting Home, unified Bot folders, Bot Group Chat, cross-host `@ Bot` mentions, Diff viewer, xterm terminal, `::orca-visual`, Usage, Tasks, Automations, and video gallery saves (`FileSharer.saveVideo`).
- **Dual-Theme Icons & 4-Layer Cold-Start Anti-Flash**: Ships original light silver and dark brushed-titanium layered icons and aligns all 4 cold-start layers (`color.json` StartWindow, `EntryAbility` / `SystemBridge` window background, `Index.ets` / ArkWeb container, and boot HTML) to adaptive light (`#FFFFFF`) and dark (`#0A0A0A`) themes.
- **Native HarmonyOS Networking & E2EE**: Wire-compatible Curve25519 / XSalsa20-Poly1305 / HKDF-SHA256 v2 / AES-256-GCM encryption across LAN direct (`ws://`, `arraybuffer` frames) and remote Relay (`wss://` via native `@kit.NetworkKit` `WebSocketBridge` with upgrade headers + pooled `rcp.Session` hedged `/v1/resolve`).
- **Native Media, File & Voice Bridges (Zero Restricted ACLs)**: Chunked sandbox streaming (`streamOpen`/`streamWrite`/`streamCommit`/`streamAbort`) for image & video preview, sharing (`@kit.ShareKit` / `@kit.PreviewKit`), and saving images or `.mp4`/`.m4v`/`.mov`/`.webm` videos to Gallery via `showAssetsCreationDialog`; 16kHz PCM16LE voice dictation via `@kit.AudioKit`; `PasteButton` clipboard reads and `@kit.ScanKit` QR pairing.
- **Multi-Device Native Shell**: Supports `phone`, `tablet`, and `2in1` (`minWindowWidth: 360`, `minWindowHeight: 480`), native `ImmersiveTabBar`, home shortcuts, `orca://` deep links, IME-aware keyboard avoidance, predictive back stack, and first-launch legal consent (`PrivacyConsentDialog` / `LegalDocumentSheet`).

---

## Capability Matrix

| Capability | HarmonyOS NEXT Implementation | Status |
| :--- | :--- | :--- |
| **Desktop Pairing (QR + Paste)** | `@kit.ScanKit` (album disabled to avoid cloud-test power false positives) + `PasteButton` + `orca://` deep links | ✅ Ready |
| **E2EE & Wire Protocol** | `tweetnacl` + HKDF-SHA256 v2 + WebCrypto AES-256-GCM + native Base64 / bounded Gzip | ✅ Desktop-compatible |
| **LAN Direct & Cellular Relay** | Native `@kit.NetworkKit` `WebSocketBridge` + pooled `rcp.Session` `/v1/resolve` + handover reconnect | ✅ Ready |
| **Terminal & Rich Chat** | Upstream `TerminalWebView` (`@xterm/xterm`), Mermaid, KaTeX, Diff review, `::orca-visual` | ✅ Ready |
| **Image / Video Preview & Gallery Save** | `PhotoViewPicker`, `DocumentViewPicker`, chunked sandbox streaming, `showAssetsCreationDialog` (image & video), `ShareKit`, `PreviewKit` | ✅ Ready |
| **Secure Credentials & Storage** | `@kit.AssetStoreKit` hardware-backed storage (with fallback) + Preferences + `@kit.CoreFileKit` | ✅ Ready |
| **Voice Dictation** | `@kit.AudioKit` `AudioCapturer` (16kHz mono PCM16LE streaming) | ✅ Ready |
| **Local Notifications & Remote Push** | `@kit.NotificationKit` in-app local notifications work out of the box; **`@kit.PushKit` remote push is not currently integrated** (`NotificationBridge.ets` reserves an extension hook) | ⚠️ Local notifications only |

---

## Install and Build

- **Option A — Huawei AppGallery Invite Test (Recommended, Zero Setup)**:
  Open the [Huawei AppGallery Invite Test link](https://appgallery.huawei.com/link/invite-test-wap?taskId=0808a1cc460501c72fa02341bad58517&invitationCode=8ZFImAiYaRh) to join directly and install from AppGallery.
- **Option B — Prebuilt Unsigned `.hap` (GitHub Releases, no DevEco Studio required)**:
  1. Download the latest `orca-harmony-v*-unsigned.hap` from [GitHub Releases](https://github.com/Gelis826/orca-harmony/releases) (latest: `v0.0.87-hm.1`).
  2. Enable **Developer Options** + **USB / Wireless Debugging** on your HarmonyOS NEXT device.
  3. Re-sign and install with your personal Huawei developer account using community tools (such as `HapSign` or `auto-installer`).
- **Option C — Build in DevEco Studio**:
  1. Sync upstream and build the web bundle (`pnpm -C web-adapter run verify`).
  2. Open `harmony-app/` in DevEco Studio, enable automatic signing under **File → Project Structure → Signing Configs**, and click **Run (`entry`)** or **Build Hap(s)**.
  3. Update `bundleName` in `harmony-app/AppScope/app.json5` (default `dev.orca.hm`) if your personal signing profile requires a unique package name.
- **Option D — CLI One-Command Build / Sign / Install**:
  - `node scripts/deploy-harmony.mjs` — full verify + release HAP + local sign (when `harmony-app/signing/signing.local.json` is configured) + `hdc install -r`
  - `node scripts/package-release.mjs` — generate versioned unsigned `.hap`, `SHA256SUMS.txt`, and `RELEASE_NOTES.md`

---

## Architecture

This repository uses a **non-invasive three-layer architecture** so upstream Orca updates can be tracked cleanly without maintaining a fork:

- **`orca-upstream/`** *(not committed — synced via `scripts/sync-upstream.mjs`)*: untouched upstream `stablyai/orca` source (`mobile/` + `src/shared/`).
- **`web-adapter/`**: esbuild + React Compiler bundler (all 46 routes, 45 code-split), HarmonyOS native-module shims, typed JSBridge client, Vitest test suite, and project contract auditor.
- **`harmony-app/`**: HarmonyOS NEXT ArkTS shell (`compatibleSdkVersion: 6.0.2(22)`, `targetSdkVersion: 26.0.1`), `ArkWeb` + virtual HTTPS origin `https://orca.harmony.local/`, `@kit.*` native bridges (`WebSocketBridge`, `MediaBridge`, `ScanBridge`, `StorageBridge`, `AudioBridge`, `SystemBridge`, `NotificationBridge`), `ImmersiveTabBar`, and dual-theme layered icons.

---

## Local Development and Versioning

### 1. Sync upstream source & install dependencies

```bash
node scripts/sync-upstream.mjs
pnpm -C orca-upstream/mobile install --frozen-lockfile
pnpm -C web-adapter install --frozen-lockfile
```

### 2. Build & verify the HarmonyOS Web bundle

```bash
pnpm -C web-adapter run verify
```

This runs `build` (46 routes / 45 code-split into `harmony-app/entry/src/main/resources/rawfile/web/`), `typecheck` (`tsc --noEmit`), `test` (Vitest), and `audit` (JSON5, ArkTS, security guards, and 1:1 JSBridge contract check).

### 3. Versioning Policy

Version source of truth is [`harmony-version.json`](./harmony-version.json) (currently tracking upstream `0.0.87`, `harmonyRevision: 1` → `versionName: 0.0.87.1`, `versionCode: 8701`, `oh-package.json5: 0.0.87-hm.1`), synced via `scripts/sync-version.mjs`:

```bash
node scripts/sync-version.mjs          # Sync manifests after upstream update
node scripts/sync-version.mjs --bump   # Bump HarmonyOS revision on same upstream version
node scripts/sync-version.mjs --check  # Verify manifest consistency
```

---

## Privacy & Zero Restricted Permissions

- `harmony-app/entry/src/main/module.json5` declares only 4 minimal standard permissions (`INTERNET`, `GET_NETWORK_INFO`, `VIBRATE`, `MICROPHONE`) — **zero restricted ACL permissions**.
- Clipboard reads use HarmonyOS's **`PasteButton`** security component; saving images and videos to Gallery uses **`showAssetsCreationDialog`**; QR scanning uses **`@kit.ScanKit`**.
- Never commit `harmony-app/signing/`, `*.p12`, `*.cer`, `*.csr`, `*.p7b`, or `agconnect-services.json` (all gitignored).
- See [docs/PRIVACY_POLICY.md](./docs/PRIVACY_POLICY.md) for the full bilingual privacy policy.

---

<a id="support--donate"></a>

## Support & Donate

If **Orcea (Orca HarmonyOS NEXT)** is helpful to you, you can support ongoing maintenance and upstream-tracking releases via WeChat Pay. Thank you for your support!

<p align="left">
  <img src="./docs/images/wechat-donate.png" width="240" alt="WeChat Pay Donation QR Code" />
</p>

---

## Personal HarmonyOS App Family

- **Orcea** *(this repository)*: Community HarmonyOS NEXT client for `stablyai/orca` Mobile (non-invasive upstream tracking & E2EE collaboration)
- **Cloudrea** *(sister app, pure ArkTS + ArkUI V2)*: Native multi-protocol personal cloud drive client for HarmonyOS NEXT (Cloudreve V4 / Nextcloud / WebDAV & automatic photo backup)

---

## License

MIT License — see [LICENSE](./LICENSE). Upstream Orca is Copyright (c) 2026 Lovecast Inc. (MIT).
